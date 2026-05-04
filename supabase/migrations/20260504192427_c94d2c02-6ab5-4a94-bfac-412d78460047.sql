
ALTER TABLE public.presets
  ADD COLUMN IF NOT EXISTS code text,
  ADD COLUMN IF NOT EXISTS applicable_modules text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS mappings jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS parent_id uuid REFERENCES public.presets(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS company_id uuid;

CREATE INDEX IF NOT EXISTS idx_presets_type_active ON public.presets(type, active);
CREATE INDEX IF NOT EXISTS idx_presets_code ON public.presets(code) WHERE code IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_presets_applicable_modules ON public.presets USING GIN (applicable_modules);
CREATE INDEX IF NOT EXISTS idx_presets_mappings ON public.presets USING GIN (mappings);

INSERT INTO public.presets (name, type, category, code, unit_price, applicable_modules, mappings)
SELECT * FROM (VALUES
  ('Periodic oral evaluation','procedure','diagnostic','D0120',40::numeric,ARRAY['clinical','financial'],'{"auto_invoice_on":"completed"}'::jsonb),
  ('Comprehensive oral evaluation','procedure','diagnostic','D0150',75::numeric,ARRAY['clinical','financial'],'{"auto_invoice_on":"completed"}'::jsonb),
  ('Limited oral evaluation - problem focused','procedure','diagnostic','D0140',60::numeric,ARRAY['clinical','financial'],'{"auto_invoice_on":"completed"}'::jsonb),
  ('Bitewing radiographs - 2 films','procedure','diagnostic','D0272',35::numeric,ARRAY['clinical','financial'],'{"auto_invoice_on":"completed"}'::jsonb),
  ('Bitewing radiographs - 4 films','procedure','diagnostic','D0274',55::numeric,ARRAY['clinical','financial'],'{"auto_invoice_on":"completed"}'::jsonb),
  ('Panoramic radiograph','procedure','diagnostic','D0330',95::numeric,ARRAY['clinical','financial'],'{"auto_invoice_on":"completed"}'::jsonb),
  ('Periapical radiograph - first','procedure','diagnostic','D0220',30::numeric,ARRAY['clinical','financial'],'{"auto_invoice_on":"completed"}'::jsonb),
  ('Cone beam CT','procedure','diagnostic','D0367',250::numeric,ARRAY['clinical','financial'],'{"auto_invoice_on":"completed"}'::jsonb),
  ('Prophylaxis - adult','procedure','preventive','D1110',95::numeric,ARRAY['clinical','financial'],'{"auto_invoice_on":"completed"}'::jsonb),
  ('Prophylaxis - child','procedure','preventive','D1120',75::numeric,ARRAY['clinical','financial'],'{"auto_invoice_on":"completed"}'::jsonb),
  ('Topical application of fluoride varnish','procedure','preventive','D1206',35::numeric,ARRAY['clinical','financial'],'{"auto_invoice_on":"completed"}'::jsonb),
  ('Sealant - per tooth','procedure','preventive','D1351',50::numeric,ARRAY['clinical','financial'],'{"auto_invoice_on":"completed"}'::jsonb),
  ('Amalgam - one surface','procedure','restorative','D2140',135::numeric,ARRAY['clinical','financial'],'{"icd10":["K02.5"],"auto_invoice_on":"completed"}'::jsonb),
  ('Amalgam - two surfaces','procedure','restorative','D2150',170::numeric,ARRAY['clinical','financial'],'{"icd10":["K02.5"],"auto_invoice_on":"completed"}'::jsonb),
  ('Composite - one surface, anterior','procedure','restorative','D2330',155::numeric,ARRAY['clinical','financial'],'{"icd10":["K02.5"],"auto_invoice_on":"completed"}'::jsonb),
  ('Composite - two surfaces, anterior','procedure','restorative','D2331',195::numeric,ARRAY['clinical','financial'],'{"icd10":["K02.5"],"auto_invoice_on":"completed"}'::jsonb),
  ('Composite - one surface, posterior','procedure','restorative','D2391',180::numeric,ARRAY['clinical','financial'],'{"icd10":["K02.5"],"auto_invoice_on":"completed"}'::jsonb),
  ('Composite - two surfaces, posterior','procedure','restorative','D2392',220::numeric,ARRAY['clinical','financial'],'{"icd10":["K02.5"],"auto_invoice_on":"completed"}'::jsonb),
  ('Composite - three surfaces, posterior','procedure','restorative','D2393',265::numeric,ARRAY['clinical','financial'],'{"icd10":["K02.5"],"auto_invoice_on":"completed"}'::jsonb),
  ('Crown - PFM high noble','procedure','restorative','D2750',1200::numeric,ARRAY['clinical','financial','production'],'{"default_consent_required":true,"auto_invoice_on":"accepted"}'::jsonb),
  ('Crown - full porcelain/ceramic','procedure','restorative','D2740',1350::numeric,ARRAY['clinical','financial','production'],'{"default_consent_required":true,"auto_invoice_on":"accepted"}'::jsonb),
  ('Crown - full cast high noble','procedure','restorative','D2790',1100::numeric,ARRAY['clinical','financial','production'],'{"default_consent_required":true,"auto_invoice_on":"accepted"}'::jsonb),
  ('Inlay - porcelain/ceramic, two surfaces','procedure','restorative','D2630',850::numeric,ARRAY['clinical','financial','production'],'{"auto_invoice_on":"accepted"}'::jsonb),
  ('Pulpal therapy - anterior, primary','procedure','endodontic','D3220',180::numeric,ARRAY['clinical','financial'],'{"icd10":["K04.0"],"default_consent_required":true,"auto_invoice_on":"completed"}'::jsonb),
  ('Endodontic therapy - anterior','procedure','endodontic','D3310',850::numeric,ARRAY['clinical','financial'],'{"icd10":["K04.0"],"default_consent_required":true,"auto_invoice_on":"completed"}'::jsonb),
  ('Endodontic therapy - bicuspid','procedure','endodontic','D3320',950::numeric,ARRAY['clinical','financial'],'{"icd10":["K04.0"],"default_consent_required":true,"auto_invoice_on":"completed"}'::jsonb),
  ('Endodontic therapy - molar','procedure','endodontic','D3330',1250::numeric,ARRAY['clinical','financial'],'{"icd10":["K04.0"],"default_consent_required":true,"auto_invoice_on":"completed"}'::jsonb),
  ('Apicoectomy - anterior','procedure','endodontic','D3410',900::numeric,ARRAY['clinical','financial'],'{"default_consent_required":true,"auto_invoice_on":"completed"}'::jsonb),
  ('Periodontal scaling and root planing - per quadrant','procedure','periodontic','D4341',265::numeric,ARRAY['clinical','financial'],'{"icd10":["K05.3"],"auto_invoice_on":"completed"}'::jsonb),
  ('Periodontal maintenance','procedure','periodontic','D4910',135::numeric,ARRAY['clinical','financial'],'{"icd10":["K05.3"],"auto_invoice_on":"completed"}'::jsonb),
  ('Gingivectomy - per tooth','procedure','periodontic','D4211',325::numeric,ARRAY['clinical','financial'],'{"default_consent_required":true,"auto_invoice_on":"completed"}'::jsonb),
  ('Complete denture - maxillary','procedure','prosthodontic','D5110',1850::numeric,ARRAY['clinical','financial','production'],'{"default_consent_required":true,"auto_invoice_on":"accepted"}'::jsonb),
  ('Complete denture - mandibular','procedure','prosthodontic','D5120',1850::numeric,ARRAY['clinical','financial','production'],'{"default_consent_required":true,"auto_invoice_on":"accepted"}'::jsonb),
  ('Partial denture - resin base','procedure','prosthodontic','D5211',1450::numeric,ARRAY['clinical','financial','production'],'{"auto_invoice_on":"accepted"}'::jsonb),
  ('Implant supported crown - PFM','procedure','prosthodontic','D6065',2200::numeric,ARRAY['clinical','financial','production'],'{"default_consent_required":true,"auto_invoice_on":"accepted"}'::jsonb),
  ('Extraction, erupted tooth','procedure','surgery','D7140',225::numeric,ARRAY['clinical','financial'],'{"icd10":["K08.4"],"default_consent_required":true,"auto_invoice_on":"completed"}'::jsonb),
  ('Surgical extraction - erupted','procedure','surgery','D7210',325::numeric,ARRAY['clinical','financial'],'{"default_consent_required":true,"auto_invoice_on":"completed"}'::jsonb),
  ('Removal of impacted tooth - completely bony','procedure','surgery','D7240',525::numeric,ARRAY['clinical','financial'],'{"default_consent_required":true,"auto_invoice_on":"completed"}'::jsonb),
  ('Surgical placement of implant body','procedure','surgery','D6010',1850::numeric,ARRAY['clinical','financial','production'],'{"default_consent_required":true,"auto_invoice_on":"accepted"}'::jsonb),
  ('Sinus augmentation','procedure','surgery','D7951',1200::numeric,ARRAY['clinical','financial'],'{"default_consent_required":true,"auto_invoice_on":"completed"}'::jsonb),
  ('Comprehensive ortho - adult','procedure','orthodontic','D8090',5500::numeric,ARRAY['clinical','financial','design','production'],'{"default_consent_required":true,"auto_invoice_on":"accepted"}'::jsonb),
  ('Comprehensive ortho - adolescent','procedure','orthodontic','D8080',4800::numeric,ARRAY['clinical','financial','design','production'],'{"default_consent_required":true,"auto_invoice_on":"accepted"}'::jsonb),
  ('Limited orthodontic treatment - adult','procedure','orthodontic','D8030',2500::numeric,ARRAY['clinical','financial','design','production'],'{"auto_invoice_on":"accepted"}'::jsonb),
  ('Pre-orthodontic visit','procedure','orthodontic','D8660',150::numeric,ARRAY['clinical','financial'],'{"auto_invoice_on":"completed"}'::jsonb),
  ('Periodic orthodontic visit','procedure','orthodontic','D8670',125::numeric,ARRAY['clinical','financial'],'{"auto_invoice_on":"completed"}'::jsonb),
  ('Removable retainer','procedure','orthodontic','D8680',350::numeric,ARRAY['clinical','financial','production'],'{"auto_invoice_on":"completed"}'::jsonb),
  ('Palliative treatment of dental pain','procedure','adjunctive','D9110',95::numeric,ARRAY['clinical','financial'],'{"auto_invoice_on":"completed"}'::jsonb),
  ('Local anesthesia','procedure','adjunctive','D9215',45::numeric,ARRAY['clinical','financial'],'{"auto_invoice_on":"completed"}'::jsonb),
  ('Nitrous oxide','procedure','adjunctive','D9230',75::numeric,ARRAY['clinical','financial'],'{"auto_invoice_on":"completed"}'::jsonb),
  ('Bleaching - in office','procedure','adjunctive','D9972',450::numeric,ARRAY['clinical','financial'],'{"auto_invoice_on":"completed"}'::jsonb)
) AS v(name, type, category, code, unit_price, applicable_modules, mappings)
WHERE NOT EXISTS (SELECT 1 FROM public.presets p WHERE p.code = v.code AND p.type = v.type);

INSERT INTO public.presets (name, type, category, code, applicable_modules, mappings)
SELECT * FROM (VALUES
  ('Dental caries, unspecified','icd10','caries','K02.9',ARRAY['clinical'],'{}'::jsonb),
  ('Dental caries limited to enamel','icd10','caries','K02.5',ARRAY['clinical'],'{}'::jsonb),
  ('Dental caries on pit and fissure surface','icd10','caries','K02.51',ARRAY['clinical'],'{}'::jsonb),
  ('Dental caries on smooth surface','icd10','caries','K02.61',ARRAY['clinical'],'{}'::jsonb),
  ('Dental caries penetrating into pulp','icd10','caries','K02.7',ARRAY['clinical'],'{}'::jsonb),
  ('Pulpitis','icd10','pulp','K04.0',ARRAY['clinical'],'{}'::jsonb),
  ('Necrosis of pulp','icd10','pulp','K04.1',ARRAY['clinical'],'{}'::jsonb),
  ('Pulp degeneration','icd10','pulp','K04.2',ARRAY['clinical'],'{}'::jsonb),
  ('Periapical abscess with sinus','icd10','pulp','K04.6',ARRAY['clinical'],'{}'::jsonb),
  ('Periapical abscess without sinus','icd10','pulp','K04.7',ARRAY['clinical'],'{}'::jsonb),
  ('Acute gingivitis, plaque induced','icd10','periodontal','K05.00',ARRAY['clinical'],'{}'::jsonb),
  ('Chronic gingivitis, plaque induced','icd10','periodontal','K05.10',ARRAY['clinical'],'{}'::jsonb),
  ('Aggressive periodontitis','icd10','periodontal','K05.2',ARRAY['clinical'],'{}'::jsonb),
  ('Chronic periodontitis','icd10','periodontal','K05.3',ARRAY['clinical'],'{}'::jsonb),
  ('Periodontosis','icd10','periodontal','K05.4',ARRAY['clinical'],'{}'::jsonb),
  ('Gingival recession','icd10','periodontal','K06.0',ARRAY['clinical'],'{}'::jsonb),
  ('Gingival enlargement','icd10','periodontal','K06.1',ARRAY['clinical'],'{}'::jsonb),
  ('Major anomalies of jaw size','icd10','ortho','K07.0',ARRAY['clinical'],'{}'::jsonb),
  ('Anomalies of jaw-cranial base relationship','icd10','ortho','K07.1',ARRAY['clinical'],'{}'::jsonb),
  ('Malocclusion, Angle Class I','icd10','ortho','K07.20',ARRAY['clinical'],'{}'::jsonb),
  ('Malocclusion, Angle Class II','icd10','ortho','K07.21',ARRAY['clinical'],'{}'::jsonb),
  ('Malocclusion, Angle Class III','icd10','ortho','K07.22',ARRAY['clinical'],'{}'::jsonb),
  ('Anterior open occlusal relationship','icd10','ortho','K07.24',ARRAY['clinical'],'{}'::jsonb),
  ('Crowding of teeth','icd10','ortho','K07.30',ARRAY['clinical'],'{}'::jsonb),
  ('Loss of teeth, accident/extraction/perio','icd10','edentulism','K08.1',ARRAY['clinical'],'{}'::jsonb),
  ('Atrophy of edentulous alveolar ridge','icd10','edentulism','K08.20',ARRAY['clinical'],'{}'::jsonb),
  ('Retained dental root','icd10','edentulism','K08.3',ARRAY['clinical'],'{}'::jsonb),
  ('Partial loss of teeth','icd10','edentulism','K08.4',ARRAY['clinical'],'{}'::jsonb),
  ('Unsatisfactory restoration','icd10','restoration','K08.50',ARRAY['clinical'],'{}'::jsonb),
  ('Failure of restoration of tooth','icd10','restoration','K08.530',ARRAY['clinical'],'{}'::jsonb),
  ('Loss of teeth due to caries','icd10','edentulism','K08.13',ARRAY['clinical'],'{}'::jsonb),
  ('Cyst of jaw','icd10','jaw','K09.9',ARRAY['clinical'],'{}'::jsonb),
  ('Cellulitis and abscess of mouth','icd10','soft_tissue','K12.2',ARRAY['clinical'],'{}'::jsonb),
  ('Recurrent oral aphthae','icd10','soft_tissue','K12.0',ARRAY['clinical'],'{}'::jsonb),
  ('Bruxism','icd10','tmj','F45.8',ARRAY['clinical'],'{}'::jsonb),
  ('TMJ disorder','icd10','tmj','M26.60',ARRAY['clinical'],'{}'::jsonb),
  ('Anomalies of tooth position','icd10','position','M26.30',ARRAY['clinical'],'{}'::jsonb),
  ('Embedded teeth','icd10','position','K01.0',ARRAY['clinical'],'{}'::jsonb),
  ('Impacted teeth','icd10','position','K01.1',ARRAY['clinical'],'{}'::jsonb)
) AS v(name, type, category, code, applicable_modules, mappings)
WHERE NOT EXISTS (SELECT 1 FROM public.presets p WHERE p.code = v.code AND p.type = v.type);

UPDATE public.presets
SET applicable_modules = CASE
  WHEN type = 'fee'         THEN ARRAY['financial']
  WHEN type = 'case'        THEN ARRAY['clinical']
  WHEN type = 'orthodontic' THEN ARRAY['clinical','design','production']
  WHEN type = 'dental'      THEN ARRAY['clinical']
  ELSE applicable_modules
END
WHERE applicable_modules = '{}';
