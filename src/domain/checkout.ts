import type { CartItem, PaymentMethodId } from '../types/index.ts';
import { BUSINESS } from '../config/business.ts';
import { PAYMENT_METHODS, formatFCFA } from '../data/services.ts';
import { cartTotals } from './cart.ts';

export interface OrderContact { name: string; phone: string }

const clean = (text: string, max: number) => text.replace(/[\r\n\t]+/g, ' ').trim().slice(0, max);

export function prepareOrder(
  cart: CartItem[],
  payment: PaymentMethodId | null,
  contact: OrderContact = { name: '', phone: '' },
): string | null {
  if (!cart.length) return null;
  const method = PAYMENT_METHODS.find(option => option.id === payment);
  if (payment !== null && !method) return null;

  const lines = [`Bonjour ${BUSINESS.name}, voici ma demande :`, ''];
  cart.forEach((item, i) => {
    lines.push(
      `${i + 1}. ${item.service.name} (${item.selectedDuration})`,
      `Quantité : ${item.quantity} × ${formatFCFA(item.unitPrice)} = ${formatFCFA(item.quantity * item.unitPrice)}`,
      '',
    );
  });
  lines.push(`TOTAL INDICATIF : ${formatFCFA(cartTotals(cart).amount)}`);
  lines.push(method ? `Moyen de règlement préféré : ${method.name}` : 'Règlement à convenir sur WhatsApp.');
  const name = clean(contact.name, 100);
  const phone = clean(contact.phone, 40);
  if (name) lines.push(`Nom : ${name}`);
  if (phone) lines.push(`Contact : ${phone}`);
  lines.push('', 'Merci de confirmer les prix, disponibilités, frais éventuels et modalités avant tout règlement, puis de m’indiquer le destinataire et le montant exact à régler. Je n’ai effectué aucun paiement depuis le site.');
  return lines.join('\n');
}
