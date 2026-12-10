export type Invite = {access_token:string;refresh_token:string;recovery?:true}|{invalid:true};
export function parseInvitation(hash:string):Invite|null{
 const params=new URLSearchParams(hash.replace(/^#/,''));
 const kind=params.get('type');
 if(kind!=='invite'&&kind!=='recovery'&&!params.has('error_code'))return null;
 const access_token=params.get('access_token'),refresh_token=params.get('refresh_token');
 return access_token&&refresh_token&&!params.has('error')&&!params.has('error_code')?{access_token,refresh_token,...(kind==='recovery'?{recovery:true as const}:{})}:{invalid:true};
}
