import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';
let runtimeFallbackKey: Buffer | null = null;

function getEncryptionKey(): Buffer {
  const envKey = process.env['ENCRYPTION_KEY'];
  if (envKey && envKey.length >= 64) {
    return Buffer.from(envKey.slice(0, 64), 'hex');
  }
  if (envKey && envKey.length >= 32) {
    return crypto.createHash('sha256').update(envKey).digest();
  }
  if (!runtimeFallbackKey) {
    runtimeFallbackKey = crypto.randomBytes(32);
  }
  return runtimeFallbackKey;
}

export function encryptSecret(plaintext: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(payload: string): string {
  const parts = payload.split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted secret format');
  }
  const [ivHex, tagHex, dataHex] = parts;
  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv(ALGORITHM, key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function normalizePhoneE164(raw: string, defaultCountryCode = '+234'): string | null {
  if (!raw || typeof raw !== 'string') return null;
  let cleaned = raw.trim().replace(/[^\d+]/g, '');
  if (!cleaned) return null;

  const cc = defaultCountryCode.startsWith('+') ? defaultCountryCode : `+${defaultCountryCode}`;
  const ccDigits = cc.slice(1);

  if (cleaned.startsWith('00')) {
    cleaned = `+${cleaned.slice(2)}`;
  }

  if (cleaned.startsWith('+')) {
    const digits = cleaned.slice(1);
    if (digits.length < 8 || digits.length > 15) return null;
    return `+${digits}`;
  }

  // Handle Nigerian local mobile numbers like 0803..., 0812..., 0701..., 0905..., 0913...
  if (cleaned.startsWith('0') && cleaned.length >= 10 && cleaned.length <= 11) {
    return `${cc}${cleaned.slice(1)}`;
  }

  if (cleaned.startsWith(ccDigits) && cleaned.length >= ccDigits.length + 7) {
    return `+${cleaned}`;
  }

  if (cleaned.length >= 7 && cleaned.length <= 10) {
    return `${cc}${cleaned}`;
  }

  if (cleaned.length >= 11 && cleaned.length <= 15) {
    return `+${cleaned}`;
  }

  return null;
}

export function formatSlug(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const suffix = crypto.randomBytes(3).toString('hex');
  return `${base || 'workspace'}-${suffix}`;
}

export function sanitizeTemplateVariables(template: string, contact: {
  fullName?: string | null;
  firstName?: string | null;
  company?: string | null;
  city?: string | null;
}): string {
  const first = contact.firstName || (contact.fullName ? contact.fullName.split(' ')[0] : 'there');
  return template
    .replace(/\{\{\s*1\s*\}\}/g, first)
    .replace(/\{\{\s*first_name\s*\}\}/gi, first)
    .replace(/\{\{\s*full_name\s*\}\}/gi, contact.fullName || first)
    .replace(/\{\{\s*2\s*\}\}/g, contact.company || 'your business')
    .replace(/\{\{\s*company\s*\}\}/gi, contact.company || 'your business')
    .replace(/\{\{\s*3\s*\}\}/g, contact.city || 'your area')
    .replace(/\{\{\s*city\s*\}\}/gi, contact.city || 'your area');
}

export function safeExternalUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function detectOptOutKeyword(text: string): boolean {
  const normalized = text.trim().toUpperCase().replace(/[^A-Z0-9 ]/g, '');
  const exactKeywords = [
    'STOP',
    'UNSUBSCRIBE',
    'OPT OUT',
    'OPTOUT',
    'CANCEL',
    'END',
    'QUIT',
    'REMOVE ME',
    'STOP MESSAGING',
    'DO NOT MESSAGE',
  ];
  return exactKeywords.some((kw) => normalized === kw || normalized.startsWith(`${kw} `));
}
