/**
 * Free Phone + 6-digit PIN auth helper.
 * Maps a 10-digit US phone number to an internal synthetic email so Supabase
 * Password Auth & Admin Magic Links work with $0 SMS cost.
 */
export function normalizeDigits(input: string): string {
  const digits = input.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) {
    return digits.slice(1);
  }
  return digits;
}

export function phoneToSyntheticEmail(phoneInput: string): string | null {
  const digits = normalizeDigits(phoneInput);
  if (digits.length !== 10) return null;
  return `${digits}@crew.hp.internal`;
}

export function phoneToE164(phoneInput: string): string | null {
  const digits = normalizeDigits(phoneInput);
  if (digits.length !== 10) return null;
  return `+1${digits}`;
}

export function formatPhoneDisplay(e164: string): string {
  const digits = normalizeDigits(e164);
  if (digits.length !== 10) return e164;
  return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
}
