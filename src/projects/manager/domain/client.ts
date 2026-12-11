import {createClient,type SupabaseClient} from '@supabase/supabase-js';
import {parseAggregate} from './aggregate';
import {isDemoMode} from '../../../demo/demoMode';
import {createDemoClient} from '../../../demo/demoClient';
export function createManagerClient(personalSession=false):SupabaseClient|null{
 if(isDemoMode())return createDemoClient();
 const url=import.meta.env.VITE_SUPABASE_URL;
 const key=import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
 // Only the authorised development project; no secret or legacy service key.
 if(url!=='https://iuhepuyfkplgznrqmxyn.supabase.co'||typeof key!=='string'||!key.startsWith('sb_publishable_'))return null;
 return createClient(url,key,{auth:{persistSession:personalSession,storageKey:personalSession?'jc-manager-personal-v1':'jc-public-ephemeral-v1',autoRefreshToken:true,detectSessionInUrl:false}});
}
export async function getAggregate(client:SupabaseClient){
 const {data,error}=await client.rpc('jc_dashboard');
 if(error)throw Error('Dashboard unavailable');
 return parseAggregate(data);
}
