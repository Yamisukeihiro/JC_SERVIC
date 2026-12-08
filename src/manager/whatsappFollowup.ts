// Human-reviewed WhatsApp drafts only. Never send messages or process payments automatically.
export type FollowupOrder={id:string;status:string;total:number};
export type Followup={label:string;url:string};
const money=(amount:number)=>amount.toLocaleString('fr-FR')+' FCFA';
export function whatsappFollowup(phone:string|undefined,order:FollowupOrder,balance:number|null):Followup|null{
 if(typeof phone!=='string'||!/^\+[1-9][0-9]{7,14}$/.test(phone)||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(order.id)||!Number.isSafeInteger(order.total)||order.total<1||balance===null||!Number.isSafeInteger(balance)||balance<0||balance>order.total)return null;
 const ref='Commande '+order.id;
 let label:string,message:string;
 if(order.status==='pending'&&balance===order.total){
  label='Préparer la confirmation sur WhatsApp';message='Bonjour, ici JC Services. Nous avons préparé votre demande. '+ref+' : '+money(order.total)+'. Merci de confirmer les offres et les modalités avec nous avant tout règlement.';
 }else if(order.status==='confirmed'&&balance>0){
  label='Préparer le rappel de règlement sur WhatsApp';message='Bonjour, ici JC Services. '+ref+' : le solde enregistré est de '+money(balance)+'. Si vous avez déjà réglé, merci de nous communiquer la référence de transaction. Sinon, confirmons ensemble les modalités avant votre règlement.';
 }else if(order.status==='confirmed'&&balance===0){
  label='Préparer la confirmation du règlement sur WhatsApp';message='Bonjour, ici JC Services. Le règlement de votre commande a été vérifié. '+ref+' : '+money(order.total)+'. Nous vous tiendrons informé de la livraison.';
 }else if(order.status==='fulfilled'&&balance===0){
  label='Préparer le suivi de livraison sur WhatsApp';message='Bonjour, ici JC Services. Votre commande a été enregistrée comme livrée. '+ref+'. N’hésitez pas à nous contacter en cas de difficulté.';
 }else return null;
 return {label,url:'https://wa.me/'+phone.slice(1)+'?text='+encodeURIComponent(message)};
}
