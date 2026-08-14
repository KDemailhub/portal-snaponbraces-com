ALTER TABLE public.patient_notes
  ADD CONSTRAINT patient_notes_patient_id_fkey
  FOREIGN KEY (patient_id) REFERENCES public.patients(id) ON DELETE CASCADE;