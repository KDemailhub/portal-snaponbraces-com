import { sanitizeHtml } from '@/lib/sanitize';
import { cn } from '@/lib/utils';

interface Props {
  html: string | null | undefined;
  className?: string;
  /** If the input has no HTML tags, wrap into <p> so spacing matches editor output. */
  plainFallback?: boolean;
}

/** Render sanitised rich-text HTML produced by RichTextEditor. */
/**
 * Turn bare URLs in already-escaped plain text into anchors. Messages are often
 * stored as plain text carrying a setup/journey link; without this the link
 * shows as text a clinician cannot click.
 */
function linkifyEscaped(escaped: string): string {
  return escaped.replace(/(https?:\/\/[^\s<]+)/g, (url) => {
    const trimmed = url.replace(/[.,;:)\]]+$/, '');
    const tail = url.slice(trimmed.length);
    return `<a href="${trimmed}" target="_blank" rel="noopener noreferrer">${trimmed}</a>${tail}`;
  });
}

export default function RichTextView({ html, className, plainFallback = true }: Props) {
  if (!html) return null;
  const looksLikeHtml = /<[a-z][\s\S]*>/i.test(html);
  const escaped = html.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br/>');
  const safe = sanitizeHtml(
    looksLikeHtml ? html : plainFallback ? `<p>${linkifyEscaped(escaped)}</p>` : html,
  );
  return (
    <div
      className={cn(
        'prose prose-sm min-w-0 max-w-full overflow-x-auto [overflow-wrap:anywhere] text-foreground',
        '[&_pre]:max-w-full [&_pre]:overflow-x-auto [&_img]:max-w-full [&_video]:max-w-full',
        '[&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5',
        '[&_a]:text-primary [&_a]:underline',
        '[&>p:last-child]:mb-0',
        className,
      )}
      dangerouslySetInnerHTML={{ __html: safe }}
    />
  );
}