import type { CartItem, Service } from '../../../types/index.ts';
import { resolveDuration, unitPriceFor, whatsappOnly } from '../../../domain/catalogue.ts';
export const MAX_QUANTITY = 99;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
export interface SavedCartItem { serviceId: string; selectedDuration: string; quantity: number }
export function serializeCart(cart: CartItem[]): string {
  return JSON.stringify(cart.map(({ service, selectedDuration, quantity }): SavedCartItem => ({
    serviceId: service.id, selectedDuration, quantity,
  })));
}
export function makeCartItem(service: Service, label?: string, quantity = 1): CartItem | undefined {
  if (whatsappOnly(service)) return undefined;
  const option = resolveDuration(service, label);
  if (!option || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) return undefined;
  return { service, quantity, selectedDuration: option.label,
    durationMultiplier: option.multiplier, unitPrice: unitPriceFor(service, option) };
}
export function addCartItem(cart: CartItem[], item: CartItem): CartItem[] {
  const match = cart.find(existing => existing.service.id === item.service.id && existing.selectedDuration === item.selectedDuration);
  if (!match) return [...cart, item];
  return cart.map(existing => existing === match ? { ...existing, quantity: Math.min(MAX_QUANTITY, existing.quantity + item.quantity) } : existing);
}
export function restoreCart(raw: string | null, catalogue: Service[]): CartItem[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    let cart: CartItem[] = [];
    for (const entry of parsed) {
      if (!isRecord(entry)) continue;
      const id = entry.serviceId ?? (isRecord(entry.service) ? entry.service.id : undefined);
      const service = catalogue.find(candidate => candidate.id === id);
      if (!service || typeof entry.selectedDuration !== 'string' || typeof entry.quantity !== 'number') continue;
      const item = makeCartItem(service, entry.selectedDuration, entry.quantity);
      if (item) cart = addCartItem(cart, item);
    }
    return cart;
  } catch { return []; }
}
export function updateCartQuantity(cart: CartItem[], serviceId: string, duration: string, delta: number): CartItem[] {
  if (!Number.isSafeInteger(delta)) return cart;
  return cart.flatMap(item => {
    if (item.service.id !== serviceId || item.selectedDuration !== duration) return [item];
    const quantity = Math.min(MAX_QUANTITY, item.quantity + delta);
    return quantity > 0 ? [{ ...item, quantity }] : [];
  });
}
export const cartTotals = (cart: CartItem[]) => cart.reduce((totals, item) => ({
  count: totals.count + item.quantity,
  amount: totals.amount + item.quantity * item.unitPrice,
}), { count: 0, amount: 0 });
