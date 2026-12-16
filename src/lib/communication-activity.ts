/** Shared, client-safe formatting for chat notifications and emails. */
export function htmlToParagraphs(html: string | null | undefined): string[] {
  if (!html) return [];
  const withBreaks = String(html)
    .replace(/<\s*(br|\/p|\/div|\/li|\/h[1-6])\s*\/?>/gi, '\n')
    .replace(/<\s*li[^>]*>/gi, '• ')
    .replace(/<[^>]*>/g, '');
  const decoded = withBreaks
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
  return decoded
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

export function communicationActivityContent(content: string | null | undefined, rawAttachments: unknown) {
  const paragraphs = htmlToParagraphs(content);
  const attachments = Array.isArray(rawAttachments) ? rawAttachments : [];
  const names = attachments
    .map((entry) => entry && typeof entry === 'object' ? (entry as Record<string, unknown>).name : null)
    .filter((name): name is string => typeof name === 'string' && !!name.trim())
    .map((name) => name.trim());
  if (names.length) {
    paragraphs.push(`${names.length} ${names.length === 1 ? 'file' : 'files'} shared: ${names.join(', ')}`);
  }
  if (!paragraphs.length) paragraphs.push('New chat activity');
  return {
    paragraphs,
    preview: paragraphs.join(' ').slice(0, 300),
    attachmentCount: names.length,
  };
}

/** One stable key per message and recipient; email addresses are never logged in keys. */
export function communicationEmailKey(communicationId: string, recipientKey: string) {
  return `communication-message-${communicationId}-${recipientKey}`;
}
