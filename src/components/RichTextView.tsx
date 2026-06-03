import { sanitizeHtml } from '@/lib/sanitize';
import { cn } from '@/lib/utils';

interface Props {
  html: string | null | undefined;
  className?: string;
  /** If the input has no HTML tags, wrap into <p> so spacing matches editor output. */
  plainFallback?: boolean;
}

/** Render sanitised rich-text HTML produced by RichTextEditor. */
export default function RichTextView({ html, className, plainFallback = true }: Props) {
  if (!html) return null;
  const looksLikeHtml = /<[a-z][\s\S]*>/i.test(html);
  const safe = sanitizeHtml(looksLikeHtml ? html : plainFallback ? `<p>${html.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br/>')}</p>` : html);
  return (
    <div
      className={cn(
        'prose prose-sm max-w-none text-foreground',
        '[&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5',
        '[&_a]:text-primary [&_a]:underline',
        '[&>p:last-child]:mb-0',
        className,
      )}
      dangerouslySetInnerHTML={{ __html: safe }}
    />
  );
}