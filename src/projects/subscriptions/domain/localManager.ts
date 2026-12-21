export type LocalClient={id:string;name:string;firstName?:string;email?:string;phone:string;note:string};
export type LocalSale={id:string;clientId:string;offer:string;amount:number;paid:number;due:string;startsOn?:string;months?:number;renewalOf?:string};
export type LocalData={version:1;clients:LocalClient[];sales:LocalSale[]};
export const LOCAL_KEY='jc-manager-local-v1';
export const emptyLocal=():LocalData=>({version:1,clients:[],sales:[]});
const str=(v:unknown,min:number,max:number):v is string=>typeof v==='string'&&v.length>=min&&v.length<=max;
const id=(v:unknown):v is string=>str(v,36,36)&&/^[a-f0-9-]+$/i.test(v);
const money=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=100000000;
const date=(v:unknown):v is string=>typeof v==='string'&&(v===''||(/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v));
export function parseLocal(v:unknown):LocalData{
 if(!v||typeof v!=='object')throw Error('Format inconnu');
 const d=v as LocalData;
 if(d.version!==1||!Array.isArray(d.clients)||!Array.isArray(d.sales)||d.clients.length>1000||d.sales.length>5000)throw Error('Format ou capacité invalide');
 const ids=new Set<string>();for(const c of d.clients){if(!c||!id(c.id)||ids.has(c.id)||!str(c.name,1,100)||(c.firstName!==undefined&&!str(c.firstName,0,100))||(c.email!==undefined&&!str(c.email,0,254))||!str(c.phone,0,24)||!str(c.note,0,500))throw Error('Client invalide');ids.add(c.id)}
 const sales=new Set<string>();for(const s of d.sales){if(!s||!id(s.id)||sales.has(s.id)||!ids.has(s.clientId)||!str(s.offer,1,120)||!money(s.amount)||s.amount===0||!money(s.paid)||s.paid>s.amount||!date(s.due)||(s.startsOn!==undefined&&(!date(s.startsOn)||!!(s.startsOn&&s.due&&s.startsOn>=s.due)))||(s.months!==undefined&&(!Number.isInteger(s.months)||s.months<1||s.months>24))||(s.renewalOf!==undefined&&!id(s.renewalOf)))throw Error('Vente invalide');sales.add(s.id)}
 const byId=new Map(d.sales.map(s=>[s.id,s]));const renewed=new Set<string>();for(const s of d.sales){if(!s.renewalOf)continue;const prev=byId.get(s.renewalOf);if(!prev||prev.id===s.id||prev.clientId!==s.clientId||!prev.due||!s.due||s.due<=prev.due||renewed.has(prev.id))throw Error('Renouvellement invalide');renewed.add(prev.id)}
 return {version:1,clients:d.clients.map(({id,name,firstName,email,phone,note})=>({id,name,...(firstName?{firstName}:{}),...(email?{email}:{}),phone,note})),sales:d.sales.map(({id,clientId,offer,amount,paid,due,startsOn,months,renewalOf})=>({id,clientId,offer,amount,paid,due,...(startsOn?{startsOn}:{}),...(months?{months}:{}),...(renewalOf?{renewalOf}:{})}))};
}
export function localTotals(d:LocalData,today:string){
 return {clients:d.clients.length,sales:d.sales.length,received:d.sales.reduce((n,s)=>n+s.paid,0),remaining:d.sales.reduce((n,s)=>n+s.amount-s.paid,0),due:currentSubscriptions(d).filter(s=>s.due<=today).length};
}

export type DueStatus='expired'|'due'|'active'|'none';
export function dueStatus(due:string,today:string):DueStatus{
 if(!due)return 'none';
 if(due<=today)return 'expired';
 const end=new Date(today+'T00:00:00Z');end.setUTCDate(end.getUTCDate()+7);
 return due<=end.toISOString().slice(0,10)?'due':'active';
}
export function nextMonth(due:string,months:number):string{
 if(!date(due)||!due||!Number.isInteger(months)||months<1||months>24)throw Error('Invalid date');
 const d=new Date(due+'T00:00:00Z'),day=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+months);
 const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();d.setUTCDate(Math.min(day,last));return d.toISOString().slice(0,10);
}

export function currentSubscriptions(d:LocalData){const renewed=new Set(d.sales.map(s=>s.renewalOf).filter(Boolean));return d.sales.filter(s=>s.due&&!renewed.has(s.id)).sort((a,b)=>a.due.localeCompare(b.due));}

type CalendarPeriod = Pick<LocalSale, 'id' | 'due' | 'offer'> & {
  clientName: string;
  formula?: string | null;
};

function singleLine(value: string) {
  return value.replace(/[\s\u0000-\u001f\u007f]+/gu, ' ').trim();
}

function calendarText(value: string) {
  return singleLine(value).replace(/[\\,;]/g, '\\$&');
}

export function reminderLabel(offer: string, formula?: string | null) {
  const name = singleLine(offer);
  const plan = singleLine(formula ?? '');
  if (!name || !plan) return name || plan || 'Offre non renseignée';
  const lower = name.toLowerCase();
  const suffix = plan.toLowerCase();
  if (lower === suffix || lower.endsWith(' (' + suffix + ')')) return name;
  // Catalogue labels can include the duration of the first period, even after a renewal.
  const base = name.replace(/\s+—\s+\d+\s+(?:mois|ans?|jours?)(?:\s*\([^)]*\))?$/iu, '');
  if (base === name && [' — ', ' - ', ' · ', ' '].some(sep => lower.endsWith(sep + suffix))) return name;
  return base + ' (' + plan + ')';
}

export function reminderTitle(client: string, offer: string, formula?: string | null) {
  return (singleLine(client) || 'Client non renseigné') + ' — ' + reminderLabel(offer, formula);
}

export function reminderDay(due: string, today: string) {
  const day = new Date(due + 'T00:00:00Z');
  day.setUTCDate(day.getUTCDate() - 3);
  if (day.toISOString().slice(0, 10) <= today) {
    return 'Le délai de 3 jours est atteint. Vérifiez l’heure de l’alerte dans votre agenda.';
  }
  return 'Alerte prévue le ' + day.toLocaleDateString('fr-FR', { timeZone: 'UTC', dateStyle: 'long' }) + ' · 3 jours avant';
}

// iCalendar folds content lines at 75 octets, including the continuation space.
function foldCalendarLine(line: string) {
  const encoder = new TextEncoder();
  let result = '';
  let bytes = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (bytes + size > 75) {
      result += '\r\n ';
      bytes = 1;
    }
    result += char;
    bytes += size;
  }
  return result;
}

// Keep personal details out of Downloads. Use the due date and export time
// so old files named after a subscription code are easy to distinguish.
export function calendarFilename(due: string, stamp = new Date()) {
  if (!due || !date(due)) throw Error('Échéance invalide');
  return 'jc-echeance-' + due + '-' + stamp.toISOString().slice(11, 19).replaceAll(':', '') + '.ics';
}

export function subscriptionCalendar(s: CalendarPeriod, stamp = new Date()): string {
  if (!id(s.id) || !s.due || !date(s.due) || !Number.isFinite(stamp.getTime())) {
    throw Error('Échéance invalide');
  }
  const next = new Date(s.due + 'T00:00:00Z');
  next.setUTCDate(next.getUTCDate() + 1);
  const title = calendarText(reminderTitle(s.clientName, s.offer, s.formula));
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//JC Services//JC Manager//FR',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    // A separate, stable UID keeps named events distinct from legacy
    // imports whose saved title may still contain the subscription code.
    'UID:jc-named-' + s.id + '@jc-manager.local',
    'DTSTAMP:' + stamp.toISOString().replace(/[-:]|\.\d{3}/g, ''),
    'DTSTART;VALUE=DATE:' + s.due.replaceAll('-', ''),
    'DTEND;VALUE=DATE:' + next.toISOString().slice(0, 10).replaceAll('-', ''),
    'CLASS:PRIVATE',
    'SEQUENCE:1',
    'SUMMARY:' + title,
    'DESCRIPTION:' + title + '\\nRenouvellement dans JC Manager',
    'BEGIN:VALARM',
    'TRIGGER:-P3D',
    'ACTION:DISPLAY',
    'DESCRIPTION:' + title + ' — Échéance dans trois jours',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].map(foldCalendarLine).join('\r\n');
}
export function localRenewalMessage(s:LocalSale,c:LocalClient):string|null{
 if(s.clientId!==c.id||!s.due||!date(s.due)||!/^\+[1-9][0-9]{7,14}$/.test(c.phone))return null;
 const text='Bonjour '+clientDisplayName(c)+', votre abonnement '+s.offer+' arrive à échéance le '+s.due+'. Souhaitez-vous le renouveler ? JC Services.';
 return 'https://wa.me/'+c.phone.slice(1)+'?text='+encodeURIComponent(text);
}

export const clientDisplayName=(c:LocalClient)=>[c.name,c.firstName].filter(Boolean).join(' ');
export const localSubscriptionStatus=(s:LocalSale,today:string)=>s.due&&s.due<=today?'expired':s.startsOn&&s.startsOn>today?'planned':dueStatus(s.due,today);
export function searchLocalSubscription(s:LocalSale,c:LocalClient|undefined,query:string){const normalized=(v:string)=>v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();return normalized([s.offer,c?clientDisplayName(c):'',c?.phone??'',c?.email??''].join(' ')).includes(normalized(query.trim()))}

/** Only known dates are proposed; contact email is not necessarily an assigned account. */
export function localTransferCandidates(data:LocalData){const clients=new Map(data.clients.map(c=>[c.id,c]));return currentSubscriptions(data).filter(s=>/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(s.id)).map(s=>{const c=clients.get(s.clientId)!;return {id:s.id,last_name:c.name,first_name:c.firstName??'',phone:/^\+[1-9][0-9]{7,14}$/.test(c.phone)?c.phone:'',assigned_email:'',service:s.offer,starts_on:s.startsOn??'',months:s.months??0,note:'',originalExpiry:s.due}})}

/** V2 reconciliation preview: includes every historical period, not only the current sale.
 * Read-only, no customer or payment is created; missing facts are not inferred.
 */
export function localMigrationPreview(raw:unknown){
 const data=parseLocal(raw),clients=new Map(data.clients.map(c=>[c.id,c])),sales=new Map(data.sales.map(s=>[s.id,s]));
 const uuid=(v:string)=>/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
 return data.sales.map(s=>{
  const c=clients.get(s.clientId)!;
  const problems:string[]=[];
  if(!uuid(s.id)||!uuid(c.id))problems.push('invalid_id');
  if(!s.startsOn||!s.due)problems.push('missing_dates');
  if(s.renewalOf&&s.startsOn&&s.startsOn<(sales.get(s.renewalOf)?.due??''))problems.push('overlap');
  if(s.renewalOf&&sales.get(s.renewalOf)?.offer!==s.offer)problems.push('service_changed');
  if(!/^\+[1-9][0-9]{7,14}$/.test(c.phone))problems.push('phone_review');
  return {legacyId:s.id,legacyClientId:s.clientId,previousLegacyId:s.renewalOf??null,clientName:clientDisplayName(c),phone:c.phone,service:s.offer,startsOn:s.startsOn??null,endsOn:s.due||null,months:s.months??null,problems,paymentStatus:'unknown' as const};
 }).sort((a,b)=>(a.endsOn??'').localeCompare(b.endsOn??'')||a.legacyId.localeCompare(b.legacyId));
}
