/**
 * PublicMessageReply — the page a message email's "Reply" button opens.
 *
 * Shows only the one conversation the link was issued for and lets the person
 * answer (text plus files) without signing in. It cannot start a new thread or
 * reach any other data in the app.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from '@/lib/router-compat';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Card } from '@/components/ui/card';
import { Loader2, Paperclip, Send, ShieldCheck, X } from 'lucide-react';
import { toast } from 'sonner';
import { resolveMessageReplyThread, submitMessageReply } from '@/lib/message-reply.functions';
import PendingFilePreview from '@/components/PendingFilePreview';

interface ThreadMessage {
  id: string;
  from: string;
  body: string;
  created_at: string;
  attachments: Array<{ name: string; url: string }>;
  mine: boolean;
}

const fmt = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

const MAX_FILE_BYTES = 10 * 1024 * 1024;

const toBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      resolve(result.slice(result.indexOf(',') + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

export default function PublicMessageReply() {
  const { token } = useParams<{ token: string }>();
  const [loading, setLoading] = useState(true);
  const [valid, setValid] = useState(false);
  const [subject, setSubject] = useState<string | null>(null);
  const [who, setWho] = useState<string>('');
  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [canReply, setCanReply] = useState(true);
  const [body, setBody] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await resolveMessageReplyThread({ data: { token: token ?? '' } });
      setValid(!!res?.ok);
      setSubject(res?.subject ?? null);
      setWho(res?.recipient_name || res?.recipient_email || '');
      setMessages((res?.messages ?? []) as ThreadMessage[]);
      setCanReply(!!res?.can_reply);
    } catch {
      // A failed read is not the same as an invalid link — say so plainly.
      setValid(false);
      toast.error('This conversation could not be loaded. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => { void load(); }, [load]);

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    const picked = Array.from(list).filter((f) => {
      if (f.size > MAX_FILE_BYTES) { toast.error(`${f.name} is larger than 10 MB.`); return false; }
      return true;
    });
    setFiles((prev) => [...prev, ...picked].slice(0, 5));
  };

  const send = async () => {
    if (!body.trim() && files.length === 0) return;
    setSending(true);
    try {
      const payload = await Promise.all(files.map(async (f) => ({
        name: f.name, mime: f.type || 'application/octet-stream', data_base64: await toBase64(f),
      })));
      const res = await submitMessageReply({ data: { token: token ?? '', body, files: payload } });
      if (res?.ok) {
        toast.success('Reply sent');
        setBody(''); setFiles([]);
        await load();
      } else if (res?.reason === 'rate_limited') {
        toast.error('This link has reached its reply limit. Please contact us another way.');
      } else if (res?.reason === 'file_too_large') {
        toast.error('One of the files is too large.');
      } else if (res?.reason === 'invalid') {
        setValid(false);
      } else {
        toast.error('Please type a message or attach a file.');
      }
    } catch {
      toast.error('Your reply could not be sent. Please try again.');
    } finally {
      setSending(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen grid place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!valid) {
    return (
      <div className="min-h-screen grid place-items-center bg-background p-6">
        <Card className="max-w-md p-6 text-center space-y-2">
          <h1 className="text-lg font-semibold text-foreground">This reply link is no longer valid</h1>
          <p className="text-sm text-muted-foreground">
            It may have expired or been withdrawn. Please reply to a newer email, or contact us directly.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background p-4 md:p-8">
      <div className="mx-auto max-w-2xl space-y-4">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold text-foreground">{subject || 'Conversation'}</h1>
          <p className="text-xs text-muted-foreground flex items-center gap-1">
            <ShieldCheck className="h-3.5 w-3.5" />
            Private conversation{who ? ` for ${who}` : ''} — this page shows only this conversation.
          </p>
        </div>

        <Card className="p-4 space-y-3">
          {messages.length === 0 && (
            <p className="text-sm text-muted-foreground">No messages in this conversation yet.</p>
          )}
          {messages.map((m) => (
            <div key={m.id} className={`rounded-lg border p-3 ${m.mine ? 'border-primary/40 bg-primary/5' : 'border-border bg-muted'}`}>
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{m.from}</span>
                <span>{fmt(m.created_at)}</span>
              </div>
              {m.body && <p className="mt-1 whitespace-pre-wrap text-sm text-foreground">{m.body}</p>}
              {m.attachments.length > 0 && (
                <div className="mt-2 space-y-1">
                  {m.attachments.map((a, i) => (
                    <a key={i} href={`/api/public/message-reply-attachment?token=${encodeURIComponent(token || '')}&messageId=${encodeURIComponent(m.id)}&index=${i}`} target="_blank" rel="noreferrer" className="block text-xs text-primary underline">
                      {a.name}
                    </a>
                  ))}
                </div>
              )}
            </div>
          ))}
        </Card>

        {canReply ? (
          <Card className="p-4 space-y-3">
            <Textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Write your reply..."
              rows={4}
            />
            {files.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {files.map((f, i) => (
                  <span key={i} className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs">
                    <PendingFilePreview file={f} />
                    <button type="button" onClick={() => setFiles(files.filter((_, j) => j !== i))} aria-label={`Remove ${f.name}`}>
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <input
                ref={fileInput}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => { addFiles(e.target.files); if (fileInput.current) fileInput.current.value = ''; }}
              />
              <Button type="button" variant="outline" size="sm" onClick={() => fileInput.current?.click()}>
                <Paperclip className="h-4 w-4 mr-1" /> Attach files
              </Button>
              <Button type="button" size="sm" onClick={send} disabled={sending || (!body.trim() && files.length === 0)}>
                {sending ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Send className="h-4 w-4 mr-1" />}
                Send reply
              </Button>
            </div>
          </Card>
        ) : (
          <Card className="p-4">
            <p className="text-sm text-muted-foreground">
              This link has reached its reply limit. Please contact us another way.
            </p>
          </Card>
        )}
      </div>
    </div>
  );
}
