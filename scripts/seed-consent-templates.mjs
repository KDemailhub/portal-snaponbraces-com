#!/usr/bin/env node
/**
 * seed-consent-templates — writes the starter set of consent forms.
 *
 * Each form mixes two kinds of blank:
 *   {{patient_name}} etc.   filled automatically from the project record
 *   {{fill.<token>}}        filled by whoever prepares the form; the token is
 *                           the field label slugged (see src/lib/consent-fill.ts)
 *
 * Idempotent by name: an existing form with the same name is updated, not
 * duplicated. Legal wording is a starting point and should be reviewed by the
 * practice before use.
 */
const URL_BASE = process.env.SUPABASE_URL, KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!URL_BASE || !KEY) { console.error('backend credentials missing'); process.exit(1); }
const DRY = process.argv.includes('--dry');

let seq = 0;
const uid = (n) => `seed-${n}-${++seq}`;
const sec = (title, elements) => ({ id: uid('sec'), kind: 'section', title, elements, collapsed: false });
const el = (type, label, extra = {}) => ({ id: uid('el'), kind: 'element', type, label, required: false, ...extra });

const HEAD = `<h2 style="text-align:center;margin:0">{{clinic_name}}</h2>
<p style="text-align:center;margin:2px 0 14px">Informed Consent</p>
<table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:12px">
<tr><td>Patient: <b>{{patient_name}}</b></td><td>File / MR No.: <b>{{patient_code}}</b></td></tr>
<tr><td>Age / Sex: <b>{{patient_age}} / {{patient_gender}}</b></td><td>Date: <b>{{today_date}}</b></td></tr>
<tr><td>Treating doctor: <b>{{doctor_name}}</b></td><td>Clinic: <b>{{clinic_name}}</b></td></tr>
</table>`;

const SIGN = `<table style="width:100%;border-collapse:collapse;font-size:13px;margin-top:26px">
<tr><td style="padding-top:28px">Patient / Guardian signature: ______________________</td>
<td style="padding-top:28px">Date: {{today_date}}</td></tr>
<tr><td style="padding-top:28px">Name of guardian (if patient is a minor): {{fill.name_of_guardian_if_minor}}</td>
<td style="padding-top:28px">Relationship: {{fill.relationship_to_patient}}</td></tr>
<tr><td style="padding-top:28px">Doctor signature: ______________________</td>
<td style="padding-top:28px">{{doctor_name}}</td></tr>
<tr><td style="padding-top:28px">Witness: {{fill.witness_name}}</td><td style="padding-top:28px">Signature: ______________________</td></tr>
</table>
<p style="font-size:11px;color:#666;margin-top:14px">Prepared {{today_date}} {{today_time}} · {{printed_by}}</p>`;

const guardianSection = sec('Signatories', [
  el('text', 'Name of guardian (if minor)'),
  el('text', 'Relationship to patient'),
  el('text', 'Witness name'),
]);

const TEMPLATES = [
  {
    name: 'Orthodontic Treatment — Informed Consent',
    category: 'orthodontic',
    body_html: `${HEAD}
<p>I have been examined and advised orthodontic treatment. The plan explained to me is
<b>{{fill.treatment_plan_advised}}</b> using <b>{{fill.appliance_type}}</b>, with an estimated
duration of <b>{{fill.estimated_duration_months}}</b> months. Extractions advised:
<b>{{fill.extractions_advised}}</b>.</p>
<h3>What I understand about the treatment</h3>
<ul>
<li>Orthodontic treatment moves teeth gradually; the duration is an estimate and may change with growth, response and my cooperation.</li>
<li>Regular appointments as advised (approximately every {{fill.recall_interval_weeks}} weeks) are essential. Missed appointments extend treatment and may compromise the result.</li>
<li>Excellent brushing is required. Poor hygiene can cause decay, permanent white marks, gum swelling and bone loss.</li>
<li>Hard, sticky and sugary food can break the appliance. Repeated breakages extend treatment and may attract additional charges.</li>
</ul>
<h3>Risks and limitations explained to me</h3>
<ul>
<li>Discomfort, ulcers and difficulty chewing in the first days after each adjustment.</li>
<li>Root shortening, gum recession, or loss of tooth vitality in rare cases; a previously injured tooth may need root canal treatment.</li>
<li>Jaw joint (TMJ) symptoms such as clicking or pain may appear or worsen.</li>
<li>Some cases need minor surgery, implants/anchorage devices, restorations or a jaw operation for an ideal result.</li>
<li>Teeth tend to move back after treatment. <b>Retainers must be worn exactly as instructed, indefinitely.</b> Relapse after stopping retainer wear is not the clinic's responsibility.</li>
<li>Existing decay, gum disease, missing teeth or previous restorations may limit the achievable result.</li>
<li>Treatment may need to be stopped early if I do not cooperate; the teeth may then be left in a compromised position.</li>
</ul>
<h3>Financial understanding</h3>
<p>Total treatment fee agreed: <b>{{fill.total_fee}}</b>. Payment schedule:
<b>{{fill.payment_schedule}}</b>. Records, retainers, replacement of lost appliances and
treatment extending beyond the estimated duration may be charged separately as explained to me.</p>
<h3>Special notes</h3>
<p>{{fill.special_notes}}</p>
<p>I have read (or had read to me) the above, my questions have been answered, and I consent
to orthodontic treatment as described. I confirm the medical and dental history I have given is
complete and correct.</p>${SIGN}`,
    fields: [
      sec('Treatment advised', [
        el('text', 'Treatment plan advised'),
        el('dropdown', 'Appliance type', { options: ['Metal braces', 'Ceramic braces', 'Self-ligating braces', 'Clear aligners', 'Removable appliance', 'Functional appliance'] }),
        el('number', 'Estimated duration months'),
        el('text', 'Extractions advised'),
        el('number', 'Recall interval weeks'),
      ]),
      sec('Financial', [
        el('text', 'Total fee'),
        el('text', 'Payment schedule'),
      ]),
      sec('Consent confirmations', [
        el('checkbox', 'Confirmed by patient', { options: ['Risks and limitations explained', 'Retainer requirement explained', 'Fees and schedule explained', 'Photographs / records permitted'], allow_multiple: true }),
        el('textarea', 'Special notes'),
      ]),
      guardianSection,
    ],
  },
  {
    name: 'Tooth Extraction / Minor Oral Surgery — Informed Consent',
    category: 'surgical',
    body_html: `${HEAD}
<p>I consent to the removal of <b>{{fill.teeth_to_be_removed}}</b> under
<b>{{fill.anaesthesia_type}}</b>, and to any additional procedure the doctor judges necessary
during surgery for my safety.</p>
<h3>Risks explained to me</h3>
<ul>
<li>Pain, swelling, bruising and limited mouth opening for some days.</li>
<li>Bleeding, infection or delayed healing (dry socket), which may need further visits.</li>
<li>Numbness of lip, chin or tongue, usually temporary but rarely permanent.</li>
<li>Injury to adjacent teeth or fillings; fracture of jaw or sinus opening in difficult cases.</li>
<li>Root fragments may be left deliberately if removing them poses greater risk.</li>
<li>Need for a follow-up procedure, stitches or referral to a specialist.</li>
</ul>
<p>I have disclosed all medicines I take (including blood thinners), allergies and medical
conditions. Additional notes: {{fill.medical_notes}}</p>${SIGN}`,
    fields: [
      sec('Procedure', [
        el('text', 'Teeth to be removed'),
        el('dropdown', 'Anaesthesia type', { options: ['Local anaesthesia', 'Local with sedation', 'General anaesthesia'] }),
        el('textarea', 'Medical notes'),
      ]),
      guardianSection,
    ],
  },
  {
    name: 'Root Canal Treatment — Informed Consent',
    category: 'endodontic',
    body_html: `${HEAD}
<p>I consent to root canal treatment of <b>{{fill.teeth_treated}}</b>, expected to be completed
in about <b>{{fill.number_of_visits}}</b> visit(s).</p>
<h3>What I understand</h3>
<ul>
<li>Success is high but not guaranteed; some teeth need retreatment, a minor surgical procedure, or removal.</li>
<li>Instruments may separate inside the canal, or a canal may be blocked or missed because of anatomy.</li>
<li>The tooth becomes brittle and normally requires a crown; without it the tooth may fracture.</li>
<li>Temporary pain or swelling between visits, and possible discolouration of the tooth.</li>
</ul>
<p>Notes: {{fill.special_notes}}</p>${SIGN}`,
    fields: [
      sec('Procedure', [
        el('text', 'Teeth treated'),
        el('number', 'Number of visits'),
        el('textarea', 'Special notes'),
      ]),
      guardianSection,
    ],
  },
  {
    name: 'Dental Implant — Informed Consent',
    category: 'implant',
    body_html: `${HEAD}
<p>I consent to placement of <b>{{fill.number_of_implants}}</b> implant(s) at
<b>{{fill.implant_sites}}</b>, with <b>{{fill.grafting_required}}</b> bone grafting, and to the
planned restoration <b>{{fill.planned_restoration}}</b>.</p>
<h3>Risks explained to me</h3>
<ul>
<li>The implant may fail to integrate and need removal and replacement.</li>
<li>Infection, gum recession, bone loss, or injury to nerves, sinus or adjacent teeth.</li>
<li>Smoking, diabetes, poor hygiene and grinding significantly reduce success.</li>
<li>Total treatment takes several months and requires lifelong maintenance visits.</li>
</ul>
<p>Fee agreed: <b>{{fill.total_fee}}</b>. Notes: {{fill.special_notes}}</p>${SIGN}`,
    fields: [
      sec('Procedure', [
        el('number', 'Number of implants'),
        el('text', 'Implant sites'),
        el('dropdown', 'Grafting required', { options: ['no', 'yes'] }),
        el('text', 'Planned restoration'),
        el('text', 'Total fee'),
        el('textarea', 'Special notes'),
      ]),
      guardianSection,
    ],
  },
  {
    name: 'Local Anaesthesia / Sedation — Informed Consent',
    category: 'anaesthesia',
    body_html: `${HEAD}
<p>I consent to <b>{{fill.anaesthesia_type}}</b> for the planned procedure
<b>{{fill.procedure}}</b>.</p>
<ul>
<li>Temporary numbness, and risk of accidentally biting the lip or cheek until it wears off.</li>
<li>Injection-site soreness, bruising or, rarely, prolonged numbness.</li>
<li>Rapid heartbeat, dizziness or fainting; allergic reaction in rare cases.</li>
<li>For sedation: I will not drive and will be accompanied by a responsible adult
(<b>{{fill.escort_name}}</b>), and I have followed the fasting instructions given.</li>
</ul>
<p>Allergies and current medicines: {{fill.allergies_and_medicines}}</p>${SIGN}`,
    fields: [
      sec('Details', [
        el('dropdown', 'Anaesthesia type', { options: ['Local anaesthesia', 'Nitrous oxide sedation', 'Oral sedation', 'IV sedation'] }),
        el('text', 'Procedure'),
        el('text', 'Escort name'),
        el('textarea', 'Allergies and medicines'),
      ]),
      guardianSection,
    ],
  },
  {
    name: 'Photographs, Records and Media Use — Consent',
    category: 'media',
    body_html: `${HEAD}
<p>I permit {{clinic_name}} to take clinical photographs, scans, x-rays and video of my
teeth and face as part of my records, and to use them as ticked below.</p>
<ul>
<li>Records are stored securely and used for diagnosis, treatment planning and lab work.</li>
<li>Any use beyond my records is optional; I may refuse it without affecting my treatment.</li>
<li>I may withdraw permission in writing at any time; material already published may not be recoverable.</li>
</ul>
<p>Permission granted for: <b>{{fill.permitted_uses}}</b>. Restrictions:
{{fill.restrictions}}</p>${SIGN}`,
    fields: [
      sec('Permissions', [
        el('checkbox', 'Permitted uses', { options: ['Clinical records only', 'Teaching and lectures', 'Clinic website', 'Social media', 'Printed material'], allow_multiple: true }),
        el('textarea', 'Restrictions'),
      ]),
      guardianSection,
    ],
  },
];

async function rest(path, init = {}) {
  const res = await fetch(`${URL_BASE}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', Prefer: 'return=representation', ...(init.headers || {}) },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${path}: ${res.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

const existing = await rest('consent_templates?select=id,name');
const byName = new Map(existing.map((t) => [t.name.toLowerCase(), t.id]));

for (const t of TEMPLATES) {
  const id = byName.get(t.name.toLowerCase());
  const row = { name: t.name, category: t.category, body_html: t.body_html, fields: t.fields, is_active: true };
  console.log(`${id ? 'update' : 'create'}  ${t.name}`);
  if (DRY) continue;
  if (id) await rest(`consent_templates?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify(row) });
  else await rest('consent_templates', { method: 'POST', body: JSON.stringify(row) });
}
console.log(DRY ? 'dry run — nothing written' : 'done');
