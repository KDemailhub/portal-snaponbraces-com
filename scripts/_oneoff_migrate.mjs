import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'fs';

const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false }
});

const log = (...a) => console.log(...a);

// ---- 1. Purge demo patients ----
log('=== Purging demo patients ===');
const { data: demos, error: dErr } = await sb.from('patients').select('id, patient_name').like('patient_name', '[DEMO]%');
if (dErr) throw dErr;
log('Found demos:', demos.length);
for (const p of demos) {
  // delete dependent rows in safe order
  for (const t of ['receipts_via_invoices']) {} // handled by cascade
  const tables = ['expenses','receipts','invoices','production_jobs','tasks','appointments','clinical_notes','case_requests','plan_remarks','treatment_plans','phases'];
  for (const t of tables) {
    if (t === 'receipts') {
      // receipts cascade from invoices
      continue;
    }
    const { error } = await sb.from(t).delete().eq('patient_id', p.id);
    if (error && !error.message.includes('does not exist')) log(`  warn delete ${t}:`, error.message);
  }
  const { error: delErr } = await sb.from('patients').delete().eq('id', p.id);
  if (delErr) log('  ERROR deleting patient:', p.patient_name, delErr.message);
  else log('  deleted:', p.patient_name);
}

// ---- 2. Reset presets ----
log('\n=== Resetting presets ===');
const { error: wipeErr } = await sb.from('presets').delete().not('id','is',null);
if (wipeErr) log('wipe error:', wipeErr.message); else log('wiped presets');

const services = [
  ['Single arch Aligner Plan',100],['Refinement',25],['Reboot',50],['Both Arches Aligner Plan',150],
  ['Orthodontic Cephalometric and Photographic Analysis',15],['Orthodontic Model Analysis',15],
  ['Orthodontic Diagnosis Package (Ceph + Photo + Model)',30],
  ['Orthodontic Appliance Design B (Twin Block / Similar Appliance)',75],
  ['Orthodontic Appliance Design C (Bonded Palatal arches / expanders / nance / lingual arch / Single Arch removable Splints) (per arch)',30],
  ['Orthodontic Appliance Design A (IDB trays customised with VTO Positioners Splints dual arch)',90],
  ['Make Aligner 0.6 + 0.75 mm / model / 2 trays',17],['Make 0.75 mm tray / model PET',14],
  ['Make Aligner 0.5 + 0.6 + 0.75 mm tray / model / 3 trays',20],
  ['Make Aligner copolymer / layered - 1 aligner / model',17.5],
  ['edukD',0],['Self Ligating Brackets (6-6)',30],['Orthodontic Diagnosis Package + 3D simulation',45],
  ['Zr design',25.5],['DMLS',17],['PFT Titanium bridge design',29],
  ['Zr design Premium Plus',37],['Case Discussion',0],['Veneers',28],
];
const presetRows = services.map(([name, fee]) => ({
  name, type: 'service', fee_usd: fee, unit_price: fee, unit: 'service',
  applicable_modules: ['clinical','financial','production'], active: true,
  category: 'Service', mappings: {}, applies_to: {}, fields: {},
}));
const { error: insErr, count } = await sb.from('presets').insert(presetRows, { count: 'exact' });
if (insErr) log('insert error:', insErr.message); else log('inserted services:', presetRows.length);

// ---- 3. Targets ----
log('\n=== Creating entities + users ===');
const targets = [
  { name:'Pan Dental Surgery', type:'clinic', email:'pandental@dummy.local' },
  { name:'Elite Dental Clinic', type:'clinic', email:'elite@dummy.local' },
  { name:'Empire Dental Clinic', type:'clinic', email:'empire@dummy.local' },
  { name:'Whitestone Dental', type:'clinic', email:'whitestone@dummy.local' },
  { name:'The Esthetic Zone', type:'clinic', email:'estheticzone@dummy.local' },
  { name:'Mr. Emmanuel Sezarius', type:'doctor', email:'emmanuel.sezarius@dummy.local' },
  { name:'Mr. Pan Dental Admin Pan Dental', type:'doctor', email:'pandental.admin@dummy.local' },
  { name:'Mr. Kartik D', type:'doctor', email:'kartik.d@dummy.local' },
  { name:'Anand rana', type:'doctor', email:'anand.rana@dummy.local' },
  { name:'Dharmendrasinh Rana', type:'doctor', email:'dharmendrasinh.rana@dummy.local' },
  { name:'Hasnein Rashid', type:'doctor', email:'hasnein.rashid@dummy.local' },
];

const targetIdByName = {}; // name -> { userId, entityId }

// Fix typo on existing lab
await sb.from('settings_entities').update({ entity_name:'Pan Dental Surgery' }).eq('entity_name','Pan Dental Surgey');

for (const t of targets) {
  // create or get entity
  const { data: existing } = await sb.from('settings_entities').select('id').eq('entity_name', t.name).eq('entity_type', t.type).maybeSingle();
  let entityId = existing?.id;
  if (!entityId) {
    const { data: ent, error: eErr } = await sb.from('settings_entities').insert({
      entity_name: t.name, entity_type: t.type, email: t.email, country: t.type==='clinic'?'Tanzania':null,
    }).select('id').single();
    if (eErr) { log('  entity err', t.name, eErr.message); continue; }
    entityId = ent.id;
  }

  // create or get auth user
  const { data: list } = await sb.auth.admin.listUsers({ page: 1, perPage: 200 });
  let user = list.users.find(u => u.email === t.email);
  if (!user) {
    const password = 'Imported#' + Math.random().toString(36).slice(2,10);
    const { data: cu, error: cErr } = await sb.auth.admin.createUser({
      email: t.email, password, email_confirm: true,
      user_metadata: { display_name: t.name },
    });
    if (cErr) { log('  user err', t.name, cErr.message); continue; }
    user = cu.user;
    await sb.from('user_roles').insert({ user_id: user.id, role: t.type });
    await sb.from('profiles').upsert({ user_id: user.id, display_name: t.name, email: t.email, password_hint: 'Imported — please reset' }, { onConflict: 'user_id' });
    await sb.from('user_assignments').insert({ user_id: user.id, assignment_type: t.type, assignment_value: t.name, is_primary: true });
  }
  targetIdByName[t.name] = { userId: user.id, entityId };
  log('  ✓', t.name, '→', user.id.slice(0,8));
}

// PayPal txn id row → map to Pan Dental Surgery
targetIdByName['1V5223617B163852X'] = targetIdByName['Pan Dental Surgery'];

// ---- 4. Import invoices + receipts ----
log('\n=== Importing invoices ===');
const csv = readFileSync('/tmp/payments.csv','utf8').split(/\r?\n/).filter(Boolean);
const headers = csv[0].split(',');
const rows = [];
for (let i=1;i<csv.length;i++){
  // simple CSV parse with quoted fields
  const re = /("([^"]*)")|([^,]+)/g;
  const fields = [];
  let m;
  // Better: split respecting quotes
  const line = csv[i];
  let f='', q=false, out=[];
  for (let c=0;c<line.length;c++){
    const ch=line[c];
    if(ch==='"'){q=!q;continue;}
    if(ch===','&&!q){out.push(f);f='';continue;}
    f+=ch;
  }
  out.push(f);
  rows.push(out);
}
log('payment rows:', rows.length);

// Group by invoice number
const invMap = new Map();
for (const r of rows) {
  const [src,target,status,type,amt,date,tz,gw,url] = r;
  const invNum = src.replace('Invoice #','').trim();
  const amount = parseFloat(amt);
  const [dd,mm,yy] = date.split('/');
  const dateISO = `${yy}-${mm}-${dd}`;
  if (!invMap.has(invNum)) invMap.set(invNum, { target, payments: [] });
  invMap.get(invNum).payments.push({ amount, dateISO, type, gw, url, status });
}

const methodMap = { 'Bank Transfer':'bank_transfer','Cash':'cash','UPI':'upi','Check':'check','Credit Card':'card' };

let invCount=0, recCount=0;
for (const [invNum, info] of invMap) {
  const t = targetIdByName[info.target];
  if (!t) { log('  SKIP no target user for', info.target); continue; }
  const total = info.payments.reduce((s,p)=>s+p.amount,0);
  const earliest = info.payments.map(p=>p.dateISO).sort()[0];
  const { data: inv, error: iErr } = await sb.from('invoices').insert({
    user_id: t.userId, primary_user_id: t.userId, patient_name: info.target,
    invoice_number: invNum, display_id: '#'+invNum,
    status: 'paid', amount_usd: total, balance_due: 0, currency_local:'USD', exchange_rate:1,
    items: [{ description:'Imported from legacy export', qty:1, unit_price: total, amount: total }],
    type:'standard', created_at: earliest+'T00:00:00Z',
  }).select('id').single();
  if (iErr) { log('  invoice err', invNum, iErr.message); continue; }
  invCount++;
  for (const p of info.payments) {
    const { error: rErr } = await sb.from('receipts').insert({
      invoice_id: inv.id, amount: p.amount, payment_date: p.dateISO,
      payment_method: methodMap[p.type] || 'cash',
      reference_number: p.url.split('/').pop(),
      notes: 'Imported · ' + p.gw,
      currency_local:'USD', fx_rate:1, amount_base: p.amount,
    });
    if (rErr) log('  receipt err', invNum, rErr.message); else recCount++;
  }
}

log('\n=== Summary ===');
log('Invoices:', invCount, '/ Receipts:', recCount);
