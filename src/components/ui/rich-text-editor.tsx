/**
 * RichTextEditor — small TipTap-based WYSIWYG used by consents and any
 * form element that needs formatted prose. Emits sanitized HTML.
 */
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import Link from '@tiptap/extension-link';
import TextAlign from '@tiptap/extension-text-align';
import { useEffect } from 'react';
import { Button } from '@/components/ui/button';
import {
  Bold, Italic, Underline as UIcon, Strikethrough,
  Heading1, Heading2, Heading3,
  List, ListOrdered, Quote,
  AlignLeft, AlignCenter, AlignRight,
  Link2, Link2Off, Undo, Redo, Eraser,
} from 'lucide-react';
import { sanitizeHtml } from '@/lib/sanitize';
import { cn } from '@/lib/utils';

interface Props {
  value: string;
  onChange: (html: string) => void;
  className?: string;
  placeholder?: string;
  /** Hide the toolbar (read-only render). */
  readOnly?: boolean;
}

export function RichTextEditor({ value, onChange, className, readOnly = false }: Props) {
  const editor = useEditor({
    extensions: [
      StarterKit,
      Underline,
      Link.configure({ openOnClick: false, autolink: true, HTMLAttributes: { class: 'text-primary underline' } }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
    ],
    content: value || '',
    editable: !readOnly,
    onUpdate: ({ editor }) => onChange(sanitizeHtml(editor.getHTML())),
    editorProps: {
      attributes: {
        class: 'prose prose-sm sm:prose-base max-w-none focus:outline-hidden px-4 py-3 min-h-[300px]',
      },
    },
  });

  // Hydrate external value changes (e.g. swapping between consents).
  useEffect(() => {
    if (!editor) return;
    if (editor.getHTML() === value) return;
    editor.commands.setContent(value || '', { emitUpdate: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, editor]);

  if (!editor) return null;

  const Btn = ({ active, onClick, children, title }: { active?: boolean; onClick: () => void; children: React.ReactNode; title: string }) => (
    <Button
      type="button"
      variant={active ? 'secondary' : 'ghost'}
      size="icon"
      className="h-7 w-7"
      onMouseDown={(e) => { e.preventDefault(); onClick(); }}
      title={title}
    >
      {children}
    </Button>
  );

  return (
    <div className={cn('flex flex-col bg-background border rounded-md overflow-hidden', className)}>
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-0.5 border-b px-2 py-1 bg-muted/30 sticky top-0 z-10">
          {Btn({ active: editor.isActive('bold'), onClick: () => editor.chain().focus().toggleBold().run(), title: "Bold", children: <><Bold className="w-3.5 h-3.5" /></> })}
          {Btn({ active: editor.isActive('italic'), onClick: () => editor.chain().focus().toggleItalic().run(), title: "Italic", children: <><Italic className="w-3.5 h-3.5" /></> })}
          {Btn({ active: editor.isActive('underline'), onClick: () => editor.chain().focus().toggleUnderline().run(), title: "Underline", children: <><UIcon className="w-3.5 h-3.5" /></> })}
          {Btn({ active: editor.isActive('strike'), onClick: () => editor.chain().focus().toggleStrike().run(), title: "Strikethrough", children: <><Strikethrough className="w-3.5 h-3.5" /></> })}
          <span className="mx-1 h-4 w-px bg-border" />
          {Btn({ active: editor.isActive('heading', { level: 1 }), onClick: () => editor.chain().focus().toggleHeading({ level: 1 }).run(), title: "Heading 1", children: <><Heading1 className="w-3.5 h-3.5" /></> })}
          {Btn({ active: editor.isActive('heading', { level: 2 }), onClick: () => editor.chain().focus().toggleHeading({ level: 2 }).run(), title: "Heading 2", children: <><Heading2 className="w-3.5 h-3.5" /></> })}
          {Btn({ active: editor.isActive('heading', { level: 3 }), onClick: () => editor.chain().focus().toggleHeading({ level: 3 }).run(), title: "Heading 3", children: <><Heading3 className="w-3.5 h-3.5" /></> })}
          <span className="mx-1 h-4 w-px bg-border" />
          {Btn({ active: editor.isActive('bulletList'), onClick: () => editor.chain().focus().toggleBulletList().run(), title: "Bullet list", children: <><List className="w-3.5 h-3.5" /></> })}
          {Btn({ active: editor.isActive('orderedList'), onClick: () => editor.chain().focus().toggleOrderedList().run(), title: "Numbered list", children: <><ListOrdered className="w-3.5 h-3.5" /></> })}
          {Btn({ active: editor.isActive('blockquote'), onClick: () => editor.chain().focus().toggleBlockquote().run(), title: "Quote", children: <><Quote className="w-3.5 h-3.5" /></> })}
          <span className="mx-1 h-4 w-px bg-border" />
          {Btn({ active: editor.isActive({ textAlign: 'left' }), onClick: () => editor.chain().focus().setTextAlign('left').run(), title: "Align left", children: <><AlignLeft className="w-3.5 h-3.5" /></> })}
          {Btn({ active: editor.isActive({ textAlign: 'center' }), onClick: () => editor.chain().focus().setTextAlign('center').run(), title: "Align centre", children: <><AlignCenter className="w-3.5 h-3.5" /></> })}
          {Btn({ active: editor.isActive({ textAlign: 'right' }), onClick: () => editor.chain().focus().setTextAlign('right').run(), title: "Align right", children: <><AlignRight className="w-3.5 h-3.5" /></> })}
          <span className="mx-1 h-4 w-px bg-border" />
          <Btn
            active={editor.isActive('link')}
            onClick={() => {
              const prev = editor.getAttributes('link').href as string | undefined;
              const url = window.prompt('URL', prev || 'https://');
              if (url === null) return;
              if (url === '') { editor.chain().focus().unsetLink().run(); return; }
              editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
            }}
            title="Insert link"
          >
            <Link2 className="w-3.5 h-3.5" />
          </Btn>
          {editor.isActive('link') && (
            {Btn({ onClick: () => editor.chain().focus().unsetLink().run(), title: "Remove link", children: <><Link2Off className="w-3.5 h-3.5" /></> })}
          )}
          {Btn({ onClick: () => editor.chain().focus().unsetAllMarks().clearNodes().run(), title: "Clear formatting", children: <><Eraser className="w-3.5 h-3.5" /></> })}
          <span className="ml-auto flex items-center gap-0.5">
            {Btn({ onClick: () => editor.chain().focus().undo().run(), title: "Undo", children: <><Undo className="w-3.5 h-3.5" /></> })}
            {Btn({ onClick: () => editor.chain().focus().redo().run(), title: "Redo", children: <><Redo className="w-3.5 h-3.5" /></> })}
          </span>
        </div>
      )}
      <div className="flex-1 overflow-y-auto bg-white text-black">
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}

export default RichTextEditor;