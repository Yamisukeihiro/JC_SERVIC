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

export const customerPhoneExample = '+226 70 00 00 00';

// Garder la saisie lisible et contrôler le nombre de chiffres après normalisation.
// null signale une valeur invalide, '' un champ facultatif réellement vide.
export function customerPhoneValue(raw: string, required = false): string | null {
  if (!raw?.trim()) return required ? null : '';
  const phone = normalizeCustomerPhoneInput(raw);
  return INTL_PHONE_RE.test(phone) ? phone : null;
}

// Les recherches globales servent aussi pour les noms et les offres.
export function customerSearchTerm(raw: string): string {
  const query = raw.trim();
  return /^\+?[\d\s]+$/.test(query) ? normalizeCustomerPhoneInput(query) : query;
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

  const phone = customerPhoneValue(rawPhone);
  if (phone === null) {
    return {
      ok: false,
      error: `Utilisez le format international (ex. ${customerPhoneExample}) ou laissez vide.`,
    };
  }

  return { ok: true, name, phone };
}
