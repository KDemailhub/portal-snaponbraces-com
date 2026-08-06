import { jsPDF } from 'jspdf';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';

type RoleEntry = { role?: string; name?: string; description?: string; users?: unknown[] };
type Snapshot = {
  roles?: RoleEntry[];
  modules?: Record<string, unknown>;
  counts?: Record<string, unknown>;
};

export async function handleBuildAdminHandbook(
  _data: undefined,
  context: { userId: string; supabase: SupabaseClient<Database> },
): Promise<{ base64: string; filename: string }> {
  const { data: snapshot, error } = await context.supabase.rpc('admin_handbook_snapshot');
  if (error) throw new Error(error.message);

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

  heading('Snap-on Braces — Admin Handbook', 22);
  para(`Generated: ${new Date().toLocaleString('en-GB')}`, 9);
  para('Live snapshot of roles, permissions, modules, and operational policy.');
  y += 12;

  const snap = (snapshot ?? {}) as Snapshot;

  heading('Roles', 14);
  const roles = Array.isArray(snap.roles) ? snap.roles : [];
  if (roles.length === 0) para('No roles found.');
  roles.forEach((r) => {
    heading(String(r.role || r.name || 'role'), 11);
    if (r.description) para(String(r.description));
    if (Array.isArray(r.users) && r.users.length) {
      para(`Users: ${r.users.length}`);
    }
  });

  if (snap.modules) {
    heading('Modules & Permissions', 14);
    const mods = snap.modules;
    Object.keys(mods).forEach((mk) => {
      heading(mk, 11);
      const v = mods[mk];
      para(typeof v === 'string' ? v : JSON.stringify(v, null, 2));
    });
  }

  if (snap.counts) {
    heading('System Counts', 14);
    Object.entries(snap.counts).forEach(([k, v]) => {
      para(`${k}: ${v}`);
    });
  }

  const total = doc.internal.getNumberOfPages();
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(140, 140, 140);
    doc.text(`Page ${i} of ${total}`, PAGE_W - MARGIN, PAGE_H - 24, { align: 'right' });
    doc.text('Snap-on Braces — Confidential', MARGIN, PAGE_H - 24);
  }

  const base64 = doc.output('datauristring').split(',')[1] ?? '';
  return {
    base64,
    filename: `snaponbraces-admin-handbook-${Date.now()}.pdf`,
  };
}
