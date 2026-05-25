import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'fs';

const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth:{persistSession:false} });
const log = (...a)=>console.log(...a);

// Resolve user IDs from existing dummy emails
const emails = {
  'Pan Dental Surgery':'pandental@dummy.local','Elite Dental Clinic':'elite@dummy.local',
  'Empire Dental Clinic':'empire@dummy.local','Whitestone Dental':'whitestone@dummy.local',
  'The Esthetic Zone':'estheticzone@dummy.local','Mr. Emmanuel Sezarius':'emmanuel.sezarius@dummy.local',
  'Mr. Pan Dental Admin Pan Dental':'pandental.admin@dummy.local','Mr. Kartik D':'kartik.d@dummy.local',
  'Anand rana':'anand.rana@dummy.local','Dharmendrasinh Rana':'dharmendrasinh.rana@dummy.local',
  'Hasnein Rashid':'hasnein.rashid@dummy.local',
};
const { data: list } = await sb.auth.admin.listUsers({ page:1, perPage:200 });
const targetIdByName = {};
for (const [name,email] of Object.entries(emails)) {
  const u = list.users.find(x=>x.email===email);
  if (u) targetIdByName[name] = { userId:u.id };
  else log('MISSING USER for', name);
}
targetIdByName['1V5223617B163852X'] = targetIdByName['Pan Dental Surgery'];

const csv = readFileSync('/dev-server/scripts/_payments.csv','utf8').split(/\r?\n/).filter(Boolean);
const rows=[];
for (let i=1;i<csv.length;i++){
  const line=csv[i]; let f='',q=false,out=[];
  for (let c=0;c<line.length;c++){const ch=line[c];
    if(ch==='"'){q=!q;continue;}
    if(ch===','&&!q){out.push(f);f='';continue;}
    f+=ch;
  } out.push(f); rows.push(out);
}
const invMap=new Map();
for (const r of rows){
  const [src,target,status,type,amt,date]=r;
  const invNum=src.replace('Invoice #','').trim();
  const [dd,mm,yy]=date.split('/');
  const dateISO=`${yy}-${mm}-${dd}`;
  if(!invMap.has(invNum)) invMap.set(invNum,{target,payments:[]});
  invMap.get(invNum).payments.push({amount:parseFloat(amt),dateISO,type:r[3],gw:r[7],url:r[8],status});
}
const methodMap={'Bank Transfer':'bank_transfer','Cash':'cash','UPI':'upi','Check':'check','Credit Card':'card'};

// Skip any invoice numbers already imported
const { data: existing } = await sb.from('invoices').select('invoice_number').not('invoice_number','is',null);
const have = new Set((existing||[]).map(x=>x.invoice_number));

let invCount=0, recCount=0, skipped=0;
for (const [invNum, info] of invMap){
  if (have.has(invNum)) { skipped++; continue; }
  const t=targetIdByName[info.target];
  if(!t){ log('skip no-user',info.target); continue; }
  const total=info.payments.reduce((s,p)=>s+p.amount,0);
  const earliest=info.payments.map(p=>p.dateISO).sort()[0];
  const { data: inv, error: iErr } = await sb.from('invoices').insert({
    user_id:t.userId, primary_user_id:t.userId, patient_name:info.target,
    invoice_number:invNum, display_id:'#'+invNum,
    status:'paid', amount_usd:total, balance_due:0, currency_local:'USD', exchange_rate:1,
    items:[{description:'Imported from legacy export',qty:1,unit_price:total,amount:total}],
    type:'standard', created_at:earliest+'T00:00:00Z',
  }).select('id').single();
  if(iErr){ log('inv err',invNum,iErr.message); continue; }
  invCount++;
  for(const p of info.payments){
    const { error: rErr } = await sb.from('receipts').insert({
      invoice_id:inv.id, amount:p.amount, payment_date:p.dateISO,
      payment_method: methodMap[p.type]||'cash',
      reference_number:p.url.split('/').pop(),
      notes:'Imported · '+p.gw, currency_local:'USD', fx_rate:1, amount_base:p.amount,
    });
    if(rErr) log('rec err',invNum,rErr.message); else recCount++;
  }
}
log('Invoices:',invCount,'Receipts:',recCount,'Skipped (existed):',skipped);
