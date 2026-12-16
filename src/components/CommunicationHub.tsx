import { useEffect, useState, useRef } from 'react';
import { SubmitButton } from '@/components/ui/submit-button';
import { useSubmitGuard } from '@/lib/submit-guard';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { usePermissions } from '@/hooks/usePermissions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Search, Send, Lock, Paperclip, X, FileText, Image as ImageIcon, ExternalLink, Pin, SmilePlus, AtSign, Library } from 'lucide-react';
import { format } from 'date-fns';
import { toast } from 'sonner';
import FilePreviewModal, { PreviewFile } from '@/components/FilePreviewModal';
import AssetPickerDialog from '@/components/AssetPickerDialog';
import { useAssetPolicy } from '@/hooks/useAssetPolicy';
import { resolveAssetAccess } from '@/lib/asset-access';
import { notify } from '@/lib/notify';
import { commKey, markRead } from '@/lib/comm-read-state';
import RichTextView from '@/components/RichTextView';
import MessageEmailStatus from '@/components/messages/MessageEmailStatus';
import MessageAttachmentItem from '@/components/messages/MessageAttachmentItem';
import { normaliseAttachments, NormalisedAttachment } from '@/lib/message-attachment-view';
import PendingFilePreview from '@/components/PendingFilePreview';
import { SignedLink } from '@/components/SignedImage';
import { extractAssetRef } from '@/lib/asset-url';
import { friendlyUploadError } from '@/lib/upload-errors';

interface Attachment {
  name: string;
  url: string;
  storage_path?: string;
  asset_id?: string;
  type: string;
  size: number;
}

interface Message {
  id: string;
  case_id: string | null;
  sender_id: string;
  content: string | null;
  type: 'internal' | 'external';
  created_at: string;
  sender_name?: string;
  related_type?: string;
  related_id?: string;
  attachments?: NormalisedAttachment[];
}

interface CommunicationHubProps {
  caseId?: string;
  relatedType?: 'case' | 'phase' | 'plan' | 'direct' | 'production_job';
  relatedId?: string;
  subject?: string;
}

export default function CommunicationHub({ caseId, relatedType, relatedId, subject, fill }: CommunicationHubProps & { fill?: boolean }) {
  const { user } = useAuth();
  const { isAdmin } = useRole();
  const { can } = usePermissions();
  const canPin = isAdmin || can('communications', 'edit');
  const canInternal = isAdmin || can('communications', 'edit', 'internal') || can('communications', 'create', 'internal');
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [isInternal, setIsInternal] = useState(false);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<Record<string, string>>({});
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [pendingLibraryAttachments, setPendingLibraryAttachments] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const sendGuard = useSubmitGuard();
  const [showMentions, setShowMentions] = useState(false);
  const [mentionSearch, setMentionSearch] = useState('');
  const [mentionProfiles, setMentionProfiles] = useState<{user_id: string | null;display_name: string | null;}[]>([]);
  const [reactions, setReactions] = useState<Record<string, {emoji: string;user_id: string;}[]>>({});
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [chatPreviewFile, setChatPreviewFile] = useState<PreviewFile | null>(null);
  const [chatPreviewOwner, setChatPreviewOwner] = useState<string | null>(null);
  const [assetPickerOpen, setAssetPickerOpen] = useState(false);
  const { policy } = useAssetPolicy();
  const chatPreviewAccess = resolveAssetAccess(
    { uploaded_by: chatPreviewOwner },
    user?.id,
    policy,
    isAdmin,
  );

  const REACTION_EMOJIS = ['👍', '✅', '❓', '🔄'];

  useEffect(() => {
    // Cap at 200 — mention list is for autocomplete only, not a directory.
    supabase.from('profiles_public').select('user_id, display_name').limit(200).then(({ data }) => setMentionProfiles(data || []));
    fetchMessages();
    const isDirect = relatedType === 'direct';
    const channel = supabase.
    channel(`comms-${caseId || 'direct'}-${relatedType || 'all'}-${(isDirect ? subject : relatedId) || 'all'}`).
    on('postgres_changes', {
      event: 'INSERT', schema: 'public', table: 'communications',
      ...(isDirect ? {} : { filter: `case_id=eq.${caseId}` }),
    }, (payload) => {
      const newMsg = payload.new as Message & { subject?: string | null };
      if (isDirect) {
        if (newMsg.related_type !== 'direct') return;
        if (subject && newMsg.subject !== subject) return;
      } else if (relatedType && relatedId) {
        if (newMsg.related_type !== relatedType || newMsg.related_id !== relatedId) return;
      }
      newMsg.sender_name = profiles[newMsg.sender_id] || 'Unknown';
      newMsg.attachments = normaliseAttachments((payload.new as any)?.attachments);
      setMessages((prev) => prev.some((m) => m.id === newMsg.id) ? prev : [...prev, newMsg]);
    }).
    subscribe();
    return () => {supabase.removeChannel(channel);};
  }, [caseId, relatedType, relatedId, subject]);

  useEffect(() => {
    { const end = messagesEndRef.current; const box = end?.parentElement; if (box) box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' }); }
    // Mark this conversation as read whenever new messages arrive while open.
    if (user && messages.length > 0) {
      const key = commKey({
        isDirect: relatedType === 'direct',
        caseId: caseId || null,
        relatedType: relatedType || 'case',
        relatedId: relatedId || caseId || null,
      });
      markRead(user.id, key);
    }
  }, [messages, user, caseId, relatedType, relatedId]);

  const fetchMessages = async () => {
    // P1 (Audit 1.5): bound the result set. A single thread very rarely
    // exceeds a few hundred messages; 500 keeps us well under the soft cap
    // and prevents runaway Cloud bandwidth on long-running cases.
    setLoadError(null);
    let query = supabase.from('communications').select('*').order('created_at', { ascending: true }).limit(500);
    if (caseId) {
      query = query.eq('case_id', caseId);
    } else {
      query = query.is('case_id', null);
    }
    if (relatedType === 'direct') {
      // Direct messages are stored with related_id = NULL: the thread identity
      // is the subject, not a synthetic id. Filtering on related_id here is
      // what made real messages read as "no messages yet".
      query = query.eq('related_type', 'direct');
      if (subject) query = query.eq('subject', subject);
    } else if (relatedType && relatedId) {
      query = query.eq('related_type', relatedType).eq('related_id', relatedId);
    }
    const { data, error } = await query;
    if (error) {
      console.error(error);
      setLoadError(error.message || 'read failed');
      setLoading(false);
      return;
    }
    const msgs = data || [];
    const userIds = [...new Set(msgs.map((m) => m.sender_id))];
    if (userIds.length > 0) {
      const { data: profileData } = await supabase.from('profiles_public').select('user_id, display_name').in('user_id', userIds).limit(500);
      const profileMap: Record<string, string> = {};
      profileData?.forEach((p) => { if (p.user_id) profileMap[p.user_id] = p.display_name || 'Unknown'; });
      setProfiles(profileMap);
      setMessages(msgs.map((m) => ({
        ...m, type: m.type as 'internal' | 'external',
        // A reply that arrived by email belongs to no login, so it keeps the
        // outside person's own name rather than the thread owner's.
        sender_name: (m as { external_sender_email?: string | null }).external_sender_email
          ? `${m.sender_name || (m as { external_sender_email?: string | null }).external_sender_email} (by email)`
          : (profileMap[m.sender_id] || 'Unknown'),
        attachments: normaliseAttachments(m.attachments)
      } as Message)));

    } else {setMessages([]);}
    setLoading(false);
  };

  const uploadFiles = async (): Promise<Attachment[]> => {
    const attachments: Attachment[] = [];
    // Use the shared message-attachment helper so identical files dedupe
    // (sha-256 tag) across messages/modules and produce a single assets row.
    const { uploadMessageAttachment } = await import('@/lib/message-attachments');
    for (const file of pendingFiles) {
      try {
        const att = await uploadMessageAttachment(file, { caseId: caseId || null, tags: ['communication'] });
        attachments.push({
          name: att.name,
          // Store the stable private path, never a signed URL that expires.
          url: att.storage_path,
          storage_path: att.storage_path,
          type: att.mime,
          size: att.size,
          asset_id: att.asset_id as any,
        } as any);
      } catch (e) {
        console.warn('attach failed', e);
        throw new Error(friendlyUploadError(e, file.name));
      }
    }
    return attachments;
  };

  const sendMessage = async () => {
    if ((!newMessage.trim() && pendingFiles.length === 0 && pendingLibraryAttachments.length === 0) || !user) return;
    setUploading(true);
    try {
      const uploaded = pendingFiles.length > 0 ? await uploadFiles() : [];
      const attachments = [...uploaded, ...pendingLibraryAttachments];
      // A reply keeps the thread's recipients so everyone on it — logins and
      // records with only an email address — receives it again.
      let threadRecipients: any = null;
      let directThreadRootId: string | null = null;
      if (relatedType === 'direct' && subject) {
        const { data: first } = await supabase
          .from('communications')
          .select('id, related_id, recipient_ids, sender_id')
          .eq('related_type', 'direct')
          .eq('subject', subject)
          .order('created_at', { ascending: true })
          .limit(1)
          .maybeSingle();
        if (first) {
          directThreadRootId = (first as any).related_id || first.id;
          const existing = Array.isArray(first.recipient_ids) ? first.recipient_ids : [];
          const withSender = first.sender_id && first.sender_id !== user.id
            ? [...existing, first.sender_id]
            : existing;
          threadRecipients = withSender.filter((r: any) => r !== user.id);
        }
      }
      const { data: inserted, error } = await supabase.from('communications').insert({
        case_id: caseId || null, sender_id: user.id,
        content: newMessage.trim(), type: isInternal ? 'internal' : 'external',
        related_type: relatedType || 'case',
        // Public reply links use this root id, never the subject, to isolate threads.
        related_id: relatedType === 'direct' ? directThreadRootId : (relatedId || caseId || null),
        attachments: attachments as any,
        subject: subject || null,
        ...(threadRecipients ? { recipient_ids: threadRecipients as any } : {}),
      }).select('id').single();
      if (error) {toast.error('Failed to send message');return;}

      // Link each attached asset to the new message so it appears in
      // message-scoped asset queries without inserting duplicate asset rows.
      if (inserted?.id && attachments.length > 0) {
        const { linkAssetToMessage } = await import('@/lib/message-attachments');
        await Promise.all(attachments
          .map((a: any) => a.asset_id)
          .filter(Boolean)
          .map((aid: string) => linkAssetToMessage(aid, inserted.id)));
      }

      // Check for @mentions first. The general chat alert excludes these
      // people so they receive one Mention alert, not two copies.
      const mentionedUserIds: string[] = [];
      const mentionRegex = /@(\w[\w\s]*?)(?=\s|$|@)/g;
      let match;
      while ((match = mentionRegex.exec(newMessage)) !== null) {
        const mentionedName = match[1].trim();
        const mentionedProfile = mentionProfiles.find((p) =>
          p.display_name?.toLowerCase() === mentionedName.toLowerCase()
        );
        if (mentionedProfile?.user_id && mentionedProfile.user_id !== user.id && !mentionedUserIds.includes(mentionedProfile.user_id)) {
          mentionedUserIds.push(mentionedProfile.user_id);
        }
      }

      // Direct replies keep their private reply-link email path. Every other
      // project-chat post — text, files, or both — uses the shared tracked
      // alert path. The saved message never depends on email succeeding.
      if (inserted?.id && relatedType === 'direct' && threadRecipients && threadRecipients.length > 0 && !isInternal) {
        try {
          const { sendDirectMessageEmails } = await import('@/lib/direct-message-email.functions');
          const res = await sendDirectMessageEmails({ data: { communicationId: inserted.id } });
          if (res?.not_configured) toast.info('Reply posted. Email delivery is not set up yet.');
        } catch {
          toast.info('Reply posted, but the email copy could not be sent.');
        }
      } else if (inserted?.id && relatedType !== 'direct' && caseId) {
        try {
          const { notifyCommunicationActivity } = await import('@/lib/communication-activity.functions');
          const outcome = await notifyCommunicationActivity({ data: { communicationId: inserted.id, skipUserIds: mentionedUserIds } });
          if (outcome.failed > 0) toast.info('Message saved. Some email copies need admin review.');
        } catch {
          toast.info('Message saved, but some alerts could not be sent. Admins can review email delivery.');
        }
      }

      for (const mentionedUserId of mentionedUserIds) {
        await notify({
          eventType: 'mention',
          placeholders: {
            sender_name: profiles[user.id] || user.email || '',
            message_text: newMessage.trim() || `${attachments.length} ${attachments.length === 1 ? 'file' : 'files'} shared`,
          },
          link: caseId ? `/patient/${caseId}` : '/messages',
          to: { userIds: [mentionedUserId] },
        });
      }

      setNewMessage('');setPendingFiles([]);setPendingLibraryAttachments([]);setShowMentions(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Message could not be sent. Please try again.');
    } finally {setUploading(false);}
  };

  const handleMessageInput = (value: string) => {
    setNewMessage(value);
    const lastAt = value.lastIndexOf('@');
    if (lastAt >= 0 && lastAt === value.length - 1) {
      setShowMentions(true);
      setMentionSearch('');
    } else if (lastAt >= 0 && !value.slice(lastAt).includes(' ')) {
      setShowMentions(true);
      setMentionSearch(value.slice(lastAt + 1));
    } else {
      setShowMentions(false);
    }
  };

  const insertMention = (name: string) => {
    const lastAt = newMessage.lastIndexOf('@');
    setNewMessage(newMessage.slice(0, lastAt) + `@${name} `);
    setShowMentions(false);
  };

  const toggleReaction = async (messageId: string, emoji: string) => {
    if (!user) return;
    // Use communications id as a pseudo remark_id for reactions
    const existing = reactions[messageId]?.find((r) => r.emoji === emoji && r.user_id === user.id);
    if (existing) {
      await supabase.from('remark_reactions').delete().eq('remark_id', messageId).eq('user_id', user.id).eq('emoji', emoji);
      setReactions((prev) => ({ ...prev, [messageId]: (prev[messageId] || []).filter((r) => !(r.emoji === emoji && r.user_id === user.id)) }));
    } else {
      await supabase.from('remark_reactions').insert({ remark_id: messageId, user_id: user.id, emoji });
      setReactions((prev) => ({ ...prev, [messageId]: [...(prev[messageId] || []), { emoji, user_id: user.id }] }));
    }
  };

  const togglePin = async (msg: Message) => {
    // Pin/unpin using the communications table doesn't have a pin column,
    // so we'll use a visual indicator only for now
    toast.info('Pin toggled (visual)');
  };

  const filteredMentionProfiles = mentionProfiles.filter((p) =>
  !mentionSearch || p.display_name?.toLowerCase().includes(mentionSearch.toLowerCase())
  ).slice(0, 5);

  const filteredMessages = messages.filter((m) => {
    if (search) {
      const q = search.toLowerCase();
      if (!(m.content || '').toLowerCase().includes(q) && !m.sender_name?.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  const canPreviewInApp = (type: string) => type.startsWith('image/') || type.startsWith('video/') || type === 'application/pdf';

  /**
   * Attachments arrive in two historical shapes; `normaliseAttachments` has
   * already flattened them, so this only decides who owns the preview.
   */
  const renderAttachment = (att: NormalisedAttachment, senderId?: string) => (
    <MessageAttachmentItem
      key={att.key}
      attachment={att}
      onPreview={(file) => { setChatPreviewOwner(senderId || null); setChatPreviewFile(file); }}
    />
  );

  return (
    <div className={`flex min-w-0 flex-col ${fill ? 'min-h-0 flex-1' : 'h-[500px]'}`}>
      <div className="p-3 border-b border-border/50">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input placeholder="Search messages..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-10 h-8 text-sm" />
        </div>
      </div>

      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain p-3 sm:p-4 space-y-3">
        {loading ?
        <div className="text-center text-muted-foreground text-sm py-8">Loading...</div> :
        loadError ?
        <div className="text-center text-sm py-8 space-y-2">
            <p className="text-destructive font-medium">Couldn't load this conversation.</p>
            <p className="text-muted-foreground text-xs">The messages could not be read just now — this is not an empty conversation.</p>
            <Button size="sm" variant="outline" onClick={() => { setLoading(true); fetchMessages(); }}>Try again</Button>
          </div> :
        filteredMessages.length === 0 ?
        <div className="text-center text-muted-foreground text-sm py-8">
            {messages.length === 0 ? 'No messages yet. Start the conversation.' : 'No messages match your search.'}
          </div> :

        filteredMessages.map((msg) => {
          const isOwn = msg.sender_id === user?.id
            && !(msg as { external_sender_email?: string | null }).external_sender_email;

          const hasContext = msg.related_type && msg.related_type !== 'case';
          return (
            <div key={msg.id} className={`flex min-w-0 ${isOwn ? 'justify-end' : 'justify-start'}`}>
                <div className={`min-w-0 max-w-[95%] sm:max-w-[80%] rounded-lg border p-3 space-y-1 ${isOwn ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-muted text-foreground'}`}>
                  <div className="flex items-center gap-2 text-xs opacity-80 flex-wrap">
                    <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">{isOwn ? 'You' : msg.sender_name}</span>
                    {msg.type === 'internal' &&
                  <Badge variant="outline" className="text-[9px] h-4 gap-0.5"><Lock className="w-2 h-2" /> Internal</Badge>
                  }
                    {hasContext &&
                  <Badge variant="secondary" className="text-[9px] h-4 capitalize">
                        {msg.related_type}
                      </Badge>
                  }
                  </div>
                  {msg.content && (
                  /*
                   * Bodies are STORED as HTML (the direct-message composer is a
                   * rich-text editor and inserts its markup verbatim). They used
                   * to be printed as plain text, so tags were visible and links
                   * were dead. RichTextView sanitises with DOMPurify — this is
                   * the XSS boundary for user-authored message text.
                   */
                  /<[a-z][\s\S]*>/i.test(msg.content) ? (
                    <RichTextView
                      html={msg.content}
                      className={`text-sm break-words [overflow-wrap:anywhere] max-w-full [&_*]:text-inherit [&_a]:underline ${isOwn ? 'text-primary-foreground [&_a]:text-primary-foreground' : 'text-foreground [&_a]:text-primary'}`}
                    />
                  ) : (
                    <p className="text-sm break-words [overflow-wrap:anywhere]">
                      {/* Plain-text bodies (older writer) still carry setup/journey
                          links as bare text — make them clickable, and keep mentions. */}
                      {msg.content.split(/(https?:\/\/[^\s]+|@\w[\w\s]*?)(?=\s|$|@)/).map((part, i) =>
                        /^https?:\/\//.test(part) ? (
                          <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="underline break-all">{part}</a>
                        ) : part.startsWith('@') ? (
                          <span key={i} className="font-semibold text-info">{part}</span>
                        ) : (
                          part
                        ),
                      )}
                    </p>
                  )
                )}
                  {msg.attachments && msg.attachments.length > 0 &&
                <div className="space-y-1">{msg.attachments.map((a) => renderAttachment(a, msg.sender_id))}</div>
                }
                  {isOwn && msg.type !== 'internal' && <MessageEmailStatus id={msg.id} />}
                  <div className="grid grid-cols-1 gap-1 sm:flex sm:flex-wrap sm:items-center sm:justify-between mt-1">
                    <p className="text-[10px] opacity-60">{format(new Date(msg.created_at), 'MMM d, h:mm a')}</p>
                    <div className="flex items-center gap-0.5">
                      {REACTION_EMOJIS.map((emoji) => {
                      const msgReactions = reactions[msg.id] || [];
                      const count = msgReactions.filter((r) => r.emoji === emoji).length;
                      const hasReacted = msgReactions.some((r) => r.emoji === emoji && r.user_id === user?.id);
                      return (
                        <button
                          key={emoji}

                          onClick={(e) => {e.stopPropagation();toggleReaction(msg.id, emoji);}} className="text-sm">
                          
                            {emoji}{count > 0 && <span className="ml-0.5">{count}</span>}
                          </button>);

                    })}
                      {canPin &&
                    <button className="text-[10px] px-1 py-0.5 rounded hover:bg-background/30 opacity-50 hover:opacity-100" onClick={() => togglePin(msg)}>
                          <Pin className="w-2.5 h-2.5" />
                        </button>
                    }
                    </div>
                  </div>
                </div>
              </div>);

        })
        }
        <div ref={messagesEndRef} />
      </div>

      <div className="relative min-w-0 shrink-0 p-3 border-t border-border/50 space-y-2">
        {canInternal &&
        <div className="flex items-center gap-2">
            <Switch id="internal" checked={isInternal} onCheckedChange={setIsInternal} className="h-4 w-7" />
            <Label htmlFor="internal" className="text-xs text-muted-foreground flex items-center gap-1">
              <Lock className="w-3 h-3" /> Internal Note
            </Label>
          </div>
        }
        {pendingFiles.length > 0 &&
        <div className="flex flex-wrap gap-1">
            {pendingFiles.map((f, i) =>
          <div key={i} className="flex min-w-0 max-w-full items-center gap-1 bg-muted px-2 py-0.5 rounded text-xs">
                <PendingFilePreview file={f} className="min-w-0 truncate" />
                <button onClick={() => setPendingFiles((prev) => prev.filter((_, j) => j !== i))} className="hover:text-destructive" aria-label={`Remove ${f.name}`}><X className="w-3 h-3" /></button>
              </div>
          )}
          </div>
        }
        {pendingLibraryAttachments.length > 0 &&
          <div className="flex flex-wrap gap-1">
            {pendingLibraryAttachments.map((a, i) => (
              <div key={`${a.url}-${i}`} className="flex min-w-0 max-w-full items-center gap-1 bg-muted px-2 py-0.5 rounded text-xs">
                <SignedLink href={a.storage_path || a.url} className="min-w-0 truncate">{a.name}</SignedLink>
                <button onClick={() => setPendingLibraryAttachments(prev => prev.filter((_, j) => j !== i))} className="hover:text-destructive" aria-label={`Remove ${a.name}`}><X className="w-3 h-3" /></button>
              </div>
            ))}
          </div>
        }
        {/* @Mention dropdown */}
        {showMentions && filteredMentionProfiles.length > 0 &&
        <div className="absolute bottom-full left-0 right-0 bg-popover border border-border rounded-lg shadow-lg mb-1 mx-3 max-h-32 overflow-y-auto z-20">
            {filteredMentionProfiles.map((p) =>
          <button
            key={p.user_id}
            className="w-full text-left px-3 py-1.5 text-sm hover:bg-accent flex items-center gap-2"
            onClick={() => insertMention(p.display_name || (p.user_id || '').slice(0, 8))}>
            
                <AtSign className="w-3 h-3 text-muted-foreground" />
                {p.display_name || (p.user_id || '').slice(0, 8)}
              </button>
          )}
          </div>
        }
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-2 sm:flex">
          <Button variant="ghost" size="icon" className="col-start-1 row-start-2 shrink-0 h-11 w-11 sm:h-9 sm:w-9" aria-label="Upload attachment" title="Upload attachment" onClick={() => fileInputRef.current?.click()}>
            <Paperclip className="w-4 h-4" />
          </Button>
          <Button variant="ghost" size="icon" className="col-start-1 row-start-2 ml-12 sm:ml-0 shrink-0 h-11 w-11 sm:h-9 sm:w-9" aria-label="Pick from Library" title="Pick from Library" onClick={() => setAssetPickerOpen(true)}>
            <Library className="w-4 h-4" />
          </Button>
          <input ref={fileInputRef} type="file" multiple className="hidden" onChange={(e) => {if (e.target.files) setPendingFiles((prev) => [...prev, ...Array.from(e.target.files!)]);e.target.value = '';}} />
          <Input value={newMessage} onChange={(e) => handleMessageInput(e.target.value)} placeholder="Type a message... use @ to mention" className="col-span-2 row-start-1 min-w-0 h-11 text-base sm:h-9 sm:text-sm"
          onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && sendMessage()} />
          <SubmitButton size="icon" className="col-start-2 row-start-2 shrink-0 h-11 w-11 sm:h-9 sm:w-9" aria-label="Send message" title="Send message" busy={sendGuard.busy || uploading} stage={null} busyLabel=" " onClick={() => sendGuard.run(async () => { await sendMessage(); })} disabled={!newMessage.trim() && pendingFiles.length === 0 && pendingLibraryAttachments.length === 0}>
            <Send className="w-4 h-4" />
          </SubmitButton>
        </div>
      </div>

      <FilePreviewModal
        file={chatPreviewFile}
        isOpen={!!chatPreviewFile}
        onClose={() => { setChatPreviewFile(null); setChatPreviewOwner(null); }}
        allowDownload={chatPreviewAccess.canDownload}
        forceWatermarkDownload={chatPreviewAccess.mustWatermark}
      />

      <AssetPickerDialog
        open={assetPickerOpen}
        onClose={() => setAssetPickerOpen(false)}
        multiSelect
        onSelect={(picked) => {
          const attachmentData = picked.map(p => {
            const ref = extractAssetRef(p.url);
            return {
              name: p.name,
              url: p.url,
              asset_id: p.id,
              storage_path: ref?.bucket === 'case-files' ? ref.path : (!/^https?:\/\//i.test(p.url) ? p.url : undefined),
              type: p.type,
              size: p.size || 0,
            };
          });
          // Library choices join the same staged message as local files. Nothing
          // is sent until the user reviews the attachments and presses Send.
          setPendingLibraryAttachments(prev => {
            const seen = new Set(prev.map(a => a.url));
            return [...prev, ...attachmentData.filter(a => !seen.has(a.url))];
          });
          setAssetPickerOpen(false);
        }}
      />
      
    </div>);

}