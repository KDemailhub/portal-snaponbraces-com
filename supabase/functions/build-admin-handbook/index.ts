// Builds and returns the always-current admin handbook PDF.
// Pulls a live RBAC snapshot via admin_handbook_snapshot() RPC, then renders to PDF.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.4';
import { jsPDF } from 'https://esm.sh/jspdf@2.5.2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
    const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: snapshot, error } = await supabase.rpc('admin_handbook_snapshot');
    if (error) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Render PDF
    const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    const PAGE_W = doc.internal.pageSize.getWidth();
    const PAGE_H = doc.internal.pageSize.getHeight();
    const MARGIN = 48;
    let y = MARGIN;

    const ensureRoom = (need: number) => {
      if (y + need > PAGE_H - MARGIN) {
        doc.addPage();
        y = MARGIN;
      }
    };

    const heading = (txt: string, size = 18) => {
      ensureRoom(size + 12);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(size);
      doc.setTextColor(20, 95, 110);
      doc.text(txt, MARGIN, y);
      y += size + 8;
      doc.setTextColor(40, 40, 40);
    };

    const para = (txt: string, size = 10) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(size);
      const lines = doc.splitTextToSize(txt, PAGE_W - MARGIN * 2);
      lines.forEach((ln: string) => {
        ensureRoom(size + 4);
        doc.text(ln, MARGIN, y);
        y += size + 3;
      });
      y += 4;
    };

    // Cover
    heading('Snap-on Braces — Admin Handbook', 22);
    para(`Generated: ${new Date().toLocaleString('en-GB')}`, 9);
    para('Live snapshot of roles, permissions, modules, and operational policy.');
    y += 12;

    const snap = (snapshot ?? {}) as Record<string, any>;

    // Roles
    heading('Roles', 14);
    const roles: any[] = Array.isArray(snap.roles) ? snap.roles : [];
    if (roles.length === 0) para('No roles found.');
    roles.forEach((r) => {
      heading(String(r.role || r.name || 'role'), 11);
      if (r.description) para(String(r.description));
      if (Array.isArray(r.users) && r.users.length) {
        para(`Users: ${r.users.length}`);
      }
    });

    // Modules / permissions
    if (snap.modules) {
      heading('Modules & Permissions', 14);
      const mods = snap.modules as Record<string, any>;
      Object.keys(mods).forEach((mk) => {
        heading(mk, 11);
        const v = mods[mk];
        para(typeof v === 'string' ? v : JSON.stringify(v, null, 2));
      });
    }

    // Counts
    if (snap.counts) {
      heading('System Counts', 14);
      Object.entries(snap.counts as Record<string, any>).forEach(([k, v]) => {
        para(`${k}: ${v}`);
      });
    }

    // Footer page numbers
    const total = (doc as any).internal.getNumberOfPages();
    for (let i = 1; i <= total; i++) {
      doc.setPage(i);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(140, 140, 140);
      doc.text(`Page ${i} of ${total}`, PAGE_W - MARGIN, PAGE_H - 24, { align: 'right' });
      doc.text('Snap-on Braces — Confidential', MARGIN, PAGE_H - 24);
    }

    const buf = doc.output('arraybuffer');
    return new Response(buf, {
      status: 200,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="snaponbraces-admin-handbook-${Date.now()}.pdf"`,
      },
    });
  } catch (e: any) {
    return new Response(JSON.stringify({ error: String(e?.message || e) }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
