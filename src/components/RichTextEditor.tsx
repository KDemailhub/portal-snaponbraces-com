import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import Link from '@tiptap/extension-link';
import { useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Bold, Italic, Underline as UnderlineIcon, List, ListOrdered, Link2, Eraser } from 'lucide-react';
import { cn } from '@/lib/utils';

interface Props {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  minHeight?: string;
  className?: string;
  /** Reduced toolbar — bold/italic only, no lists/links. Use inside table cells. */
  compact?: boolean;
  disabled?: boolean;
}

export default function RichTextEditor({ value, onChange, placeholder, minHeight = '80px', className, compact, disabled }: Props) {
  const editor = useEditor({
    extensions: [
      // StarterKit v3 bundles Underline + Link. Disable them here so our
      // explicit Underline / Link.configure() extensions own the schema and
      // we don't get TipTap "Duplicate extension names" warnings.
      StarterKit.configure({
        heading: false,
        codeBlock: false,
        blockquote: false,
        horizontalRule: false,
        underline: false,
        link: false,
      } as any),
      Underline,
      Link.configure({ openOnClick: false, HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' } }),
    ],
    content: value || '',
    editable: !disabled,
    onUpdate: ({ editor }) => {
      const html = editor.getHTML();
      onChange(html === '<p></p>' ? '' : html);
    },
    editorProps: {
      attributes: {
        class: cn(
          'prose prose-sm min-w-0 max-w-none [overflow-wrap:anywhere] focus:outline-hidden px-3 py-2',
          '[&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5',
          '[&_a]:text-primary [&_a]:underline',
        ),
        style: `min-height:${minHeight}`,
        'data-placeholder': placeholder || '',
      },
    },
  });

  // Keep editor in sync if parent value changes externally (e.g. preset load).
  useEffect(() => {
    if (!editor || editor.isFocused) return;
    // Wrap getHTML() in try/catch — tiptap's DOMSerializer throws
    // "Cannot read properties of null (reading 'cached')" when the current
    // document contains node types missing from the schema (e.g. legacy
    // content). Fall back to always setting content in that case.
    let current = '';
    try { current = editor.getHTML(); } catch { current = ''; }
    if (value !== current) {
      try { editor.commands.setContent(value || '', { emitUpdate: false }); } catch { /* ignore */ }
    }
  }, [value, editor]);

  useEffect(() => { editor?.setEditable(!disabled); }, [disabled, editor]);

  if (!editor) return null;

  const btn = (active: boolean, onClick: () => void, children: React.ReactNode, label: string) => (
    <Button
      type="button"
      variant={active ? 'secondary' : 'ghost'}
      size="icon"
      className="h-7 w-7"
      onClick={onClick}
      aria-label={label}
      title={label}
      disabled={disabled}
    >
      {children}
    </Button>
  );

  return (
    <div className={cn('min-w-0 rounded-md border border-input bg-background overflow-hidden', className)}>
      {!disabled && (
        <div className="flex items-center gap-0.5 border-b border-border/50 px-1 py-0.5 bg-muted/30 flex-wrap">
          {btn(editor.isActive('bold'), () => editor.chain().focus().toggleBold().run(), <Bold className="w-3.5 h-3.5" />, 'Bold')}
          {btn(editor.isActive('italic'), () => editor.chain().focus().toggleItalic().run(), <Italic className="w-3.5 h-3.5" />, 'Italic')}
          {btn(editor.isActive('underline'), () => editor.chain().focus().toggleUnderline().run(), <UnderlineIcon className="w-3.5 h-3.5" />, 'Underline')}
          {!compact && <>
            <span className="w-px h-4 bg-border/50 mx-0.5" />
            {btn(editor.isActive('bulletList'), () => editor.chain().focus().toggleBulletList().run(), <List className="w-3.5 h-3.5" />, 'Bullet list')}
            {btn(editor.isActive('orderedList'), () => editor.chain().focus().toggleOrderedList().run(), <ListOrdered className="w-3.5 h-3.5" />, 'Numbered list')}
            {btn(editor.isActive('link'), () => {
              const prev = editor.getAttributes('link').href as string | undefined;
              const url = window.prompt('Link URL', prev || 'https://');
              if (url === null) return;
              if (url === '') editor.chain().focus().extendMarkRange('link').unsetLink().run();
              else editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
            }, <Link2 className="w-3.5 h-3.5" />, 'Link')}
          </>}
          <span className="w-px h-4 bg-border/50 mx-0.5" />
          {btn(false, () => editor.chain().focus().clearNodes().unsetAllMarks().run(), <Eraser className="w-3.5 h-3.5" />, 'Clear formatting')}
        </div>
      )}
      <EditorContent editor={editor} className="text-sm" />
    </div>
  );
}