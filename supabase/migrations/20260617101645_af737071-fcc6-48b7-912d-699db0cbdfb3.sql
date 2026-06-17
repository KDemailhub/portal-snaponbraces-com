
-- =========================================================================
-- TERMINOLOGY ENGINE — Phase 1 schema (additive, idempotent)
-- =========================================================================

ALTER TABLE public.presets
  ADD COLUMN IF NOT EXISTS section             text,
  ADD COLUMN IF NOT EXISTS subsection          text,
  ADD COLUMN IF NOT EXISTS aliases             text[]  DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS remarks_template    text,
  ADD COLUMN IF NOT EXISTS long_note_template  text,
  ADD COLUMN IF NOT EXISTS followup_preset_ids uuid[]  DEFAULT '{}'::uuid[],
  ADD COLUMN IF NOT EXISTS specialty           text,
  ADD COLUMN IF NOT EXISTS sort_order          int     DEFAULT 0,
  ADD COLUMN IF NOT EXISTS version             int     DEFAULT 1,
  ADD COLUMN IF NOT EXISTS scope               text,
  ADD COLUMN IF NOT EXISTS search_tsv          tsvector;

CREATE OR REPLACE FUNCTION public.presets_search_tsv_refresh()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.search_tsv :=
      setweight(to_tsvector('simple', coalesce(NEW.name,'')), 'A') ||
      setweight(to_tsvector('simple', coalesce(NEW.code,'')), 'A') ||
      setweight(to_tsvector('simple', coalesce(array_to_string(NEW.aliases,' '),'')), 'B') ||
      setweight(to_tsvector('simple', coalesce(NEW.description,'')), 'C');
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS presets_search_tsv_trg ON public.presets;
CREATE TRIGGER presets_search_tsv_trg
  BEFORE INSERT OR UPDATE OF name, code, aliases, description
  ON public.presets
  FOR EACH ROW EXECUTE FUNCTION public.presets_search_tsv_refresh();

UPDATE public.presets
   SET search_tsv =
       setweight(to_tsvector('simple', coalesce(name,'')), 'A') ||
       setweight(to_tsvector('simple', coalesce(code,'')), 'A') ||
       setweight(to_tsvector('simple', coalesce(array_to_string(aliases,' '),'')), 'B') ||
       setweight(to_tsvector('simple', coalesce(description,'')), 'C')
 WHERE search_tsv IS NULL;

CREATE INDEX IF NOT EXISTS presets_search_tsv_idx     ON public.presets USING gin (search_tsv);
CREATE INDEX IF NOT EXISTS presets_aliases_gin_idx    ON public.presets USING gin (aliases);
CREATE INDEX IF NOT EXISTS presets_scope_section_idx  ON public.presets (scope, section, sort_order)
  WHERE active = true;

CREATE TABLE IF NOT EXISTS public.preset_sections (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope       text NOT NULL,
  key         text NOT NULL,
  label       text NOT NULL,
  parent_id   uuid REFERENCES public.preset_sections(id) ON DELETE SET NULL,
  sort_order  int NOT NULL DEFAULT 0,
  description text,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (scope, key)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.preset_sections TO authenticated;
GRANT ALL ON public.preset_sections TO service_role;
ALTER TABLE public.preset_sections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "preset_sections read" ON public.preset_sections;
CREATE POLICY "preset_sections read" ON public.preset_sections
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "preset_sections manage" ON public.preset_sections;
CREATE POLICY "preset_sections manage" ON public.preset_sections
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(),'admin')
      OR public.has_role(auth.uid(),'clinic')
      OR public.has_role(auth.uid(),'doctor'))
  WITH CHECK (public.has_role(auth.uid(),'admin')
      OR public.has_role(auth.uid(),'clinic')
      OR public.has_role(auth.uid(),'doctor'));

DROP TRIGGER IF EXISTS preset_sections_updated_at ON public.preset_sections;
CREATE TRIGGER preset_sections_updated_at BEFORE UPDATE ON public.preset_sections
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE INDEX IF NOT EXISTS preset_sections_scope_idx ON public.preset_sections(scope, sort_order) WHERE active = true;

CREATE TABLE IF NOT EXISTS public.entity_preset_tags (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type  text NOT NULL,
  entity_id    uuid NOT NULL,
  patient_id   uuid,
  preset_id    uuid REFERENCES public.presets(id) ON DELETE SET NULL,
  preset_code  text,
  preset_label text,
  section      text,
  scope        text,
  version      int,
  created_by   uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (entity_type, entity_id, preset_id, section)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.entity_preset_tags TO authenticated;
GRANT ALL ON public.entity_preset_tags TO service_role;
ALTER TABLE public.entity_preset_tags ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "entity_preset_tags read" ON public.entity_preset_tags;
CREATE POLICY "entity_preset_tags read" ON public.entity_preset_tags
  FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(),'admin')
    OR (patient_id IS NOT NULL AND public.can_access_patient(auth.uid(), patient_id))
  );

DROP POLICY IF EXISTS "entity_preset_tags write" ON public.entity_preset_tags;
CREATE POLICY "entity_preset_tags write" ON public.entity_preset_tags
  FOR ALL TO authenticated
  USING (
    public.has_role(auth.uid(),'admin')
    OR (patient_id IS NOT NULL AND public.can_access_patient(auth.uid(), patient_id))
  )
  WITH CHECK (
    public.has_role(auth.uid(),'admin')
    OR (patient_id IS NOT NULL AND public.can_access_patient(auth.uid(), patient_id))
  );

CREATE INDEX IF NOT EXISTS entity_preset_tags_entity_idx  ON public.entity_preset_tags(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS entity_preset_tags_preset_idx  ON public.entity_preset_tags(preset_id);
CREATE INDEX IF NOT EXISTS entity_preset_tags_patient_idx ON public.entity_preset_tags(patient_id);

CREATE TABLE IF NOT EXISTS public.preset_versions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  preset_id   uuid NOT NULL REFERENCES public.presets(id) ON DELETE CASCADE,
  version     int  NOT NULL,
  snapshot    jsonb NOT NULL,
  changed_by  uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  changed_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (preset_id, version)
);

GRANT SELECT, INSERT ON public.preset_versions TO authenticated;
GRANT ALL ON public.preset_versions TO service_role;
ALTER TABLE public.preset_versions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "preset_versions read" ON public.preset_versions;
CREATE POLICY "preset_versions read" ON public.preset_versions
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "preset_versions insert" ON public.preset_versions;
CREATE POLICY "preset_versions insert" ON public.preset_versions
  FOR INSERT TO authenticated WITH CHECK (
    public.has_role(auth.uid(),'admin')
    OR public.has_role(auth.uid(),'clinic')
    OR public.has_role(auth.uid(),'doctor')
  );

CREATE OR REPLACE FUNCTION public.record_preset_version()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.name        IS DISTINCT FROM OLD.name
    OR NEW.code        IS DISTINCT FROM OLD.code
    OR NEW.description IS DISTINCT FROM OLD.description
    OR NEW.aliases     IS DISTINCT FROM OLD.aliases
    OR NEW.section     IS DISTINCT FROM OLD.section
    OR NEW.scope       IS DISTINCT FROM OLD.scope
    OR NEW.remarks_template IS DISTINCT FROM OLD.remarks_template THEN
      NEW.version := COALESCE(OLD.version, 1) + 1;
      INSERT INTO public.preset_versions(preset_id, version, snapshot, changed_by)
      VALUES (NEW.id, NEW.version, to_jsonb(NEW), auth.uid());
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS presets_version_trg ON public.presets;
CREATE TRIGGER presets_version_trg
  BEFORE UPDATE ON public.presets
  FOR EACH ROW EXECUTE FUNCTION public.record_preset_version();

ALTER TABLE public.clinical_findings  ADD COLUMN IF NOT EXISTS preset_tags jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.clinical_notes     ADD COLUMN IF NOT EXISTS preset_tags jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.plan_sections      ADD COLUMN IF NOT EXISTS preset_tags jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.phases             ADD COLUMN IF NOT EXISTS preset_tags jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.patient_notes      ADD COLUMN IF NOT EXISTS preset_tags jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.case_request_items ADD COLUMN IF NOT EXISTS preset_tags jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS clinical_findings_preset_tags_gin  ON public.clinical_findings  USING gin (preset_tags);
CREATE INDEX IF NOT EXISTS clinical_notes_preset_tags_gin     ON public.clinical_notes     USING gin (preset_tags);
CREATE INDEX IF NOT EXISTS plan_sections_preset_tags_gin      ON public.plan_sections      USING gin (preset_tags);
CREATE INDEX IF NOT EXISTS phases_preset_tags_gin             ON public.phases             USING gin (preset_tags);
CREATE INDEX IF NOT EXISTS patient_notes_preset_tags_gin      ON public.patient_notes      USING gin (preset_tags);
CREATE INDEX IF NOT EXISTS case_request_items_preset_tags_gin ON public.case_request_items USING gin (preset_tags);

CREATE OR REPLACE FUNCTION public.sync_entity_preset_tags()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_patient uuid;
  tag jsonb;
  v_old jsonb := COALESCE(OLD.preset_tags, '[]'::jsonb);
  v_new jsonb := COALESCE(NEW.preset_tags, '[]'::jsonb);
BEGIN
  IF TG_OP = 'UPDATE' AND v_old = v_new THEN RETURN NEW; END IF;

  IF TG_TABLE_NAME = 'case_request_items' THEN
    SELECT cr.patient_id INTO v_patient
    FROM public.case_requests cr WHERE cr.id = NEW.case_request_id;
  ELSE
    BEGIN
      EXECUTE format('SELECT ($1).patient_id::uuid') INTO v_patient USING NEW;
    EXCEPTION WHEN undefined_column THEN
      v_patient := NULL;
    END;
  END IF;

  DELETE FROM public.entity_preset_tags
   WHERE entity_type = TG_TABLE_NAME AND entity_id = NEW.id;

  FOR tag IN SELECT jsonb_array_elements(v_new) LOOP
    INSERT INTO public.entity_preset_tags
      (entity_type, entity_id, patient_id, preset_id, preset_code, preset_label, section, scope, version, created_by)
    VALUES (
      TG_TABLE_NAME, NEW.id, v_patient,
      NULLIF(tag->>'preset_id','')::uuid,
      tag->>'code',
      tag->>'label',
      tag->>'section',
      tag->>'scope',
      NULLIF(tag->>'version','')::int,
      auth.uid()
    )
    ON CONFLICT (entity_type, entity_id, preset_id, section) DO UPDATE
      SET preset_code  = EXCLUDED.preset_code,
          preset_label = EXCLUDED.preset_label,
          scope        = EXCLUDED.scope,
          version      = EXCLUDED.version;
  END LOOP;

  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.cleanup_entity_preset_tags()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  DELETE FROM public.entity_preset_tags
   WHERE entity_type = TG_TABLE_NAME AND entity_id = OLD.id;
  RETURN OLD;
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['clinical_findings','clinical_notes','plan_sections','phases','patient_notes','case_request_items']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I_preset_tags_sync ON public.%I', t, t);
    EXECUTE format('CREATE TRIGGER %I_preset_tags_sync AFTER INSERT OR UPDATE OF preset_tags ON public.%I FOR EACH ROW EXECUTE FUNCTION public.sync_entity_preset_tags()', t, t);
    EXECUTE format('DROP TRIGGER IF EXISTS %I_preset_tags_cleanup ON public.%I', t, t);
    EXECUTE format('CREATE TRIGGER %I_preset_tags_cleanup AFTER DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.cleanup_entity_preset_tags()', t, t);
  END LOOP;
END $$;

DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.preset_sections;    EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.entity_preset_tags; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.preset_versions;    EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER TABLE public.preset_sections    REPLICA IDENTITY FULL;
ALTER TABLE public.entity_preset_tags REPLICA IDENTITY FULL;

INSERT INTO public.app_feature_flags(name, enabled, description)
VALUES ('terminology_engine', false, 'Clinical Terminology / Preset Catalogue Engine — autosuggest, chip tagging, section-aware presets across diagnosis, plan, notes, and lab modules.')
ON CONFLICT (name) DO NOTHING;

-- permissions (module/action shape) -----------------------------------
INSERT INTO public.permissions(module, action, description) VALUES
  ('terminology','view',   'See terminology suggestions and chips on records'),
  ('terminology','tag',    'Accept suggestions and attach chips on records'),
  ('terminology','manage', 'Create, edit, archive presets and sections')
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions(role, permission_id, scope)
SELECT r.role, p.id, 'global'
FROM (VALUES ('admin'),('clinic'),('doctor')) AS r(role)
CROSS JOIN public.permissions p
WHERE p.module = 'terminology' AND p.action IN ('view','tag','manage')
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions(role, permission_id, scope)
SELECT r.role, p.id, 'global'
FROM (VALUES ('coordinator'),('customer_agent'),('lab'),('designer'),('production')) AS r(role)
CROSS JOIN public.permissions p
WHERE p.module = 'terminology' AND p.action = 'view'
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions(role, permission_id, scope)
SELECT r.role, p.id, 'global'
FROM (VALUES ('coordinator'),('customer_agent')) AS r(role)
CROSS JOIN public.permissions p
WHERE p.module = 'terminology' AND p.action = 'tag'
ON CONFLICT DO NOTHING;

INSERT INTO public.preset_sections (scope, key, label, sort_order) VALUES
  ('diagnosis','extraoral',  'Extraoral',     10),
  ('diagnosis','facial',     'Facial',        20),
  ('diagnosis','skeletal',   'Skeletal',      30),
  ('diagnosis','intraoral',  'Intraoral',     40),
  ('diagnosis','dental',     'Dental',        50),
  ('diagnosis','periodontal','Periodontal',   60),
  ('diagnosis','functional', 'Functional',    70),
  ('diagnosis','habits',     'Habits',        80),
  ('diagnosis','airway_tmj', 'Airway / TMJ',  90),
  ('plan','problem_list',  'Problem list',  10),
  ('plan','objectives',    'Objectives',    20),
  ('plan','approach',      'Approach',      30),
  ('plan','modality',      'Modality',      40),
  ('plan','phase',         'Phase',         50),
  ('plan','steps',         'Steps',         60),
  ('plan','checkpoints',   'Checkpoints',   70),
  ('plan','alternatives',  'Alternatives',  80),
  ('plan','contingencies', 'Contingencies', 90)
ON CONFLICT (scope, key) DO NOTHING;

WITH seed(scope, section, name, aliases, remarks_template, specialty, sort_order) AS (VALUES
  ('diagnosis','extraoral','Symmetric face',           ARRAY['facial symmetry'],         'Face appears symmetric on frontal view.',                   'ortho', 10),
  ('diagnosis','extraoral','Mild facial asymmetry',    ARRAY['asymmetric face'],         'Mild left/right facial asymmetry noted.',                   'ortho', 20),
  ('diagnosis','extraoral','Convex profile',           ARRAY['convex'],                  'Convex facial profile.',                                    'ortho', 30),
  ('diagnosis','extraoral','Concave profile',          ARRAY['concave'],                 'Concave facial profile.',                                   'ortho', 40),
  ('diagnosis','extraoral','Straight profile',         ARRAY['orthognathic profile'],    'Straight facial profile.',                                  'ortho', 50),
  ('diagnosis','extraoral','Competent lips',           ARRAY['lip competent'],           'Lips competent at rest.',                                   'ortho', 60),
  ('diagnosis','extraoral','Incompetent lips',         ARRAY['lip incompetence'],        'Lip incompetence at rest.',                                 'ortho', 70),
  ('diagnosis','extraoral','Mentalis strain',          ARRAY['chin strain'],             'Mentalis strain on lip closure.',                           'ortho', 80),
  ('diagnosis','facial','Mesoprosopic',           ARRAY[]::text[],                  'Mesoprosopic facial form.',                                 'ortho', 10),
  ('diagnosis','facial','Dolichofacial',          ARRAY['long face'],               'Dolichofacial pattern (long face).',                        'ortho', 20),
  ('diagnosis','facial','Brachyfacial',           ARRAY['short face'],               'Brachyfacial pattern (short face).',                        'ortho', 30),
  ('diagnosis','facial','Gummy smile',            ARRAY['excessive gingival display'],'Excessive gingival display on smile.',                    'ortho', 40),
  ('diagnosis','facial','Low smile line',         ARRAY[]::text[],                  'Low smile line.',                                           'ortho', 50),
  ('diagnosis','facial','Average smile line',     ARRAY[]::text[],                  'Average smile line.',                                       'ortho', 60),
  ('diagnosis','skeletal','Skeletal Class I',     ARRAY['class 1 skeletal'],        'Skeletal Class I jaw relationship.',                        'ortho', 10),
  ('diagnosis','skeletal','Skeletal Class II',    ARRAY['class 2 skeletal'],        'Skeletal Class II jaw relationship.',                       'ortho', 20),
  ('diagnosis','skeletal','Skeletal Class III',   ARRAY['class 3 skeletal'],        'Skeletal Class III jaw relationship.',                      'ortho', 30),
  ('diagnosis','skeletal','Hypodivergent',        ARRAY['horizontal grower'],       'Hypodivergent growth pattern.',                             'ortho', 40),
  ('diagnosis','skeletal','Normodivergent',       ARRAY[]::text[],                  'Normodivergent growth pattern.',                            'ortho', 50),
  ('diagnosis','skeletal','Hyperdivergent',       ARRAY['vertical grower'],         'Hyperdivergent growth pattern.',                            'ortho', 60),
  ('diagnosis','skeletal','Maxillary retrusion',  ARRAY[]::text[],                  'Maxillary retrusion.',                                      'ortho', 70),
  ('diagnosis','skeletal','Maxillary protrusion', ARRAY[]::text[],                  'Maxillary protrusion.',                                     'ortho', 80),
  ('diagnosis','skeletal','Mandibular retrusion', ARRAY['retrognathia'],            'Mandibular retrusion / retrognathia.',                      'ortho', 90),
  ('diagnosis','skeletal','Mandibular protrusion',ARRAY['prognathism'],             'Mandibular protrusion / prognathism.',                      'ortho',100),
  ('diagnosis','intraoral','Good OH',             ARRAY['good oral hygiene'],       'Good oral hygiene.',                                        'general', 10),
  ('diagnosis','intraoral','Fair OH',             ARRAY[]::text[],                  'Fair oral hygiene.',                                        'general', 20),
  ('diagnosis','intraoral','Poor OH',             ARRAY['poor oral hygiene'],       'Poor oral hygiene — reinforce OHI.',                        'general', 30),
  ('diagnosis','intraoral','Generalized plaque',  ARRAY[]::text[],                  'Generalized plaque deposits.',                              'perio',   40),
  ('diagnosis','intraoral','Localized calculus',  ARRAY[]::text[],                  'Localized calculus.',                                       'perio',   50),
  ('diagnosis','dental','Angle Class I molar',     ARRAY['class 1 molar'],          'Angle Class I molar relationship bilaterally.',             'ortho', 10),
  ('diagnosis','dental','Angle Class II molar',    ARRAY['class 2 molar'],          'Angle Class II molar relationship.',                        'ortho', 20),
  ('diagnosis','dental','Angle Class III molar',   ARRAY['class 3 molar'],          'Angle Class III molar relationship.',                       'ortho', 30),
  ('diagnosis','dental','Class I canine',          ARRAY[]::text[],                 'Class I canine relationship.',                              'ortho', 40),
  ('diagnosis','dental','Class II canine',         ARRAY[]::text[],                 'Class II canine relationship.',                             'ortho', 50),
  ('diagnosis','dental','Class III canine',        ARRAY[]::text[],                 'Class III canine relationship.',                            'ortho', 60),
  ('diagnosis','dental','Increased overjet',       ARRAY[]::text[],                 'Increased overjet.',                                        'ortho', 70),
  ('diagnosis','dental','Reduced overjet',         ARRAY['reverse overjet'],        'Reduced / reverse overjet.',                                'ortho', 80),
  ('diagnosis','dental','Deep bite',               ARRAY['deepbite'],               'Deep bite.',                                                'ortho', 90),
  ('diagnosis','dental','Open bite',               ARRAY['anterior open bite'],     'Anterior open bite.',                                       'ortho',100),
  ('diagnosis','dental','Posterior crossbite',     ARRAY[]::text[],                 'Posterior crossbite.',                                      'ortho',110),
  ('diagnosis','dental','Anterior crossbite',      ARRAY[]::text[],                 'Anterior crossbite.',                                       'ortho',120),
  ('diagnosis','dental','Crowding — mild',         ARRAY[]::text[],                 'Mild dental crowding.',                                     'ortho',130),
  ('diagnosis','dental','Crowding — moderate',     ARRAY[]::text[],                 'Moderate dental crowding.',                                 'ortho',140),
  ('diagnosis','dental','Crowding — severe',       ARRAY[]::text[],                 'Severe dental crowding.',                                   'ortho',150),
  ('diagnosis','dental','Spacing',                 ARRAY['diastema'],               'Generalized spacing / diastema.',                           'ortho',160),
  ('diagnosis','dental','Midline shift — upper',   ARRAY[]::text[],                 'Upper dental midline shift.',                               'ortho',170),
  ('diagnosis','dental','Midline shift — lower',   ARRAY[]::text[],                 'Lower dental midline shift.',                               'ortho',180),
  ('diagnosis','dental','Rotated tooth',           ARRAY[]::text[],                 'Rotated tooth noted.',                                      'ortho',190),
  ('diagnosis','dental','Impacted canine',         ARRAY[]::text[],                 'Impacted canine.',                                          'ortho',200),
  ('diagnosis','dental','Caries present',          ARRAY['decay'],                  'Active caries — restorative referral.',                     'general',210),
  ('diagnosis','periodontal','Healthy gingiva',    ARRAY[]::text[],                 'Healthy gingival tissue.',                                  'perio', 10),
  ('diagnosis','periodontal','Gingivitis',         ARRAY[]::text[],                 'Generalized gingivitis.',                                   'perio', 20),
  ('diagnosis','periodontal','Localized recession',ARRAY[]::text[],                 'Localized gingival recession.',                             'perio', 30),
  ('diagnosis','periodontal','Mobility grade I',   ARRAY[]::text[],                 'Grade I tooth mobility.',                                   'perio', 40),
  ('diagnosis','periodontal','Periodontitis',      ARRAY[]::text[],                 'Periodontitis — perio consult required.',                   'perio', 50),
  ('diagnosis','functional','Functional shift',    ARRAY[]::text[],                 'Functional shift on closure.',                              'ortho', 10),
  ('diagnosis','functional','CR-CO discrepancy',   ARRAY[]::text[],                 'CR-CO discrepancy noted.',                                  'ortho', 20),
  ('diagnosis','functional','Balanced occlusion',  ARRAY[]::text[],                 'Balanced occlusion.',                                       'ortho', 30),
  ('diagnosis','functional','Bruxism signs',       ARRAY['attrition'],              'Attrition consistent with bruxism.',                        'general',40),
  ('diagnosis','habits','Thumb sucking',           ARRAY[]::text[],                 'History of thumb-sucking habit.',                           'pedo',  10),
  ('diagnosis','habits','Tongue thrust',           ARRAY[]::text[],                 'Tongue thrust swallow pattern.',                            'ortho', 20),
  ('diagnosis','habits','Mouth breathing',         ARRAY[]::text[],                 'Habitual mouth breathing.',                                 'ortho', 30),
  ('diagnosis','habits','Lip biting',              ARRAY[]::text[],                 'Lip biting habit.',                                         'ortho', 40),
  ('diagnosis','habits','Nail biting',             ARRAY[]::text[],                 'Nail-biting habit.',                                        'ortho', 50),
  ('diagnosis','airway_tmj','TMJ clicking',        ARRAY['joint clicking'],         'TMJ clicking on opening/closing.',                          'general',10),
  ('diagnosis','airway_tmj','TMJ tenderness',      ARRAY[]::text[],                 'TMJ tenderness on palpation.',                              'general',20),
  ('diagnosis','airway_tmj','Limited opening',     ARRAY['trismus'],                'Limited mouth opening.',                                    'general',30),
  ('diagnosis','airway_tmj','Deviated opening',    ARRAY[]::text[],                 'Mandibular deviation on opening.',                          'general',40),
  ('diagnosis','airway_tmj','Snoring history',     ARRAY[]::text[],                 'Reported snoring — screen for OSA.',                        'general',50),
  ('diagnosis','airway_tmj','Adenoid facies',      ARRAY[]::text[],                 'Adenoid facies suggestive of airway compromise.',           'ortho',  60),
  ('plan','problem_list','Crowding',               ARRAY[]::text[],                 'Crowding to be resolved.',                                  'ortho', 10),
  ('plan','problem_list','Spacing',                ARRAY[]::text[],                 'Spacing to be closed.',                                     'ortho', 20),
  ('plan','problem_list','Deep bite',              ARRAY[]::text[],                 'Deep bite to be corrected.',                                'ortho', 30),
  ('plan','problem_list','Open bite',              ARRAY[]::text[],                 'Open bite to be corrected.',                                'ortho', 40),
  ('plan','problem_list','Crossbite',              ARRAY[]::text[],                 'Crossbite correction needed.',                              'ortho', 50),
  ('plan','problem_list','Class II correction',    ARRAY[]::text[],                 'Class II malocclusion to be corrected.',                    'ortho', 60),
  ('plan','problem_list','Class III correction',   ARRAY[]::text[],                 'Class III malocclusion to be corrected.',                   'ortho', 70),
  ('plan','problem_list','Midline correction',     ARRAY[]::text[],                 'Midline discrepancy to be corrected.',                      'ortho', 80),
  ('plan','objectives','Align arches',             ARRAY[]::text[],                 'Align and level upper and lower arches.',                   'ortho', 10),
  ('plan','objectives','Achieve Class I',          ARRAY[]::text[],                 'Achieve Class I molar and canine relationships.',           'ortho', 20),
  ('plan','objectives','Coincide midlines',        ARRAY[]::text[],                 'Coincide dental midlines with facial midline.',             'ortho', 30),
  ('plan','objectives','Ideal overjet & overbite', ARRAY[]::text[],                 'Establish ideal overjet and overbite.',                     'ortho', 40),
  ('plan','objectives','Improve smile esthetics',  ARRAY[]::text[],                 'Improve smile esthetics.',                                  'ortho', 50),
  ('plan','objectives','Stable occlusion',         ARRAY[]::text[],                 'Establish stable, functional occlusion.',                   'ortho', 60),
  ('plan','approach','Non-extraction',             ARRAY[]::text[],                 'Non-extraction approach.',                                  'ortho', 10),
  ('plan','approach','Extraction — 4 premolars',   ARRAY['4 bicuspid extraction'],  'Extraction of 4 premolars planned.',                        'ortho', 20),
  ('plan','approach','Extraction — upper only',    ARRAY[]::text[],                 'Upper-arch extraction only.',                               'ortho', 30),
  ('plan','approach','IPR',                        ARRAY['interproximal reduction'],'IPR planned to gain space.',                                'ortho', 40),
  ('plan','approach','Distalization',              ARRAY[]::text[],                 'Molar distalization planned.',                              'ortho', 50),
  ('plan','approach','Arch expansion',             ARRAY[]::text[],                 'Transverse arch expansion planned.',                        'ortho', 60),
  ('plan','approach','Surgical-orthodontic',       ARRAY['orthognathic surgery'],   'Combined surgical-orthodontic approach.',                   'ortho', 70),
  ('plan','modality','Clear aligners',             ARRAY['invisalign','aligners'],  'Treatment with clear aligners.',                            'ortho', 10),
  ('plan','modality','Metal braces',               ARRAY['fixed appliance'],        'Treatment with fixed metal appliance.',                     'ortho', 20),
  ('plan','modality','Ceramic braces',             ARRAY[]::text[],                 'Treatment with ceramic brackets.',                          'ortho', 30),
  ('plan','modality','Lingual braces',             ARRAY[]::text[],                 'Treatment with lingual appliance.',                         'ortho', 40),
  ('plan','modality','Functional appliance',       ARRAY['twin block','myobrace'],  'Functional appliance therapy.',                             'ortho', 50),
  ('plan','modality','Removable retainer',         ARRAY[]::text[],                 'Removable retainer.',                                       'ortho', 60),
  ('plan','modality','Fixed retainer',             ARRAY['bonded retainer'],        'Bonded lingual retainer.',                                  'ortho', 70),
  ('plan','phase','Phase 1 — alignment',           ARRAY[]::text[],                 'Phase 1: alignment and leveling.',                          'ortho', 10),
  ('plan','phase','Phase 2 — space closure',       ARRAY[]::text[],                 'Phase 2: space closure.',                                   'ortho', 20),
  ('plan','phase','Phase 3 — finishing',           ARRAY[]::text[],                 'Phase 3: finishing and detailing.',                         'ortho', 30),
  ('plan','phase','Retention phase',               ARRAY[]::text[],                 'Retention phase.',                                          'ortho', 40),
  ('plan','steps','Bond brackets',                 ARRAY[]::text[],                 'Bond brackets.',                                            'ortho', 10),
  ('plan','steps','Place initial wire',            ARRAY[]::text[],                 'Place initial archwire.',                                   'ortho', 20),
  ('plan','steps','Progress wire change',          ARRAY[]::text[],                 'Wire change as per progression.',                           'ortho', 30),
  ('plan','steps','Engage elastics',               ARRAY['intermaxillary elastics'],'Begin intermaxillary elastics.',                            'ortho', 40),
  ('plan','steps','Deliver aligner set',           ARRAY[]::text[],                 'Deliver aligner set with usage instructions.',              'ortho', 50),
  ('plan','steps','Refinement scan',               ARRAY[]::text[],                 'Take refinement scan.',                                     'ortho', 60),
  ('plan','steps','Debond',                        ARRAY[]::text[],                 'Debond appliance.',                                         'ortho', 70),
  ('plan','steps','Deliver retainer',              ARRAY[]::text[],                 'Deliver retainer and review wear.',                         'ortho', 80),
  ('plan','checkpoints','4-week review',           ARRAY[]::text[],                 'Review at 4 weeks.',                                        'ortho', 10),
  ('plan','checkpoints','Mid-treatment review',    ARRAY[]::text[],                 'Mid-treatment progress review.',                            'ortho', 20),
  ('plan','checkpoints','Pre-finishing review',    ARRAY[]::text[],                 'Pre-finishing review with photos and PVS.',                 'ortho', 30),
  ('plan','checkpoints','Retention check — 3 mo',  ARRAY[]::text[],                 'Retention check at 3 months.',                              'ortho', 40),
  ('plan','checkpoints','Retention check — 12 mo', ARRAY[]::text[],                 'Retention check at 12 months.',                             'ortho', 50),
  ('plan','alternatives','No treatment',           ARRAY[]::text[],                 'Alternative: no treatment.',                                'ortho', 10),
  ('plan','alternatives','Limited treatment',      ARRAY[]::text[],                 'Alternative: limited treatment for chief concern.',         'ortho', 20),
  ('plan','alternatives','Aligners instead of braces', ARRAY[]::text[],             'Alternative: aligners in place of fixed appliance.',        'ortho', 30),
  ('plan','alternatives','Surgery instead of camouflage', ARRAY[]::text[],          'Alternative: orthognathic surgery instead of camouflage.',  'ortho', 40),
  ('plan','contingencies','Patient compliance dependent', ARRAY[]::text[],          'Outcome dependent on patient compliance with appliance / aligners / elastics.', 'ortho', 10),
  ('plan','contingencies','Extraction may be required',   ARRAY[]::text[],          'Extractions may be required if IPR insufficient.',          'ortho', 20),
  ('plan','contingencies','Refinement may be needed',     ARRAY[]::text[],          'Aligner refinement may be required.',                       'ortho', 30),
  ('plan','contingencies','Surgical option if non-ideal', ARRAY[]::text[],          'Surgical option to be reconsidered if camouflage outcome non-ideal.', 'ortho', 40)
)
INSERT INTO public.presets(name, type, scope, section, aliases, remarks_template, specialty, sort_order, active, applicable_modules, category)
SELECT s.name, 'terminology', s.scope, s.section, s.aliases, s.remarks_template, s.specialty, s.sort_order, true,
       CASE s.scope
         WHEN 'lab' THEN ARRAY['production']::text[]
         ELSE ARRAY['clinical']::text[]
       END,
       'terminology'
FROM seed s
ON CONFLICT DO NOTHING;
