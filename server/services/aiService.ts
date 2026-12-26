import { getGeminiClient, DEFAULT_GEMINI_MODEL, AI_PROMPT_VERSION } from '../lib/gemini.ts';

export interface BusinessContext {
  businessName: string;
  industry: string;
  country: string;
  currency: string;
  aiProfile?: {
    description?: string;
    productsServices?: string;
    pricingInfo?: string;
    targetCustomers?: string;
    valueProposition?: string;
    commonQuestions?: string;
    objections?: string;
    brandTone?: string;
    marketingObjectives?: string;
    approvedClaims?: string;
  } | null;
}

export interface MessageVariation {
  title: string;
  body: string;
  approach: string;
  suggestedCta: string;
  isRecommended: boolean;
}

export interface ResponseAnalysis {
  intent: string;
  sentiment: string;
  interestLevel: string;
  productInterest: string;
  objection: string;
  question: string;
  buyingSignals: string[];
  recommendedAction: string;
  suggestedReply: string;
  recommendedLeadStage: string;
  confidenceScore: number;
}

export interface DiscoveredProspect {
  companyName: string;
  category: string;
  city: string;
  website: string | null;
  publicPhone: string | null;
  email: string | null;
  summary: string;
  fitReason: string;
  suggestedOptInAngle: string;
  sourceUrl: string | null;
}

export interface LeadDiscoveryResult {
  prospects: DiscoveredProspect[];
  sources: Array<{ url: string; title?: string }>;
  summaryNote: string;
}

export interface AIProvider {
  readonly modelName: string;
  readonly promptVersion: string;
  generateCampaignMessages(
    biz: BusinessContext,
    input: {
      productOrService: string;
      targetAudience: string;
      objective: string;
      tone: string;
      cta: string;
      extraContext?: string;
    },
  ): Promise<{ variations: MessageVariation[]; recommendedNote: string }>;
  improveMessage(
    biz: BusinessContext,
    input: { message: string; mode: string; audience?: string },
  ): Promise<{ improved: string; explanation: string; alternatives: string[] }>;
  analyseCustomerResponse(
    biz: BusinessContext,
    input: { contactName: string; messageHistory: string; latestMessage: string },
  ): Promise<ResponseAnalysis>;
  generateFollowupAdvice(
    biz: BusinessContext,
    input: {
      contactName: string;
      leadStatus: string;
      leadScore: number;
      lastInteractionSummary: string;
      recentMessages: string;
    },
  ): Promise<{ recommendedAction: string; reason: string; draftMessage: string; priority: string }>;
  analyseCampaign(
    biz: BusinessContext,
    metrics: Record<string, unknown>,
  ): Promise<{ summary: string; strengths: string[]; risks: string[]; nextSteps: string[] }>;
  generateDailyBriefing(
    biz: BusinessContext,
    snapshot: Record<string, unknown>,
  ): Promise<{ briefing: string; topPriorities: string[] }>;
  discoverBusinessProspects(
    biz: BusinessContext,
    input: { industry: string; location: string; targetProfile?: string; count: number },
  ): Promise<LeadDiscoveryResult>;
}

function buildBusinessSystemInstruction(biz: BusinessContext): string {
  const p = biz.aiProfile || {};
  return [
    `You are an expert B2B/B2C WhatsApp marketing strategist and CRM analyst for "${biz.businessName}" (${biz.industry}, ${biz.country}, currency: ${biz.currency}).`,
    p.description ? `Business Description: ${p.description}` : '',
    p.productsServices ? `Products & Services: ${p.productsServices}` : '',
    p.pricingInfo ? `Verified Pricing Info: ${p.pricingInfo}` : '',
    p.targetCustomers ? `Target Customers: ${p.targetCustomers}` : '',
    p.valueProposition ? `Value Proposition: ${p.valueProposition}` : '',
    p.commonQuestions ? `Common Questions: ${p.commonQuestions}` : '',
    p.objections ? `Frequent Objections: ${p.objections}` : '',
    p.brandTone ? `Brand Tone: ${p.brandTone}` : 'Brand Tone: Professional, clear, warm, respectful.',
    p.approvedClaims ? `Approved Claims: ${p.approvedClaims}` : '',
    'CRITICAL RULES:',
    '- NEVER invent prices, discounts, availability, product features, guarantees, or statistics not explicitly provided above.',
    '- Keep WhatsApp messages concise, human, scannable, and respectful of recipient consent.',
    '- Never suggest overriding an opt-out or sending spam.',
    '- Output drafts for human approval only; never assume autonomous sending.',
  ]
    .filter(Boolean)
    .join('\n');
}

function parseJsonSafe<T>(raw: string | undefined, fallbackMsg: string): T {
  if (!raw) {
    throw new Error(fallbackMsg);
  }
  const cleaned = raw.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  return JSON.parse(cleaned) as T;
}

class GeminiAIProvider implements AIProvider {
  readonly modelName = DEFAULT_GEMINI_MODEL;
  readonly promptVersion = AI_PROMPT_VERSION;

  async generateCampaignMessages(
    biz: BusinessContext,
    input: {
      productOrService: string;
      targetAudience: string;
      objective: string;
      tone: string;
      cta: string;
      extraContext?: string;
    },
  ) {
    const ai = getGeminiClient();
    const interaction = await ai.interactions.create({
      model: this.modelName,
      system_instruction: buildBusinessSystemInstruction(biz),
      input: [
        `Generate 4 distinct WhatsApp marketing message variations.`,
        `Product/Service: ${input.productOrService}`,
        `Target Audience: ${input.targetAudience}`,
        `Campaign Objective: ${input.objective}`,
        `Requested Tone: ${input.tone}`,
        `Call To Action: ${input.cta}`,
        input.extraContext ? `Additional Context: ${input.extraContext}` : '',
        `You may use {{first_name}} and {{company}} placeholders. Mark exactly one variation as recommended.`,
      ]
        .filter(Boolean)
        .join('\n'),
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            variations: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  body: { type: 'string' },
                  approach: { type: 'string' },
                  suggestedCta: { type: 'string' },
                  isRecommended: { type: 'boolean' },
                },
                required: ['title', 'body', 'approach', 'suggestedCta', 'isRecommended'],
              },
            },
            recommendedNote: { type: 'string' },
          },
          required: ['variations', 'recommendedNote'],
        },
      },
      store: false,
    });
    return parseJsonSafe<{ variations: MessageVariation[]; recommendedNote: string }>(
      interaction.output_text,
      'Gemini returned an empty message generation response.',
    );
  }

  async improveMessage(
    biz: BusinessContext,
    input: { message: string; mode: string; audience?: string },
  ) {
    const ai = getGeminiClient();
    const interaction = await ai.interactions.create({
      model: this.modelName,
      system_instruction: buildBusinessSystemInstruction(biz),
      input: [
        `Rewrite the following WhatsApp message.`,
        `Improvement Mode: ${input.mode}`,
        input.audience ? `Target Audience: ${input.audience}` : '',
        `Original Message:\n"""${input.message}"""`,
        `Also provide 3 short alternative versions using different angles.`,
      ]
        .filter(Boolean)
        .join('\n'),
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            improved: { type: 'string' },
            explanation: { type: 'string' },
            alternatives: { type: 'array', items: { type: 'string' } },
          },
          required: ['improved', 'explanation', 'alternatives'],
        },
      },
      store: false,
    });
    return parseJsonSafe<{ improved: string; explanation: string; alternatives: string[] }>(
      interaction.output_text,
      'Gemini returned an empty rewrite response.',
    );
  }

  async analyseCustomerResponse(
    biz: BusinessContext,
    input: { contactName: string; messageHistory: string; latestMessage: string },
  ): Promise<ResponseAnalysis> {
    const ai = getGeminiClient();
    const interaction = await ai.interactions.create({
      model: this.modelName,
      system_instruction: buildBusinessSystemInstruction(biz),
      input: [
        `Analyse this customer WhatsApp reply from "${input.contactName}".`,
        `Allowed intent categories: General enquiry, Pricing enquiry, Product information request, Interested, Not interested, Needs approval, Wants a demonstration, Complaint, Support request, Ready to purchase, Opt-out request.`,
        `Recent conversation context:\n${input.messageHistory}`,
        `Latest customer message:\n"""${input.latestMessage}"""`,
        `Return structured analysis and a suggested draft reply (for human approval). If it is an opt-out request, recommend confirming unsubscribe and never pitching.`,
      ].join('\n\n'),
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            intent: { type: 'string' },
            sentiment: { type: 'string' },
            interestLevel: { type: 'string' },
            productInterest: { type: 'string' },
            objection: { type: 'string' },
            question: { type: 'string' },
            buyingSignals: { type: 'array', items: { type: 'string' } },
            recommendedAction: { type: 'string' },
            suggestedReply: { type: 'string' },
            recommendedLeadStage: { type: 'string' },
            confidenceScore: { type: 'number' },
          },
          required: [
            'intent',
            'sentiment',
            'interestLevel',
            'productInterest',
            'objection',
            'question',
            'buyingSignals',
            'recommendedAction',
            'suggestedReply',
            'recommendedLeadStage',
            'confidenceScore',
          ],
        },
      },
      store: false,
    });
    return parseJsonSafe<ResponseAnalysis>(
      interaction.output_text,
      'Gemini returned an empty analysis response.',
    );
  }

  async generateFollowupAdvice(
    biz: BusinessContext,
    input: {
      contactName: string;
      leadStatus: string;
      leadScore: number;
      lastInteractionSummary: string;
      recentMessages: string;
    },
  ) {
    const ai = getGeminiClient();
    const interaction = await ai.interactions.create({
      model: this.modelName,
      system_instruction: buildBusinessSystemInstruction(biz),
      input: [
        `Recommend the next best follow-up action and a concise WhatsApp draft message for human approval.`,
        `Contact: ${input.contactName}`,
        `Current Stage: ${input.leadStatus} | Explainable Score: ${input.leadScore}`,
        `Last Interaction Summary: ${input.lastInteractionSummary}`,
        `Recent Conversation:\n${input.recentMessages}`,
      ].join('\n\n'),
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            recommendedAction: { type: 'string' },
            reason: { type: 'string' },
            draftMessage: { type: 'string' },
            priority: { type: 'string' },
          },
          required: ['recommendedAction', 'reason', 'draftMessage', 'priority'],
        },
      },
      store: false,
    });
    return parseJsonSafe<{ recommendedAction: string; reason: string; draftMessage: string; priority: string }>(
      interaction.output_text,
      'Gemini returned an empty follow-up response.',
    );
  }

  async analyseCampaign(biz: BusinessContext, metrics: Record<string, unknown>) {
    const ai = getGeminiClient();
    const interaction = await ai.interactions.create({
      model: this.modelName,
      system_instruction: buildBusinessSystemInstruction(biz),
      input: [
        `Analyse ONLY the verified campaign metrics below. Never fabricate figures or assume missing read receipts mean unread messages.`,
        `Campaign Data:\n${JSON.stringify(metrics, null, 2)}`,
      ].join('\n\n'),
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            summary: { type: 'string' },
            strengths: { type: 'array', items: { type: 'string' } },
            risks: { type: 'array', items: { type: 'string' } },
            nextSteps: { type: 'array', items: { type: 'string' } },
          },
          required: ['summary', 'strengths', 'risks', 'nextSteps'],
        },
      },
      store: false,
    });
    return parseJsonSafe<{ summary: string; strengths: string[]; risks: string[]; nextSteps: string[] }>(
      interaction.output_text,
      'Gemini returned an empty campaign analysis.',
    );
  }

  async generateDailyBriefing(biz: BusinessContext, snapshot: Record<string, unknown>) {
    const ai = getGeminiClient();
    const interaction = await ai.interactions.create({
      model: this.modelName,
      system_instruction: buildBusinessSystemInstruction(biz),
      input: [
        `Write a crisp 2-3 sentence executive marketing briefing strictly summarizing the real database metrics below, plus 3 concrete priority actions.`,
        `Never invent any number not present in the snapshot.`,
        `Snapshot:\n${JSON.stringify(snapshot, null, 2)}`,
      ].join('\n\n'),
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            briefing: { type: 'string' },
            topPriorities: { type: 'array', items: { type: 'string' } },
          },
          required: ['briefing', 'topPriorities'],
        },
      },
      store: false,
    });
    return parseJsonSafe<{ briefing: string; topPriorities: string[] }>(
      interaction.output_text,
      'Gemini returned an empty daily briefing.',
    );
  }

  async discoverBusinessProspects(
    biz: BusinessContext,
    input: { industry: string; location: string; targetProfile?: string; count: number },
  ): Promise<LeadDiscoveryResult> {
    const ai = getGeminiClient();
    const limit = Math.min(12, Math.max(3, input.count || 8));

    // Step 1: Grounded live Google Search for publicly listed B2B businesses ONLY
    const searchInteraction = await ai.interactions.create({
      model: this.modelName,
      system_instruction: [
        buildBusinessSystemInstruction(biz),
        'You are researching REAL, publicly listed businesses using Google Search.',
        'STRICT ACCURACY & COMPLIANCE RULES:',
        '- Only include real businesses confirmed in search results.',
        '- Only include a business phone number, email, or website if it explicitly appears in the public search results.',
        '- If a phone number or email is NOT explicitly visible in search results, state "Not listed" — NEVER invent, guess, or fabricate contact details.',
        '- Focus on public business entities (B2B companies, clinics, hotels, factories, retailers), NOT private individuals.',
      ].join('\n'),
      input: [
        `Find up to ${limit} real publicly listed businesses matching:`,
        `Industry / Business Type: ${input.industry}`,
        `Location: ${input.location}`,
        input.targetProfile ? `Ideal Customer Focus: ${input.targetProfile}` : '',
        `For each business, list: exact business name, category, city/neighborhood, official website URL (if found), published public business phone number (ONLY if explicitly found in search results), published business email (if found), a 1-sentence description, and the source page URL where it was verified.`,
      ]
        .filter(Boolean)
        .join('\n'),
      tools: [{ type: 'google_search' }],
      store: false,
    });

    const sourceMap = new Map<string, { url: string; title?: string }>();
    for (const step of searchInteraction.steps ?? []) {
      if (step.type === 'model_output') {
        for (const block of step.content ?? []) {
          if (block.type === 'text') {
            for (const ann of block.annotations ?? []) {
              if (ann.type === 'url_citation' && ann.url && !sourceMap.has(ann.url)) {
                sourceMap.set(ann.url, { url: ann.url, title: ann.title });
              }
            }
          }
        }
      }
    }
    const sources = Array.from(sourceMap.values());
    const researchText = searchInteraction.output_text?.trim();
    if (!researchText) {
      throw new Error('Google Search grounding returned an empty response. Try broadening your industry or location.');
    }

    // Step 2: Structure strictly verified facts into typed JSON without inventing missing values
    const formatInteraction = await ai.interactions.create({
      model: this.modelName,
      system_instruction: [
        'Extract structured B2B prospect records strictly from the research text provided below.',
        'NEVER fabricate, complete, or guess any phone number, email, URL, or business name not explicitly stated in the text.',
        'If a field such as publicPhone, email, website, or sourceUrl is missing or says "Not listed", output an empty string "".',
        'Do not suggest cold WhatsApp spam; for suggestedOptInAngle, suggest a polite permission-based channel (e.g. phone call, email, or website inquiry inviting them to opt in).',
      ].join('\n'),
      input: [
        `Our business: ${biz.businessName} (${biz.industry}).`,
        `Verified Grounded Research:\n${researchText}`,
        sources.length > 0
          ? `Verified Source URLs:\n${sources.map((s) => `- ${s.title || s.url}: ${s.url}`).join('\n')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n\n'),
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            prospects: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  companyName: { type: 'string' },
                  category: { type: 'string' },
                  city: { type: 'string' },
                  website: { type: 'string' },
                  publicPhone: { type: 'string' },
                  email: { type: 'string' },
                  summary: { type: 'string' },
                  fitReason: { type: 'string' },
                  suggestedOptInAngle: { type: 'string' },
                  sourceUrl: { type: 'string' },
                },
                required: [
                  'companyName',
                  'category',
                  'city',
                  'website',
                  'publicPhone',
                  'email',
                  'summary',
                  'fitReason',
                  'suggestedOptInAngle',
                  'sourceUrl',
                ],
              },
            },
            summaryNote: { type: 'string' },
          },
          required: ['prospects', 'summaryNote'],
        },
      },
      store: false,
    });

    const parsed = parseJsonSafe<{
      prospects: Array<{
        companyName: string;
        category: string;
        city: string;
        website: string;
        publicPhone: string;
        email: string;
        summary: string;
        fitReason: string;
        suggestedOptInAngle: string;
        sourceUrl: string;
      }>;
      summaryNote: string;
    }>(formatInteraction.output_text, 'Unable to structure discovered prospect results.');

    const cleanField = (val: string | undefined): string | null => {
      if (!val) return null;
      const t = val.trim();
      if (!t || /^not listed$/i.test(t) || /^n\/a$/i.test(t) || /^none$/i.test(t)) return null;
      return t;
    };

    return {
      prospects: (parsed.prospects || []).slice(0, limit).map((p) => ({
        companyName: p.companyName.trim(),
        category: cleanField(p.category) || input.industry,
        city: cleanField(p.city) || input.location,
        website: cleanField(p.website),
        publicPhone: cleanField(p.publicPhone),
        email: cleanField(p.email),
        summary: p.summary?.trim() || '',
        fitReason: p.fitReason?.trim() || '',
        suggestedOptInAngle: p.suggestedOptInAngle?.trim() || 'Invite prospect via phone or email to opt in to WhatsApp updates.',
        sourceUrl: cleanField(p.sourceUrl),
      })),
      sources,
      summaryNote: parsed.summaryNote || '',
    };
  }
}

export const aiService: AIProvider = new GeminiAIProvider();
