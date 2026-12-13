type Order = { id: string; total: number; status: string };
type Settlement = Order & { received: number; refunded: number; paid: boolean };

export function orderActions(order: Order, value: unknown) {
  const row = value as Settlement | null;
  const pending = order.status === 'pending';
  const confirmed = order.status === 'confirmed';
  const valid = row && row.id === order.id && row.total === order.total && row.status === order.status &&
    Number.isSafeInteger(row.received) && Number.isSafeInteger(row.refunded) &&
    row.refunded >= 0 && row.received >= row.refunded && row.received <= order.total &&
    order.total > 0 && row.paid === ((confirmed || order.status === 'fulfilled') &&
      row.received === order.total && row.refunded === 0);
  if (!valid) return { refunded: null, label: 'Règlement à vérifier', canPay: false, canDeliver: false, canCancel: false, canConfirm: false };
  const label = order.status === 'cancelled' ? 'Aucune vente'
    : row.refunded > 0 ? 'Remboursement enregistré'
    : row.paid ? (confirmed ? 'Payée · à livrer' : 'Vente réglée')
    : row.received > 0 ? 'Acompte reçu' : pending ? 'Demande' : 'Paiement attendu';
  return {
    label,
    refunded: row.refunded,
    canPay: confirmed && !row.paid && !row.refunded,
    canDeliver: confirmed && row.paid,
    canCancel: (pending || confirmed) && row.received === 0,
    canConfirm: pending && row.received === 0,
  };
}

const keys = ['requests', 'awaiting_payment', 'paid_orders', 'to_deliver', 'active_store', 'active_manual', 'unverified'] as const;
export type CommercialSummary = Record<typeof keys[number], number> & { today: string };

export function commercialSummary(value: unknown): CommercialSummary | null {
  const data = value as CommercialSummary;
  if (!data || !/^\d{4}-\d{2}-\d{2}$/.test(data.today) ||
      !keys.every(k => Number.isSafeInteger(data[k]) && data[k] >= 0) ||
      data.to_deliver > data.paid_orders) return null;
  return data;
}
