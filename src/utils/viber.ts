export function normalizeViberPhone(raw: string): string {
  const cleaned = raw.trim().replace(/[\s\-().]+/g, '');
  if (!cleaned) return '';
  if (cleaned.startsWith('+')) {
    return `+${cleaned.slice(1).replace(/\D/g, '')}`;
  }
  const digits = cleaned.replace(/\D/g, '');
  if (!digits) return '';
  // Convert standard Myanmar local 09... to international +959...
  if (digits.startsWith('09') && digits.length >= 8) {
    return `+95${digits.slice(1)}`;
  }
  if (digits.startsWith('959') && digits.length >= 10) {
    return `+${digits}`;
  }
  return `+${digits}`;
}

export function buildViberChatUrl(rawPhone: string): string {
  const normalized = normalizeViberPhone(rawPhone);
  if (!normalized) return '#';
  return `viber://chat?number=${encodeURIComponent(normalized)}`;
}
