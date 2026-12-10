// Private dashboard view model. No credentials, persistence or network calls.
export type StaffRole='owner'|'operator';
export type OrderStatus='pending'|'confirmed'|'fulfilled'|'cancelled';
export interface ManagerOrder {id:string;customer_id:string;status:OrderStatus;total:number;created_at:string}
export interface ManagerPayment {order_id:string;amount:number;verified_at:string}
export interface ManagerSubscription {id:string;order_item_id:string;starts_on:string;expires_on:string}
export interface DashboardSnapshot {
 orders:ManagerOrder[];
 payments:ManagerPayment[];
 subscriptions:ManagerSubscription[];
 customerCount:number;
 // The authenticated adapter must provide a complete, consistent snapshot.
}
export interface DashboardMetrics {
 receivedThisMonth:number; receivedAllTime:number; pendingCount:number; outstandingConfirmed:number;
 customerCount:number; activeSubscriptions:number; dueWithin7Days:number; expiredCount:number;
 upcoming:ManagerSubscription[];
}
const isoDate=(date:Date)=>date.toISOString().slice(0,10);
const dateOnly=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&isoDate(new Date(s))===s;
const validMoney=(n:number)=>Number.isSafeInteger(n)&&n>=0;
export function canAccessDashboard(role:unknown):role is StaffRole {return role==='owner'||role==='operator'}
export function canRecordPayment(role:unknown):boolean{return role==='owner'}
export function buildDashboard(snapshot:DashboardSnapshot,today:string):DashboardMetrics{
 if(!dateOnly(today))throw new Error('Date invalide');
 const date=new Date(today+'T00:00:00Z');
 const nextWeek=new Date(date);nextWeek.setUTCDate(nextWeek.getUTCDate()+7);
 const cutoff=isoDate(nextWeek);
 const month=today.slice(0,7);
 const monthStart=month+'-01T00:00:00Z';
 const tomorrow=new Date(date);tomorrow.setUTCDate(tomorrow.getUTCDate()+1);
 const until=tomorrow.getTime();
 if(!Number.isSafeInteger(snapshot.customerCount)||snapshot.customerCount<0)throw new Error('Compteur clients invalide');
 const orders=new Map(snapshot.orders.map(o=>[o.id,o]));
 if(orders.size!==snapshot.orders.length)throw new Error('Commandes dupliquées');
 const paid=new Map<string,number>();let receivedThisMonth=0,receivedAllTime=0;
 for(const p of snapshot.payments){
  const timestamp=Date.parse(p.verified_at);
  if(!orders.has(p.order_id)||!validMoney(p.amount)||p.amount===0||!Number.isFinite(timestamp)||timestamp>=until)throw new Error('Paiement invalide ou snapshot incohérent');
  receivedAllTime+=p.amount;paid.set(p.order_id,(paid.get(p.order_id)??0)+p.amount);
  if(timestamp>=Date.parse(monthStart))receivedThisMonth+=p.amount;
 }
 let pendingCount=0,outstandingConfirmed=0;
 for(const o of snapshot.orders){
  const amount=paid.get(o.id)??0;
  if(!validMoney(o.total)||o.total===0||amount>o.total||(o.status==='cancelled'&&amount!==0)||(o.status==='fulfilled'&&amount!==o.total))throw new Error('Commande incohérente');
  if(o.status==='pending'||o.status==='confirmed')pendingCount++;
  if(o.status==='confirmed')outstandingConfirmed+=o.total-amount;
 }
 let activeSubscriptions=0,expiredCount=0;const upcoming:ManagerSubscription[]=[];
 const subscriptionIds=new Set<string>();
 for(const s of snapshot.subscriptions){
  if(subscriptionIds.has(s.id)||!dateOnly(s.starts_on)||!dateOnly(s.expires_on)||s.expires_on<=s.starts_on)throw new Error('Abonnement invalide');
  subscriptionIds.add(s.id);
  if(s.expires_on<=today)expiredCount++;
  else if(s.starts_on<=today){activeSubscriptions++;if(s.expires_on<=cutoff)upcoming.push(s)}
 }
 upcoming.sort((a,b)=>a.expires_on.localeCompare(b.expires_on)||a.id.localeCompare(b.id));
 for(const amount of [receivedThisMonth,receivedAllTime,outstandingConfirmed])if(!validMoney(amount))throw new Error('Total hors limites');
 return {receivedThisMonth,receivedAllTime,pendingCount,outstandingConfirmed,customerCount:snapshot.customerCount,activeSubscriptions,dueWithin7Days:upcoming.length,expiredCount,upcoming};
}
