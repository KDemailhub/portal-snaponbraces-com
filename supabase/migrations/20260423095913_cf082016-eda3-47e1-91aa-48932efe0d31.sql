CREATE TABLE public.manual_topics (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  body_markdown TEXT NOT NULL DEFAULT '',
  module TEXT,
  action TEXT,
  roles TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  route_hints TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "order" INT NOT NULL DEFAULT 100,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_manual_topics_module_action ON public.manual_topics(module, action);
CREATE INDEX idx_manual_topics_order ON public.manual_topics("order");

ALTER TABLE public.manual_topics ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can read manual topics"
ON public.manual_topics FOR SELECT TO authenticated USING (true);

CREATE POLICY "Admins can insert manual topics"
ON public.manual_topics FOR INSERT TO authenticated
WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can update manual topics"
ON public.manual_topics FOR UPDATE TO authenticated
USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can delete manual topics"
ON public.manual_topics FOR DELETE TO authenticated
USING (public.has_role(auth.uid(), 'admin'));

CREATE TRIGGER update_manual_topics_updated_at
BEFORE UPDATE ON public.manual_topics
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

INSERT INTO public.manual_topics (slug, title, module, action, roles, route_hints, "order", body_markdown) VALUES
('getting-started', 'Getting started', NULL, NULL, ARRAY[]::TEXT[], ARRAY['/']::TEXT[], 1,
E'# Welcome\n\nUse the left sidebar to move between sections. Press `?` any time to open this help. Press `⌘ K` (or `Ctrl K`) to search.\n\n**Tips**\n- Click your name (top right) to switch theme or sign out.\n- The bell icon shows new activity.'),
('search-anything', 'Search anything fast', NULL, NULL, ARRAY[]::TEXT[], ARRAY['/']::TEXT[], 2,
E'# Quick search\n\n1. Press `⌘ K` (Mac) or `Ctrl K` (Windows).\n2. Type a name, ID, or keyword.\n3. Use arrow keys to pick a result, `Enter` to open.\n\nYou can search projects, invoices, files, and more from the same box.'),
('add-patient', 'Add a new project', 'crm', 'create', ARRAY[]::TEXT[], ARRAY['/crm','/']::TEXT[], 10,
E'# Add a project\n\n1. Open **CRM** or click **+ New** on the dashboard.\n2. Fill in the name and any contact info you have.\n3. Click **Save**. The project is ready to use.\n\nYou can edit details later from the project page.'),
('submit-case', 'Submit a case request', NULL, NULL, ARRAY[]::TEXT[], ARRAY['/case-submission']::TEXT[], 11,
E'# Submit a case\n\n1. Open **New Case** from the sidebar.\n2. Pick the project (or create one).\n3. Choose the work type and fill in the form.\n4. Upload any photos, scans, or notes.\n5. Click **Submit** when ready, or **Save Draft** to finish later.'),
('upload-photos', 'Upload photos & files', 'assets', 'create', ARRAY[]::TEXT[], ARRAY['/assets']::TEXT[], 12,
E'# Upload files\n\nYou can drag files straight into:\n- The **Assets** tab on a project\n- The case submission form\n- Quick Capture (camera icon)\n\nAdd tags so files are easy to find later.'),
('quick-capture', 'Use Quick Capture', NULL, NULL, ARRAY[]::TEXT[], ARRAY['/']::TEXT[], 13,
E'# Quick Capture\n\nThe camera icon opens Quick Capture. Snap a photo, record audio, or jot a note — then attach it to a project later.\n\nGreat for capturing things on the go without leaving your current screen.'),
('approve-plan', 'Approve a treatment plan', 'clinical', 'approve', ARRAY[]::TEXT[], ARRAY[]::TEXT[], 20,
E'# Approve a plan\n\n1. Open the project, then the **Plans** tab.\n2. Pick the plan you want to review.\n3. Read it through and click **Approve** or **Reject**.\n4. Add a note if you want to leave feedback.'),
('book-appointment', 'Book an appointment', NULL, NULL, ARRAY[]::TEXT[], ARRAY['/calendar']::TEXT[], 21,
E'# Book an appointment\n\n1. Open **Calendar** in the sidebar.\n2. Click an empty time slot.\n3. Pick the project, the type of visit, and length.\n4. Click **Save**.\n\nYou can drag appointments later to move them.'),
('sign-consent', 'Capture a signed consent', 'clinical', 'create', ARRAY[]::TEXT[], ARRAY[]::TEXT[], 22,
E'# Sign a consent\n\n1. Open the project → **Consents** tab.\n2. Pick a template, fill the fields.\n3. Hand the device to the patient to sign.\n4. Click **Save** — the signed copy is stored.'),
('confirm-aligner', 'Confirm an aligner change', NULL, NULL, ARRAY[]::TEXT[], ARRAY[]::TEXT[], 23,
E'# Confirm aligner change\n\nWhen the patient moves to the next aligner:\n\n1. Open the project → **Aligners** tab.\n2. Click **Confirm change** on the active step.\n3. Add a photo or note (optional).\n4. Save.\n\nPatients can also confirm from the email link they receive.'),
('record-payment', 'Record a payment', 'invoicing', 'create', ARRAY[]::TEXT[], ARRAY['/billing']::TEXT[], 30,
E'# Record a payment\n\n1. Open **Billing** → **Receipts** (or open the invoice).\n2. Click **+ Record Payment**.\n3. Enter amount, method, and date.\n4. Save. The invoice balance updates automatically.'),
('create-invoice', 'Create an invoice', 'invoicing', 'create', ARRAY[]::TEXT[], ARRAY['/billing']::TEXT[], 31,
E'# Create an invoice\n\n1. Open **Billing** → **+ New Invoice**.\n2. Pick the project / client.\n3. Add line items (you can use presets to speed this up).\n4. Save as draft, or send to client.'),
('approve-invoice', 'Approve an invoice', 'invoicing', 'approve', ARRAY[]::TEXT[], ARRAY['/billing']::TEXT[], 32,
E'# Approve an invoice\n\nDrafts are hidden from clients. To make one live:\n\n1. Open the draft from **Billing**.\n2. Review the line items.\n3. Click **Approve** to lock it.\n\nApproved invoices can no longer be edited freely — clone instead.'),
('record-expense', 'Record an expense', 'invoicing', 'create', ARRAY[]::TEXT[], ARRAY['/billing/expenses']::TEXT[], 33,
E'# Record an expense\n\n1. Open **Billing** → **Expenses**.\n2. Click **+ New Expense**.\n3. Fill amount, vendor, category, and date.\n4. Tick **Billable** if it should appear on the patient invoice.'),
('move-job', 'Move a production job along', 'production', 'edit', ARRAY[]::TEXT[], ARRAY['/production']::TEXT[], 40,
E'# Update a job stage\n\n1. Open **Production**.\n2. Find the job (use filters if needed).\n3. Drag it to the next column, or click **Update status**.\n4. Add a note for the team if useful.'),
('mark-shipped', 'Mark a dispatch as shipped', 'dispatch', 'edit', ARRAY[]::TEXT[], ARRAY['/dispatch']::TEXT[], 41,
E'# Mark dispatch shipped\n\n1. Open **Dispatch**.\n2. Click the package ready to go.\n3. Enter courier + tracking number.\n4. Click **Mark Shipped**. The client gets an email automatically.'),
('inventory-stock', 'Update inventory stock', 'production', 'edit', ARRAY[]::TEXT[], ARRAY['/inventory']::TEXT[], 42,
E'# Adjust stock\n\n1. Open **Inventory**.\n2. Find the item.\n3. Click **Adjust** and enter the new count, or log a usage.\n4. Save.'),
('action-center', 'Use the Action Center', NULL, NULL, ARRAY[]::TEXT[], ARRAY['/']::TEXT[], 50,
E'# Action Center\n\nThe Action Center (bell icon, top right) shows things that need your attention — pending approvals, overdue items, new messages.\n\nClick any item to jump straight to it.'),
('messages-thread', 'Send a message', 'communications', 'create', ARRAY[]::TEXT[], ARRAY['/messages']::TEXT[], 51,
E'# Send a message\n\n1. Open **Messages**.\n2. Click **+ New Message**.\n3. Pick the recipients (you can search).\n4. Type, attach files if needed, and **Send**.'),
('export-data', 'Export data', NULL, 'export', ARRAY['admin']::TEXT[], ARRAY['/admin/exports']::TEXT[], 60,
E'# Export data\n\nAdmins can export to CSV / ZIP from **Admin → Exports**.\n\n1. Pick what you want (projects, invoices, files…).\n2. Choose the date range.\n3. Click **Generate** and download when ready.'),
('switch-role', 'Switch role context', NULL, NULL, ARRAY['admin']::TEXT[], ARRAY[]::TEXT[], 61,
E'# Switch role (admin)\n\nAdmins can preview the app as another user:\n\n1. Click your avatar → **Switch User**.\n2. Pick the user.\n3. Use **Exit Switch** in the banner to return.'),
('manage-permissions', 'Manage permissions', 'settings', 'administer', ARRAY['admin']::TEXT[], ARRAY['/team']::TEXT[], 62,
E'# Manage permissions\n\n1. Open **Team** (admin).\n2. Click a user → **Permissions**.\n3. Toggle module access. For some modules you can drill in to specific resources (e.g. only Invoices, not Credit Notes).\n4. Save.'),
('archives-restore', 'Restore from archive', NULL, NULL, ARRAY['admin']::TEXT[], ARRAY['/admin/archives']::TEXT[], 63,
E'# Restore deleted items\n\n1. Open **Admin → Archives**.\n2. Find the item.\n3. Click **Restore**. Anything that depends on it is restored too.'),
('share-link', 'Share a plan / journey link', NULL, NULL, ARRAY[]::TEXT[], ARRAY[]::TEXT[], 70,
E'# Share a link\n\n1. Open the plan, phase, or journey.\n2. Click **Share** → copy the link.\n3. The link is read-only. Anyone with it can view, so only share with authorised people.\n\nYou can revoke or set an expiry from the same dialog.'),
('hipaa-tips', 'Sharing safely (HIPAA / DPDPA)', NULL, NULL, ARRAY[]::TEXT[], ARRAY[]::TEXT[], 71,
E'# Share responsibly\n\nPublic share links contain protected health information. Please:\n- Send only to authorised recipients.\n- Don\'\'t post links publicly or screenshot them.\n- Revoke a link when it\'\'s no longer needed.\n\nA short notice appears the first time anyone opens a shared link.');
