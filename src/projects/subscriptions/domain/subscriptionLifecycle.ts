export type SubscriptionState='draft'|'open'|'suspended'|'cancelled'|'archived';
export type ActivationState='pending'|'activated'|'cancelled';
export type Period={startsOn:string;endsOn:string;activation:ActivationState};
export type OperationalStatus='draft'|'planned'|'pending_activation'|'active'|'due_soon'|'expired'|'suspended'|'cancelled'|'archived';
export type PaymentStatus='unknown'|'unpaid'|'partial'|'paid'|'refunded'|'disputed';
const validDate=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
export function operationalStatus(state:SubscriptionState,periods:readonly Period[],today:string):OperationalStatus{
 if(!validDate(today)||periods.some(p=>!validDate(p.startsOn)||!validDate(p.endsOn)||p.endsOn<=p.startsOn))throw Error('Invalid dates');
 if(state!=='open')return state;
 const live=periods.filter(p=>p.activation!=='cancelled');
 const current=live.filter(p=>p.startsOn<=today&&today<p.endsOn);
 if(current.length>1)throw Error('Overlapping current periods');
 const p=current[0];
 if(p){
  if(p.activation!=='activated')return 'pending_activation';
  const end=new Date(today+'T00:00:00Z');end.setUTCDate(end.getUTCDate()+7);
  return p.endsOn<=end.toISOString().slice(0,10)?'due_soon':'active';
 }
 if(live.some(p=>p.startsOn>today))return 'planned';
 if(live.some(p=>p.endsOn<=today))return 'expired';
 return 'pending_activation';
}
export const isServiceActive=(status:OperationalStatus)=>status==='active'||status==='due_soon';
/** Only verified amounts are accepted; absent financial information is not a debt. */
export function paymentStatus(expected:number|null,verified:number|null,flag?:'refunded'|'disputed'):PaymentStatus{
 if(expected===null||verified===null)return 'unknown';
 if(!Number.isSafeInteger(expected)||expected<=0||!Number.isSafeInteger(verified)||verified<0||verified>expected)throw Error('Invalid payment totals');
 if(flag)return flag;
 return verified===expected?'paid':verified===0?'unpaid':'partial';
}
