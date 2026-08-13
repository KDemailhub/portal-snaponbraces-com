import { createClient } from '@supabase/supabase-js';
const URL=process.env.SUPABASE_URL!, ANON=process.env.SUPABASE_PUBLISHABLE_KEY!, SR=process.env.SUPABASE_SERVICE_ROLE_KEY!;
const ORG='10b658b5-b4b9-45a2-9ea4-979e9a953675';
const c=createClient(URL,ANON,{auth:{persistSession:false}});
const { data:s, error }=await c.auth.signInWithPassword({email:'proof.tester@inkd-test.local',password:'Aa1!provisionproof2026'});
if(error) throw error;
const { count }=await c.from('patients').select('id',{count:'exact',head:true});
console.log('RLS-visible projects for tester (can_access_patient path):', count);
const d=createClient(URL,ANON,{auth:{persistSession:false}});
const ds=await d.auth.signInWithPassword({email:'proof.driver@inkd-test.local',password:'Aa1!provisionproof2026'});
if(ds.error) throw ds.error;
for (const fn of ['org_people_overview','org_assignment_overview']) {
  const r=await d.rpc(fn,{ _org: ORG });
  console.log('\n==',fn,r.error? r.error.message : JSON.stringify(r.data,null,1).slice(0,2500));
}
const inv=await d.from('member_invites').select('email,status,last_error,created_at');
console.log('\n== invites', JSON.stringify(inv.data));
const roleless=await d.rpc('org_roleless_accounts',{ _org: ORG });
console.log('\n== roleless', roleless.error? roleless.error.message : JSON.stringify(roleless.data));
process.exit(0);
