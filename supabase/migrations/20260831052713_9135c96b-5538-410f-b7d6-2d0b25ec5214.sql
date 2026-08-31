ALTER TABLE public.plan_sections DROP CONSTRAINT IF EXISTS plan_sections_section_type_check;
ALTER TABLE public.plan_sections ADD CONSTRAINT plan_sections_section_type_check CHECK (section_type = ANY (ARRAY[
  'text','heading','image','file','table','checklist','tooth_chart','timeline','aligner','quote','divider',
  'movement','ipr','audio','video','cephalometric','model_analysis','feasibility',
  'embed','form','pdf_doc','html_doc','signature'
]));