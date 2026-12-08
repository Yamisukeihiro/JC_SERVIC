export type OperationAction='customer'|'order'|'renewal';
export type PendingOperation={id:string;signature:string};
export function requestFor(previous:PendingOperation|null,action:OperationAction,payload:unknown,newId:()=>string):PendingOperation{
 const signature=JSON.stringify([action,payload]);
 return previous?.signature===signature?previous:{id:newId(),signature};
}
