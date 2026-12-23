export type CustomerEditValidation =
  | { ok: true; name: string; phone: string }
  | { ok: false; error: string };

const INTL_PHONE_RE = /^\+[1-9][0-9]{7,14}$/;

export function normalizeCustomerPhoneInput(raw: string): string {
  const cleaned = (raw ?? '').trim().replace(/[\s\-().]/g, '');
  if (!cleaned) return '';
  if (cleaned.startsWith('00') && cleaned.length >= 10) {
    return '+' + cleaned.slice(2);
  }
  return cleaned;
}

export function validateCustomerEdit(
  rawName: string,
  rawPhone: string
): CustomerEditValidation {
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(rawName ?? '')) {
    return { ok: false, error: 'Le nom contient des caractères non autorisés.' };
  }
  const name = (rawName ?? '').trim().replace(/\s+/g, ' ');
  if (!name) {
    return { ok: false, error: 'Saisissez le nom complet du client.' };
  }
  if (name.length > 100) {
    return { ok: false, error: 'Le nom ne peut pas dépasser 100 caractères.' };
  }

  const phone = normalizeCustomerPhoneInput(rawPhone);
  if (phone !== '' && !INTL_PHONE_RE.test(phone)) {
    return {
      ok: false,
      error: 'Utilisez le format international (ex. +22670123456) ou laissez vide.',
    };
  }

  return { ok: true, name, phone };
}
