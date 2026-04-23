/**
 * Manual data access + filtering helpers.
 *
 * Topics are filtered three ways:
 *   - by role (`roles` array; empty = visible to everyone)
 *   - by permission (when `module` + `action` are set, the user must have
 *     `can(module, action)` — admins always pass)
 *   - by route hint (optional, used for contextual filtering)
 *
 * The Supabase types regenerate after migrations land; we cast to keep this
 * file robust until then.
 */
import { supabase } from '@/integrations/supabase/client';

export interface ManualTopic {
  id: string;
  slug: string;
  title: string;
  body_markdown: string;
  module: string | null;
  action: string | null;
  roles: string[];
  route_hints: string[];
  order: number;
}

type CanFn = (module: string, action: string) => boolean;

export async function fetchManualTopics(): Promise<ManualTopic[]> {
  const { data, error } = await (supabase as any)
    .from('manual_topics')
    .select('id, slug, title, body_markdown, module, action, roles, route_hints, order')
    .order('order', { ascending: true });
  if (error) {
    console.error('manual_topics fetch failed', error);
    return [];
  }
  return (data || []) as ManualTopic[];
}

export function filterTopicsForUser(
  topics: ManualTopic[],
  opts: { role: string | null; can: CanFn; isAdmin: boolean }
): ManualTopic[] {
  return topics.filter(t => {
    if (t.roles.length > 0 && !opts.isAdmin) {
      if (!opts.role || !t.roles.includes(opts.role)) return false;
    }
    if (t.module && t.action) {
      if (!opts.can(t.module, t.action)) return false;
    }
    return true;
  });
}

export function filterTopicsByRoute(topics: ManualTopic[], routeHints: string[]): ManualTopic[] {
  if (routeHints.length === 0) return topics;
  return topics.filter(t =>
    t.route_hints.length === 0 ||
    t.route_hints.some(h => routeHints.some(r => h === r || h.startsWith(r) || r.startsWith(h)))
  );
}

/**
 * Tiny markdown renderer. Handles headings, bold, code, lists, paragraphs.
 * No external deps; safe for our trusted seeded content + admin-authored edits.
 */
export function renderMarkdown(md: string): string {
  const escape = (s: string) => s
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const lines = md.split(/\r?\n/);
  const out: string[] = [];
  let inList = false;
  let inOrdered = false;
  let paragraph: string[] = [];

  const flushPara = () => {
    if (paragraph.length) {
      out.push(`<p>${inline(paragraph.join(' '))}</p>`);
      paragraph = [];
    }
  };
  const closeLists = () => {
    if (inList) { out.push('</ul>'); inList = false; }
    if (inOrdered) { out.push('</ol>'); inOrdered = false; }
  };

  const inline = (s: string) => escape(s)
    .replace(/`([^`]+)`/g, '<code class="px-1 py-0.5 rounded bg-muted text-xs">$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>');

  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      flushPara();
      closeLists();
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      flushPara(); closeLists();
      const level = h[1].length;
      const cls = level === 1 ? 'text-xl font-semibold mt-2' : level === 2 ? 'text-lg font-semibold mt-3' : 'text-base font-semibold mt-2';
      out.push(`<h${level} class="${cls}">${inline(h[2])}</h${level}>`);
      continue;
    }
    const ol = /^\d+\.\s+(.*)$/.exec(line);
    if (ol) {
      flushPara();
      if (inList) { out.push('</ul>'); inList = false; }
      if (!inOrdered) { out.push('<ol class="list-decimal pl-6 space-y-1">'); inOrdered = true; }
      out.push(`<li>${inline(ol[1])}</li>`);
      continue;
    }
    const ul = /^[-*]\s+(.*)$/.exec(line);
    if (ul) {
      flushPara();
      if (inOrdered) { out.push('</ol>'); inOrdered = false; }
      if (!inList) { out.push('<ul class="list-disc pl-6 space-y-1">'); inList = true; }
      out.push(`<li>${inline(ul[1])}</li>`);
      continue;
    }
    paragraph.push(line);
  }
  flushPara();
  closeLists();
  return out.join('\n');
}
