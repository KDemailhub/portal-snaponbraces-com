
-- 1. Create production_jobs table
CREATE TABLE public.production_jobs (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  case_request_id UUID REFERENCES public.case_requests(id) ON DELETE SET NULL,
  patient_id UUID REFERENCES public.patients(id) ON DELETE SET NULL,
  job_type TEXT NOT NULL DEFAULT 'aligner',
  arch TEXT NOT NULL DEFAULT 'both',
  stage_count INTEGER NOT NULL DEFAULT 1,
  material TEXT,
  current_stage TEXT DEFAULT 'scan_received',
  assigned_designer UUID,
  assigned_technician UUID,
  priority TEXT NOT NULL DEFAULT 'normal',
  expected_ship_date DATE,
  actual_ship_date DATE,
  notes TEXT,
  batch_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  display_id TEXT,
  is_deleted BOOLEAN DEFAULT false,
  created_by UUID,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- 2. Create production_stages table
CREATE TABLE public.production_stages (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  job_id UUID NOT NULL REFERENCES public.production_jobs(id) ON DELETE CASCADE,
  stage_name TEXT NOT NULL,
  stage_order INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  started_at TIMESTAMP WITH TIME ZONE,
  completed_at TIMESTAMP WITH TIME ZONE,
  completed_by UUID,
  notes TEXT,
  qc_status TEXT DEFAULT 'pending',
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- 3. Create shipments table
CREATE TABLE public.shipments (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  job_ids UUID[] NOT NULL DEFAULT '{}',
  courier_name TEXT,
  tracking_number TEXT,
  ship_date DATE,
  delivery_date DATE,
  destination_address TEXT,
  recipient_name TEXT,
  recipient_phone TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  notes TEXT,
  created_by UUID,
  is_deleted BOOLEAN DEFAULT false,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- 4. Helper function: can_access_job
CREATE OR REPLACE FUNCTION public.can_access_job(_user_id UUID, _job_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM production_jobs pj
    WHERE pj.id = _job_id
    AND (
      public.has_role(_user_id, 'admin')
      OR pj.assigned_designer = _user_id
      OR pj.assigned_technician = _user_id
      OR pj.created_by = _user_id
      OR public.has_role(_user_id, 'coordinator')
      OR public.has_role(_user_id, 'production')
      OR public.has_role(_user_id, 'dispatch')
      OR public.has_role(_user_id, 'designer')
      OR public.has_role(_user_id, 'customer_agent')
      OR public.has_role(_user_id, 'accounts')
    )
  )
$$;

-- 5. Enable RLS on all new tables
ALTER TABLE public.production_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_stages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipments ENABLE ROW LEVEL SECURITY;

-- 6. RLS policies for production_jobs
CREATE POLICY "Admins have full access to jobs"
ON public.production_jobs FOR ALL
TO authenticated
USING (has_role(auth.uid(), 'admin'))
WITH CHECK (has_role(auth.uid(), 'admin'));

CREATE POLICY "Staff can read jobs"
ON public.production_jobs FOR SELECT
TO authenticated
USING (
  has_role(auth.uid(), 'coordinator')
  OR has_role(auth.uid(), 'production')
  OR has_role(auth.uid(), 'dispatch')
  OR has_role(auth.uid(), 'designer')
  OR has_role(auth.uid(), 'customer_agent')
  OR has_role(auth.uid(), 'accounts')
  OR assigned_designer = auth.uid()
  OR assigned_technician = auth.uid()
  OR created_by = auth.uid()
);

CREATE POLICY "Production staff can insert jobs"
ON public.production_jobs FOR INSERT
TO authenticated
WITH CHECK (
  has_role(auth.uid(), 'coordinator')
  OR has_role(auth.uid(), 'production')
  OR has_role(auth.uid(), 'customer_agent')
);

CREATE POLICY "Production staff can update jobs"
ON public.production_jobs FOR UPDATE
TO authenticated
USING (
  has_role(auth.uid(), 'coordinator')
  OR has_role(auth.uid(), 'production')
  OR has_role(auth.uid(), 'designer')
  OR assigned_designer = auth.uid()
  OR assigned_technician = auth.uid()
);

-- 7. RLS policies for production_stages
CREATE POLICY "Admins have full access to stages"
ON public.production_stages FOR ALL
TO authenticated
USING (has_role(auth.uid(), 'admin'))
WITH CHECK (has_role(auth.uid(), 'admin'));

CREATE POLICY "Staff can read stages"
ON public.production_stages FOR SELECT
TO authenticated
USING (can_access_job(auth.uid(), job_id));

CREATE POLICY "Production staff can insert stages"
ON public.production_stages FOR INSERT
TO authenticated
WITH CHECK (
  has_role(auth.uid(), 'coordinator')
  OR has_role(auth.uid(), 'production')
  OR has_role(auth.uid(), 'designer')
);

CREATE POLICY "Production staff can update stages"
ON public.production_stages FOR UPDATE
TO authenticated
USING (
  has_role(auth.uid(), 'coordinator')
  OR has_role(auth.uid(), 'production')
  OR has_role(auth.uid(), 'designer')
  OR completed_by = auth.uid()
);

-- 8. RLS policies for shipments
CREATE POLICY "Admins have full access to shipments"
ON public.shipments FOR ALL
TO authenticated
USING (has_role(auth.uid(), 'admin'))
WITH CHECK (has_role(auth.uid(), 'admin'));

CREATE POLICY "Staff can read shipments"
ON public.shipments FOR SELECT
TO authenticated
USING (
  has_role(auth.uid(), 'coordinator')
  OR has_role(auth.uid(), 'production')
  OR has_role(auth.uid(), 'dispatch')
  OR has_role(auth.uid(), 'customer_agent')
  OR has_role(auth.uid(), 'accounts')
  OR created_by = auth.uid()
);

CREATE POLICY "Dispatch staff can insert shipments"
ON public.shipments FOR INSERT
TO authenticated
WITH CHECK (
  has_role(auth.uid(), 'dispatch')
  OR has_role(auth.uid(), 'coordinator')
  OR has_role(auth.uid(), 'production')
);

CREATE POLICY "Dispatch staff can update shipments"
ON public.shipments FOR UPDATE
TO authenticated
USING (
  has_role(auth.uid(), 'dispatch')
  OR has_role(auth.uid(), 'coordinator')
  OR created_by = auth.uid()
);

-- 9. Indexes for performance
CREATE INDEX idx_production_jobs_status ON public.production_jobs(status);
CREATE INDEX idx_production_jobs_current_stage ON public.production_jobs(current_stage);
CREATE INDEX idx_production_jobs_case_request_id ON public.production_jobs(case_request_id);
CREATE INDEX idx_production_jobs_patient_id ON public.production_jobs(patient_id);
CREATE INDEX idx_production_jobs_assigned_designer ON public.production_jobs(assigned_designer);
CREATE INDEX idx_production_jobs_assigned_technician ON public.production_jobs(assigned_technician);
CREATE INDEX idx_production_stages_job_id ON public.production_stages(job_id);
CREATE INDEX idx_production_stages_status ON public.production_stages(status);
CREATE INDEX idx_shipments_status ON public.shipments(status);

-- 10. Enable realtime for production tables
ALTER PUBLICATION supabase_realtime ADD TABLE public.production_jobs;
ALTER PUBLICATION supabase_realtime ADD TABLE public.production_stages;
ALTER PUBLICATION supabase_realtime ADD TABLE public.shipments;
