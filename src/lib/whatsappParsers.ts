export interface ParsedSyncContact {
  fullName: string;
  phone: string;
  email?: string | null;
  company?: string | null;
  city?: string | null;
  lastMessageSnippet?: string | null;
}

/**
 * Parses standard vCard (.vcf) files exported from Android, iPhone, Google Contacts,
 * or WhatsApp Business contacts. Handles folded lines and multiple contacts per file.
 */
export function parseVCardFile(rawText: string): ParsedSyncContact[] {
  // Unfold RFC 2426 / 6350 folded lines (CRLF/LF followed by space or tab)
  const unfolded = rawText.replace(/\r?\n[ \t]/g, '');
  const blocks = unfolded.split(/BEGIN:VCARD/i).slice(1);
  const results: ParsedSyncContact[] = [];

  for (const block of blocks) {
    const endIdx = block.search(/END:VCARD/i);
    const body = endIdx >= 0 ? block.slice(0, endIdx) : block;
    const lines = body.split(/\r?\n/);

    let fullName = '';
    let structuredName = '';
    let email = '';
    let company = '';
    let city = '';
    const phones: string[] = [];

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      const colonIdx = line.indexOf(':');
      if (colonIdx === -1) continue;

      const keyPart = line.slice(0, colonIdx).toUpperCase();
      const valuePart = line.slice(colonIdx + 1).trim();
      if (!valuePart) continue;

      const baseKey = keyPart.split(';')[0].replace(/^ITEM\d+\./, '');

      if (baseKey === 'FN' && !fullName) {
        fullName = decodeVCardValue(valuePart);
      } else if (baseKey === 'N' && !structuredName) {
        const parts = valuePart.split(';').map(decodeVCardValue);
        const given = parts[1] || '';
        const family = parts[0] || '';
        structuredName = [given, family].filter(Boolean).join(' ').trim();
      } else if (baseKey === 'TEL') {
        const cleaned = valuePart.replace(/[^\d+]/g, '');
        if (cleaned.length >= 6 && !phones.includes(cleaned)) {
          phones.push(cleaned);
        }
      } else if (baseKey === 'EMAIL' && !email) {
        email = valuePart;
      } else if (baseKey === 'ORG' && !company) {
        company = valuePart.split(';').map(decodeVCardValue).filter(Boolean).join(' — ');
      } else if (baseKey === 'ADR' && !city) {
        const parts = valuePart.split(';').map(decodeVCardValue);
        if (parts[3]) city = parts[3];
      }
    }

    const name = fullName || structuredName;
    if (phones.length === 0) continue;

    for (const phone of phones) {
      results.push({
        fullName: name || phone,
        phone,
        email: email || null,
        company: company || null,
        city: city || null,
      });
    }
  }

  return results;
}

function decodeVCardValue(val: string): string {
  return val
    .replace(/\\n/gi, ' ')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

/**
 * Parses WhatsApp exported chat history (.txt) files to discover contacts & snippets.
 * Supports both Android ("26/12/2026, 10:14 - Sender: Msg") and
 * iOS ("[26/12/2026, 10:14:22] Sender: Msg") export formats.
 */
export function parseWhatsAppChatExport(rawText: string): ParsedSyncContact[] {
  const lines = rawText.split(/\r?\n/);
  const byKey = new Map<string, ParsedSyncContact>();

  const iosRegex = /^\[?\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4},?\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[APap][Mm])?\]\s+([^:]+):\s*(.+)$/;
  const androidRegex = /^\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4},?\s+\d{1,2}:\d{2}(?:\s*[APap][Mm])?\s*[-–]\s*([^:]+):\s*(.+)$/;

  for (const rawLine of lines) {
    const line = rawLine.replace(/[\u200e\u200f\u202a-\u202e]/g, '').trim();
    if (!line) continue;

    const match = line.match(iosRegex) || line.match(androidRegex);
    if (!match) continue;

    const sender = match[1].trim();
    const message = match[2].trim();

    if (
      /messages and calls are end-to-end encrypted/i.test(message) ||
      /created group|added you|changed the subject/i.test(sender)
    ) {
      continue;
    }

    // Check if sender itself is a phone number
    const digitsOnly = sender.replace(/[^\d+]/g, '');
    const isPhoneSender = /^\+?\d{7,15}$/.test(digitsOnly);

    // Also look for phone numbers shared inside the message text if sender is a name
    const embeddedPhoneMatch = message.match(/(\+?\d[\d\s\-()]{7,18}\d)/);
    const phone = isPhoneSender
      ? digitsOnly
      : embeddedPhoneMatch
      ? embeddedPhoneMatch[1].replace(/[^\d+]/g, '')
      : '';

    if (!phone) continue;

    const existing = byKey.get(phone);
    if (!existing) {
      byKey.set(phone, {
        fullName: isPhoneSender ? phone : sender,
        phone,
        lastMessageSnippet: message.slice(0, 140),
      });
    } else {
      if (existing.fullName === phone && !isPhoneSender) {
        existing.fullName = sender;
      }
      existing.lastMessageSnippet = message.slice(0, 140);
    }
  }

  return Array.from(byKey.values());
}
