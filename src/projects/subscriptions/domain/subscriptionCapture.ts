import { nextMonth } from './localManager.ts';

type Product = { id: string; name: string };
type Price = { product_id: string; duration: string; months: number | null; unit_price: number };

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const normalize = (s: string) => fold(s).replace(/[^a-z0-9]+/g, ' ').trim();
const contains = (s: string, value: string) => (' ' + normalize(s) + ' ').includes(' ' + normalize(value) + ' ');
const brands = ['Netflix', 'Spotify', 'ChatGPT', 'Snapchat+', 'Prime Video', 'Crunchyroll',
  'IPTV', 'Apple Music', 'Canva', 'Google AI', 'Google One', 'Claude', 'CapCut', 'NordVPN',
  'Duolingo', 'iCloud+', 'Notion', 'Microsoft Office', 'Cursor'];
const pad = (v: string | number) => String(v).padStart(2, '0');
const monthNames = ['jan', 'fev|feb', 'mar', 'avr|apr', 'mai|may', 'juin|jun', 'juil|jul',
  'aou|aug', 'sep', 'oct', 'nov', 'dec'];
const datePattern = /\b(?:20\d\d[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]20\d\d|\d{1,2}(?:er)?\s+[a-z]{3,10}\.?\s+20\d\d)\b/g;

function dateToken(value: string) {
  const [a, b, c] = value.replace(/er /, ' ').replace(/\. /, ' ').split(/[-/.\s]+/);
  const month = /^\d+$/.test(b) ? +b : monthNames.findIndex(m => new RegExp('^(' + m + ')').test(b)) + 1;
  const iso = a.length === 4 ? [a, pad(month), pad(c)].join('-') : [c, pad(month), pad(a)].join('-');
  const d = new Date(iso + 'T00:00:00Z');
  return Number.isFinite(+d) && d.toISOString().slice(0, 10) === iso ? iso : '';
}

export function durationEnd(start: string, months: number | null, days: number | null) {
  try {
    if (!start) return '';
    if (months) return nextMonth(start, months);
    if (days) {
      const end = new Date(start + 'T00:00:00Z');
      end.setUTCDate(end.getUTCDate() + days);
      return end.toISOString().slice(0, 10);
    }
  } catch { /* La saisie reste possible. */ }
  return '';
}

const phoneKey = (s: string) => {
  const digits = s.replace(/\D/g, '').replace(/^00/, '');
  return digits.length === 8 && !/^(\+|00)/.test(s) ? '226' + digits : digits;
};

export function sameCustomer(name: string, phone: string, otherName: string, otherPhone: string | null) {
  return Boolean((name.trim() && normalize(name) === normalize(otherName))
    || (phoneKey(phone) && phoneKey(phone) === phoneKey(otherPhone ?? '')));
}

// Seulement les champs autorisés. Aucune recopie du texte brut, des notes ou des identifiants.
export function parseCapture(raw: string, products: Product[] = []) {
  const lines = raw.slice(0, 16000).split(/\r?\n/).map(s => s.slice(0, 320).replace(/\s+/g, ' ').trim())
    .filter(s => s && !/(@|https?:|mot de passe|password|identifiant|code|\b(?:otp|pin|mdp|cvv|secret|iban|token)\b)/i.test(s));
  const warnings: string[] = [];
  function pick(values: string[], field: string) {
    const unique = [...new Set(values.filter(Boolean))];
    if (unique.length > 1) warnings.push('Plusieurs valeurs pour « ' + field + ' ». À compléter.');
    return unique.length === 1 ? unique[0] : '';
  }
  let localPhone = false;
  const names: string[] = [], phones: string[] = [], starts: string[] = [], ends: string[] = [];
  const durations: string[] = [], amounts: string[] = [], services: string[] = [], plans: string[] = [];
  const text = lines.map(s => s.replace(/chat\s+gpt/ig, "ChatGPT")).join(' ');
  for (const line of lines) {
    const s = fold(line);
    const name = line.match(/^(?:nom(?: du client| complet)?|client[e]?|customer|name|factur[ée] [àa])(?:\s*[:=-]\s*|\s+)([\p{L}][\p{L} .’'-]{1,99}?)(?=\s*(?:$|[|,;]|\+?\d|t[ée]l\b|whatsapp))/iu);
    if (name) names.push(name[1].trim());
    const tel = s.match(/(?<!\d)(?:\+|00) *\d(?:[ .()-]?\d){7,14}(?![ .()-]?\d)/)
      ?? s.match(/(?:tel(?:ephone)?|whatsapp|mobile|phone|contact|numero)\s*[:=-]?\s*((?:226[ .-]?)?\d\d(?:[ .-]?\d\d){3})\b/)?.slice(1);
    if (tel && !/carte|credit|transaction|reference|facture n/.test(s)) {
      const number = phoneKey(tel[0]);
      if (!/^(\+|00)/.test(tel[0]) && tel[0].replace(/\D/g, '').length === 8) localPhone = true;
      if (/^[1-9]\d{7,14}$/.test(number) && (!number.startsWith('226') || number.length === 11)) phones.push('+' + number);
    }
    const service = line.match(/^(?:service|plateforme|platform|offre|produit|abonnement)\s*[:=-]\s*([\p{L}][\p{L}\d &+.()'-]{1,65})$/iu);
    if (service) services.push(service[1]);
    const plan = line.match(/^(?:formule|plan|forfait|subscription plan)\s*[:=-]\s*([\p{L}][\p{L}\d &+.()'-]{1,50})$/iu);
    if (plan) plans.push(plan[1]);
    for (const m of s.matchAll(/(?:^|[^\d.,])(\d{1,3}(?:[ .]\d{3}){1,2}|\d{1,8})\s*(?:f\s*cfa|xof|cfa|f)\b/g)) {
      amounts.push(m[1].replace(/[ .]/g, ''));
    }
    for (const m of s.matchAll(/\b(\d{1,3})\s*(mois|months?|ans?|annees?|years?|jours?|days?)\b/g)) {
      const count = Number(m[1]);
      const isDays = /^(jour|day)/.test(m[2]);
      const n = count * (/^(an|year)/.test(m[2]) ? 12 : 1);
      if (n && n <= (isDays ? 731 : 24)) durations.push(n + (isDays ? 'd' : 'm'));
      else warnings.push('Durée hors limites. Vérifiez les dates.');
    }
    if (/\b(mensuel(?:le)?|monthly)\b/.test(s)) durations.push('1m');
    if (/\b(annuel(?:le)?|annual|yearly)\b/.test(s)) durations.push('12m');
    const dates = Array.from(s.matchAll(datePattern));
    let previous = 0;
    for (const token of dates) {
      const before = s.slice(previous, token.index);
      previous = token.index + token[0].length;
      const date = dateToken(token[0]);
      if (!date) { warnings.push('Une date est invalide.'); continue; }
      if (/\b(fin|expire|expires|expiration|echeance|jusqu|renouvellement|renewal|next billing|until|end|ends|au|to)\b/.test(before)
        || (dates.length === 2 && /^\s*[-–—]\s*$/.test(before))) ends.push(date);
      else if (/\b(debut|activation|active le|demarrage|souscription|date d.abonnement|commence|start|starts|from|du)\b/.test(before)
        || (dates.length === 2 && token === dates[0] && /^\s*[-–—]\s*$/.test(s.slice(previous, dates[1].index)))) starts.push(date);
      else warnings.push('Date sans indication de début ou de fin. À vérifier.');
    }
  }
  const name = pick(names, 'client');
  const phone = pick(phones, 'téléphone');
  if (phone && localPhone) warnings.push('Indicatif +226 proposé. Vérifiez le numéro.');
  const start = pick(starts, 'début');
  const end = pick(ends, 'fin');
  const amount = Number(pick(amounts, 'montant')) || null;
  const duration = pick(durations, 'durée');
  let months = duration.endsWith('m') ? parseInt(duration, 10) : null;
  const days = duration.endsWith('d') ? parseInt(duration, 10) : null;
  if (start && end && !durations.length) {
    for (let n = 1; n <= 24; n++) if (nextMonth(start, n) === end) months = n;
  }
  const expectedEnd = durationEnd(start, months, days);
  const invalidRange = Boolean(start && end && (start >= end || nextMonth(start, 24) < end));
  if (invalidRange) warnings.push('Dates incompatibles. La fin doit suivre le début de 24 mois au maximum.');
  else if (end && expectedEnd && expectedEnd !== end) warnings.push('La durée et la fin ne concordent pas. Vérifiez la fin indiquée.');
  const detected = brands.filter(b => contains(text, b));
  const matches = products.filter(p => contains(text, p.name) && normalize(p.name).length > 2);
  const service = pick(detected.length ? detected : services.length ? services : matches.map(p => p.name), 'service');
  const plan = pick(plans.length ? plans : lines.flatMap(line =>
    line.match(/\b(?:premium(?: uhd 4k)?|standard|plus|pro|go|individuel|famille)\b/i)?.slice(0, 1) ?? []), 'formule');
  const label = service && plan && !contains(service, plan) ? (service + ' ' + plan).slice(0, 120) : service;
  return { name, phone, start, end, months, days, expectedEnd, amount, service, plan, label,
    invalidRange, warnings: [...new Set(warnings)] };
}

export type Capture = ReturnType<typeof parseCapture>;

export function matchCapture(c: Capture, products: Product[], prices: Price[]) {
  if (!c.service || (!c.months && !c.days) || c.invalidRange ||
    (c.end && c.end !== c.expectedEnd)) return;
  const offers = products.filter(p => contains(p.name, c.service) && !/^pack\b/i.test(p.name));
  const matches = prices.flatMap(price => {
    const product = offers.find(p => p.id === price.product_id);
    if (!product || price.months === null) return [];
    const days = Number(price.duration.match(/(\d+)\s*jours?\b/i)?.[1]) || null;
    if (c.days ? c.days !== days : days || price.months !== c.months) return [];
    if (c.plan && !contains(product.name + ' ' + price.duration, c.plan)) return [];
    return [{ product, price }];
  });
  // Le montant n'est jamais un critère suffisant pour choisir une offre.
  return matches.length === 1 ? matches[0] : undefined;
}

export function sameService(product: string, label: string, otherProduct: string | null, otherLabel: string) {
  return Boolean((product && product === otherProduct) || normalize(label) === normalize(otherLabel)
    || brands.some(b => contains(label, b) && contains(otherLabel, b)));
}
