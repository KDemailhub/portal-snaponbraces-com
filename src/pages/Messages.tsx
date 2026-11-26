import { SubmitButton } from '@/components/ui/submit-button';
import { useSubmitGuard } from '@/lib/submit-guard';
import { useState, useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { useEffectiveUser } from '@/hooks/useEffectiveUser';
import { useUserScope } from '@/hooks/useUserScope';
import { useRole } from '@/hooks/useRole';
import { supabase } from '@/integrations/supabase/client';
import Header from '@/components/Header';
import CommunicationHub from '@/components/CommunicationHub';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ExternalInbox } from '@/components/messages/ExternalInbox';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import RichTextEditor from '@/components/RichTextEditor';
import MessageAttachmentsBar from '@/components/messages/MessageAttachmentsBar';
import { MessageAttachment, linkAssetToMessage } from '@/lib/message-attachments';
import { useRelationalNav } from '@/hooks/useRelationalNav';
import RelationalChip from '@/components/RelationalChip';
import { formatDistanceToNow } from 'date-fns';
import { ArrowLeft, MessageSquare, Search, Plus, X, Mail } from 'lucide-react';
import { commKey, getAllReadMap, markRead, subscribeReadChanges } from '@/lib/comm-read-state';
import { sendDirectMessageEmails } from '@/lib/direct-message-email.functions';
import { findOrCreateMessageContact } from '@/lib/message-contact.functions';
import { updateMessageInbox } from '@/lib/message-inbox';



interface ConversationItem {
  messageIds: string[];
  archived?: boolean;
  tags?: string[];
  case_id: string | null;
  patient_name: string;
  related_type: string;
  related_id: string;
  last_message: string;
  last_at: string;
  unread: boolean;
  unread_count: number;
  /** Who wrote the latest message (null for outside email replies). */
  last_sender_id?: string | null;
  subject?: string;
  isDirect?: boolean;
  /** Direct threads: who is on the thread (login name, record name or email). */
  participants?: string[];
}

interface ProfileItem {
  user_id: string;
  display_name: string | null;
  email: string | null;
  badge?: string;
  /** 'entity' = a record with no login (vendor, clinic, doctor, lab, company). */
  kind?: 'login' | 'entity';
}


export default function Messages() {
  const { user } = useAuth();
  const { effectiveUserId } = useEffectiveUser();
  const { isAdmin } = useRole();
  const { canAccessPatient, isAdmin: scopeAdmin, loading: scopeLoading } = useUserScope();
  const { openPreview } = useRelationalNav();
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<ConversationItem | null>(null);
  const [filter, setFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState('project');
  const [inboxOrgs, setInboxOrgs] = useState<{ id: string; name: string; can_manage: boolean }[]>([]);
  const [inboxOrg, setInboxOrg] = useState('');
  const [checkedThreads, setCheckedThreads] = useState<string[]>([]);
  const [tagFilter, setTagFilter] = useState('');
  const [inboxBusy, setInboxBusy] = useState(false);
  const threadKey = (conv: ConversationItem) => `${conv.case_id || 'direct'}:${conv.related_id}`;
  const canManageInbox = inboxOrgs.some(o => o.id === inboxOrg && o.can_manage);
  useEffect(() => {
    supabase.rpc('message_inbox_orgs').then(({ data, error }) => {
      if (error) toast.error('Organisation inboxes could not be loaded');
      else setInboxOrgs(data || []);
    });
  }, [effectiveUserId]);

  // New Message dialog
  const [newMsgOpen, setNewMsgOpen] = useState(false);
  const [newMsgSubject, setNewMsgSubject] = useState('');
  const [newMsgContent, setNewMsgContent] = useState('');
  const [newMsgAttachments, setNewMsgAttachments] = useState<MessageAttachment[]>([]);
  const [newMsgRecipients, setNewMsgRecipients] = useState<ProfileItem[]>([]);
  const [allProfiles, setAllProfiles] = useState<ProfileItem[]>([]);
  const [recipientSearch, setRecipientSearch] = useState('');
  const [showRecipientDropdown, setShowRecipientDropdown] = useState(false);
  const [sending, setSending] = useState(false);
  const [addingTypedEmail, setAddingTypedEmail] = useState(false);

  const sendGuard = useSubmitGuard();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const recipientBoxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!selected || newMsgOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.key === 'Escape' && !target?.closest('input, textarea, [contenteditable="true"], [role="dialog"]')) setSelected(null);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [selected, newMsgOpen]);

  // Close the recipient list on any click outside it (B2).
  useEffect(() => {
    if (!showRecipientDropdown) return;
    const onDocPointerDown = (e: MouseEvent | TouchEvent) => {
      if (!recipientBoxRef.current?.contains(e.target as Node)) setShowRecipientDropdown(false);
    };
    document.addEventListener('mousedown', onDocPointerDown);
    document.addEventListener('touchstart', onDocPointerDown);
    return () => {
      document.removeEventListener('mousedown', onDocPointerDown);
      document.removeEventListener('touchstart', onDocPointerDown);
    };
  }, [showRecipientDropdown]);

  useEffect(() => {
    if (!scopeLoading) {
      fetchConversations();
      loadProfiles();
    }
  }, [scopeLoading, inboxOrg]);

  // Keep the list live: new messages, read changes elsewhere, tab return, and a slow heartbeat.
  const refreshRef = useRef<() => void>(() => {});
  refreshRef.current = () => { if (!scopeLoading) fetchConversations(); };
  useEffect(() => {
    if (scopeLoading || !user) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const soon = () => { if (timer) clearTimeout(timer); timer = setTimeout(() => refreshRef.current(), 600); };
    const channel = supabase
      .channel(`messages-list-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'communications' }, soon)
      .subscribe();
    const unsubRead = subscribeReadChanges(soon);
    const onVisible = () => { if (document.visibilityState === 'visible') soon(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    const beat = setInterval(() => { if (document.visibilityState === 'visible') refreshRef.current(); }, 30000);
    return () => {
      if (timer) clearTimeout(timer);
      clearInterval(beat);
      supabase.removeChannel(channel);
      if (typeof unsubRead === 'function') unsubRead();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [scopeLoading, user?.id, inboxOrg]);

  const loadProfiles = async () => {
    const [{ data: profiles }, { data: assignments }, { data: entities }] = await Promise.all([
      // Recipient picker reads the scoped directory plus reachable platform
      // admins, so a stranded user can always reach someone.
      supabase.rpc('list_message_recipients'),
      supabase.from('user_assignments').select('user_id, assignment_type, assignment_value'),
      // Records with a contact address but no login of their own (vendors,
      // clinics, doctors, labs, companies) are reachable by email too.
      supabase.from('settings_entities')
        .select('id, entity_name, entity_type, contact_person, email, is_vendor')
        .eq('is_deleted', false)
        .not('email', 'is', null),
    ]);
    const assignMap = new Map<string, string>();
    (assignments || []).forEach(a => {
      const existing = assignMap.get(a.user_id);
      const badge = `${a.assignment_type}: ${a.assignment_value}`;
      assignMap.set(a.user_id, existing ? `${existing}, ${badge}` : badge);
    });
    const logins: ProfileItem[] = (profiles || [])
      .filter(p => !!p.user_id && p.user_id !== (effectiveUserId || user?.id))
      .map(p => ({
        user_id: p.user_id,
        display_name: p.display_name,
        email: null,
        badge: p.is_admin ? 'Platform administrator' : (assignMap.get(p.user_id) || ''),
        kind: 'login' as const,
      }));
    const records: ProfileItem[] = (entities || [])
      .filter(e => !!e.email?.trim())
      .map(e => ({
        user_id: e.id,
        display_name: e.entity_name || e.contact_person,
        email: e.email,
        badge: e.is_vendor ? 'Vendor' : (e.entity_type || 'Record'),
        kind: 'entity' as const,
      }));
    setAllProfiles([...logins, ...records]);
  };


  const fetchConversations = async () => {
    // Messages = real conversations only. State-change / event-trigger rows
    // (kanban moves, stage transitions, etc.) live under Notifications, not here.
    const SYSTEM_TYPES = ['state_change', 'event', 'system', 'audit'];
    setLoadError(null);
    const { data: comms, error: commsError } = await supabase
      .from('communications')
      .select('id, case_id, content, created_at, related_type, related_id, subject, recipient_ids, sender_id, type')
      .or('is_deleted.is.null,is_deleted.eq.false')
      .not('type', 'in', `(${SYSTEM_TYPES.join(',')})`)
      .order('created_at', { ascending: false })
      .limit(500);

    if (commsError || !comms) {
      console.error(commsError);
      setLoadError(commsError?.message || 'Conversations could not be read.');
      setLoading(false);
      return;
    }

    let inboxRows: { communication_id: string; archived_at: string | null; tag: string }[] = [];
    if (inboxOrg && comms.length) {
      const { data, error } = await supabase.rpc('message_inbox_list', { _org: inboxOrg, _ids: comms.map(c => c.id) });
      if (error) { setLoadError('This organisation inbox could not be loaded'); setLoading(false); return; }
      inboxRows = data || [];
    }
    const inboxMap = new Map(inboxRows.map(r => [r.communication_id, r]));
    const visibleComms = inboxOrg ? comms.filter(c => inboxMap.has(c.id)) : comms;
    const projectComms = visibleComms.filter(c => c.case_id);
    const directComms = visibleComms.filter(c => !c.case_id);

    const caseIds = [...new Set(projectComms.map(c => c.case_id!))];
    const { data: patients } = caseIds.length > 0
      ? await supabase.from('patients').select('id, patient_name, clinic_name, doctor_name, lab_name, company_name, user_id, primary_user_id, secondary_user_id').in('id', caseIds)
      : { data: [] };

    const scopedPatients = scopeAdmin ? (patients || []) : (patients || []).filter(p => canAccessPatient(p));
    const scopedPatientIds = new Set(scopedPatients.map(p => p.id));
    const patientMap: Record<string, string> = {};
    scopedPatients.forEach(p => { patientMap[p.id] = p.patient_name; });

    const scopedProjectComms = projectComms.filter(c => scopedPatientIds.has(c.case_id!));
    const convMap = new Map<string, ConversationItem>();

    scopedProjectComms.forEach(c => {
      const key = `${c.case_id}-${c.related_id || 'case'}`;
      if (!convMap.has(key)) {
        convMap.set(key, {
          messageIds: [],
          case_id: c.case_id, patient_name: patientMap[c.case_id!] || 'Unknown',
          related_type: c.related_type || 'case', related_id: c.related_id || c.case_id!,
          last_message: c.content || '', last_at: c.created_at, unread: false, unread_count: 0, last_sender_id: c.sender_id,
        });
      }
      convMap.get(key)?.messageIds.push(c.id);
    });

    // Direct threads are identified by their subject — the same value the
    // thread view reads. Adding the date used to split replies into separate
    // conversations and produced an id no stored row could ever match.
    const directKey = (subject: string | null | undefined) => `direct-${subject || 'no-subject'}`;
    const directMap = new Map<string, ConversationItem>();
    // Who is on each direct thread. Logins are stored as plain ids; records and
    // typed addresses are stored as objects carrying their name and email, so
    // the thread can always show who it went to even without a login.
    const loginIds = new Set<string>();
    const threadPeople = new Map<string, Map<string, string>>(); // thread key -> id -> label
    directComms.forEach(c => {
      const key = directKey(c.subject);
      const people = threadPeople.get(key) || new Map<string, string>();
      const entries: unknown[] = Array.isArray(c.recipient_ids) ? [...c.recipient_ids] : [];
      if (c.sender_id) entries.push(c.sender_id);
      for (const raw of entries) {
        if (typeof raw === 'string') { people.set(raw, ''); loginIds.add(raw); continue; }
        const o = raw as { id?: string; name?: string; email?: string };
        if (o?.id) people.set(o.id, o.name || o.email || 'Contact');
      }
      threadPeople.set(key, people);
      if (!directMap.has(key)) {
        directMap.set(key, {
          messageIds: [],
          case_id: null, patient_name: c.subject || 'Direct Message',
          related_type: 'direct', related_id: key,
          last_message: c.content || '', last_at: c.created_at,
          unread: false, unread_count: 0, subject: c.subject || '', isDirect: true, last_sender_id: c.sender_id,
        });
      }
      directMap.get(key)?.messageIds.push(c.id);
    });

    if (loginIds.size > 0) {
      const { data: people } = await supabase
        .from('profiles')
        .select('user_id, display_name, email')
        .in('user_id', [...loginIds]);
      const nameMap = new Map<string, string>();
      (people || []).forEach(p => nameMap.set(p.user_id, p.display_name || p.email || 'User'));
      threadPeople.forEach(map => {
        map.forEach((label, id) => { if (!label) map.set(id, nameMap.get(id) || 'User'); });
      });
    }
    directMap.forEach((conv, key) => {
      const labels = [...(threadPeople.get(key)?.values() || [])].filter(Boolean);
      conv.participants = [...new Set(labels)];
    });

    const allConvs = [...convMap.values()];
    const directConvsList = [...directMap.values()];
    // Unified read-state: build a per-conversation key and compare timestamps.
    if (user) {
      const readMap = getAllReadMap(user.id);
      const tally = (conv: ConversationItem, comms: typeof scopedProjectComms) => {
        const key = commKey({
          isDirect: !!conv.isDirect,
          caseId: conv.case_id,
          relatedType: conv.related_type,
          relatedId: conv.related_id,
        });
        const readAt = readMap[key];
        // Your own messages are never "unread" for you.
        const fromOthers = comms.filter(c => c.sender_id !== user.id);
        const unreadMsgs = readAt
          ? fromOthers.filter(c => new Date(c.created_at) > new Date(readAt))
          : fromOthers;
        conv.unread = unreadMsgs.length > 0;
        conv.unread_count = unreadMsgs.length;
      };
      allConvs.forEach(conv => {
        const k = `${conv.case_id}-${conv.related_id || 'case'}`;
        tally(conv, scopedProjectComms.filter(c => `${c.case_id}-${c.related_id || 'case'}` === k));
      });
      directConvsList.forEach(conv => {
        tally(conv, directComms.filter(c => directKey(c.subject) === conv.related_id));
      });
    }

    const result = [...allConvs, ...directConvsList];
    result.forEach(conv => {
      conv.archived = conv.messageIds.every(id => !!inboxMap.get(id)?.archived_at);
      conv.tags = [...new Set(conv.messageIds.map(id => inboxMap.get(id)?.tag || '').filter(Boolean))];
    });
    setConversations(result);
    setLoading(false);
  };

  const manageInbox = async (action: 'archive' | 'restore' | 'tag', tag = '', targets = checkedThreads) => {
    if (!inboxOrg || !canManageInbox || inboxBusy) return;
    const ids = [...new Set(conversations.filter(c => targets.includes(threadKey(c))).flatMap(c => c.messageIds))];
    if (!ids.length) return;
    if (action === 'archive' && !window.confirm('Archive these conversations for this organisation? Message history will remain available.')) return;
    setInboxBusy(true);
    try {
      await updateMessageInbox(inboxOrg, ids, action, tag);
      setCheckedThreads([]); setSelected(null);
      await fetchConversations();
      toast.success(action === 'archive' ? 'Conversations archived' : action === 'restore' ? 'Conversations restored' : 'Tags updated');
    } catch { toast.error('Inbox changes could not be saved'); }
    finally { setInboxBusy(false); }
  };

  const markAsRead = (conv: ConversationItem) => {
    if (!user) return;
    const key = commKey({
      isDirect: !!conv.isDirect,
      caseId: conv.case_id,
      relatedType: conv.related_type,
      relatedId: conv.related_id,
    });
    markRead(user.id, key);
    setConversations(prev => prev.map(c =>
      c.case_id === conv.case_id && c.related_id === conv.related_id
        ? { ...c, unread: false, unread_count: 0 } : c
    ));
  };

  const sendDirectMessage = async () => {
    const plain = newMsgContent.replace(/<[^>]*>/g, '').trim();
    if (!newMsgSubject.trim() || (!plain && newMsgAttachments.length === 0) || newMsgRecipients.length === 0 || !user) return;
    setSending(true);
    try {
      const { data: inserted } = await supabase.from('communications').insert({
        case_id: null, sender_id: user.id, content: newMsgContent.trim(),
        type: 'external', subject: newMsgSubject.trim(),
        // Logins are stored as plain ids; records without a login are stored
        // as an object so their contact address can be resolved at send time.
        recipient_ids: newMsgRecipients.map(r =>
          r.kind === 'entity' ? { kind: 'entity', id: r.user_id, name: r.display_name, email: r.email } : r.user_id
        ) as any,
        related_type: 'direct', related_id: null,
        attachments: newMsgAttachments as any,
      }).select('id').single();
      if (inserted?.id) {
        await Promise.all(newMsgAttachments.map(a => linkAssetToMessage(a.asset_id, inserted.id)));
        try {
          const res = await sendDirectMessageEmails({ data: { communicationId: inserted.id } });
          if (res?.not_configured) toast.info('Message sent in the app. Email delivery is not set up yet.');
          else if (res && res.skipped_no_email > 0) toast.info(`${res.skipped_no_email} recipient(s) have no email address on file.`);
        } catch {
          toast.info('Message sent in the app, but the email copy could not be sent.');
        }
      }
      toast.success('Message sent');
      setNewMsgOpen(false); setNewMsgSubject(''); setNewMsgContent('');
      setNewMsgRecipients([]); setRecipientSearch(''); setNewMsgAttachments([]);
      fetchConversations();
    } catch { toast.error('Failed to send'); }

    finally { setSending(false); }
  };

  const addRecipient = (profile: ProfileItem) => {
    if (!newMsgRecipients.find(r => r.user_id === profile.user_id)) {
      setNewMsgRecipients(prev => [...prev, profile]);
    }
    setRecipientSearch('');
    // Stay closed after picking. Re-focusing the search re-opened the list
    // through its own focus handler and covered the message box.
    setShowRecipientDropdown(false);
    searchInputRef.current?.blur();
  };

  const removeRecipient = (userId: string) => {
    setNewMsgRecipients(prev => prev.filter(r => r.user_id !== userId));
  };

  const filteredProfiles = allProfiles.filter(p => {
    if (newMsgRecipients.find(r => r.user_id === p.user_id)) return false;
    if (!recipientSearch) return true;
    const q = recipientSearch.toLowerCase();
    return (p.display_name?.toLowerCase().includes(q) || p.email?.toLowerCase().includes(q) || p.badge?.toLowerCase().includes(q));
  });

  // An address typed in full that matches nobody on file. Only administrators
  // may message it; doing so files it as a reusable contact record.
  const typedEmail = recipientSearch.trim().toLowerCase();
  const typedEmailIsValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(typedEmail);
  const typedEmailIsNew = typedEmailIsValid
    && !allProfiles.some(p => p.email?.toLowerCase() === typedEmail)
    && !newMsgRecipients.some(r => r.email?.toLowerCase() === typedEmail);
  const canOfferTypedEmail = isAdmin && typedEmailIsNew;

  const addTypedEmailRecipient = async () => {
    setAddingTypedEmail(true);
    try {
      const rec = await findOrCreateMessageContact({ data: { email: typedEmail, name: '' } });
      const id = String((rec as Record<string, unknown>)?.id || '');
      if (!id) throw new Error('no id');
      addRecipient({
        user_id: id,
        display_name: String((rec as Record<string, unknown>)?.contact_person || '') || typedEmail,
        email: typedEmail,
        badge: 'contact',
        kind: 'entity',
      });
      if ((rec as Record<string, unknown>)?.created) {
        toast.success('Address saved as a contact and added');
        loadProfiles();
      }
    } catch {
      toast.error('That address could not be added.');
    } finally {
      setAddingTypedEmail(false);
    }
  };


  const projectConvs = conversations.filter(c => !c.isDirect);
  const directConvs = conversations.filter(c => c.isDirect);

  const filteredConversations = (activeTab === 'project' ? projectConvs : directConvs).filter(c => {
    if (inboxOrg && (filter === 'archived' ? !c.archived : c.archived)) return false;
    if (tagFilter && !c.tags?.includes(tagFilter)) return false;
    if (filter === 'unread' && !c.unread) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return c.patient_name.toLowerCase().includes(q) || c.last_message.toLowerCase().includes(q) || (c.subject || '').toLowerCase().includes(q);
    }
    return true;
  });

  return (
    <div className="min-h-screen bg-background">
      <Header title="Messages" />
      <main className="container min-w-0 mx-auto px-4 pt-6 pb-[calc(7rem+env(safe-area-inset-bottom))] md:pb-6">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 mb-4 sm:flex sm:flex-wrap">
          <Tabs className="col-span-2 min-w-0 sm:shrink-0" value={activeTab} onValueChange={value => { setActiveTab(value); setSelected(null); }}>
            <TabsList className="w-full sm:w-auto">
              <TabsTrigger value="project" className="text-xs">Project ({projectConvs.length})</TabsTrigger>
              <TabsTrigger value="direct" className="text-xs">Direct ({directConvs.length})</TabsTrigger>
              {isAdmin && <TabsTrigger value="external" className="text-xs">Website</TabsTrigger>}
            </TabsList>
          </Tabs>
          <Tabs className="col-span-2 min-w-0 sm:shrink-0" value={filter} onValueChange={setFilter}>
            <TabsList>
              <TabsTrigger value="all" className="text-xs">All</TabsTrigger>
              {inboxOrg && <TabsTrigger value="archived" className="text-xs">Archived</TabsTrigger>}
              <TabsTrigger value="unread" className="text-xs">
                Unread {conversations.filter(c => c.unread).length > 0 && (
                  <span className="ml-1 bg-destructive text-destructive-foreground text-[9px] rounded-full px-1.5">{conversations.filter(c => c.unread).length}</span>
                )}
              </TabsTrigger>
            </TabsList>
          </Tabs>
          <div className="relative min-w-0 sm:flex-1 sm:max-w-sm">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Search conversations..." className="pl-9 h-9" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />
          </div>
          <Button size="sm" className="min-h-11 shrink-0 gap-1 sm:min-h-9" onClick={() => setNewMsgOpen(true)}>
            <Plus className="w-3 h-3" /> New Message
          </Button>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2 mb-4 [&>button]:max-w-full [&>button]:whitespace-normal [&>button]:h-auto [&>button]:min-h-11 [&>button]:py-2">
          <SearchableSelect aria-label="Organisation inbox" className="w-full sm:w-64" value={inboxOrg || 'all'} onValueChange={value => { setInboxOrg(value === 'all' ? '' : value); setCheckedThreads([]); setSelected(null); setFilter('all'); }} options={[{ value: 'all', label: 'All accessible messages' }, ...inboxOrgs.map(o => ({ value: o.id, label: o.name }))]} />
          {inboxOrg && <Select value={tagFilter || 'all'} onValueChange={value => setTagFilter(value === 'all' ? '' : value)}>
            <SelectTrigger aria-label="Filter message tags" className="w-40"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="all">All tags</SelectItem>{['Clinical','Logistics','Billing','Urgent'].map(tag => <SelectItem key={tag} value={tag}>{tag}</SelectItem>)}</SelectContent>
          </Select>}
          {canManageInbox && <>
            <Button variant="outline" size="sm" onClick={() => setCheckedThreads(filteredConversations.map(threadKey))}>Select all</Button>
            <Button variant="outline" size="sm" disabled={!checkedThreads.length || inboxBusy} onClick={() => void manageInbox(filter === 'archived' ? 'restore' : 'archive')}>{filter === 'archived' ? 'Restore selected' : 'Archive selected'} ({checkedThreads.length})</Button>
            <Select value="" disabled={!checkedThreads.length || inboxBusy} onValueChange={value => void manageInbox('tag', value)}>
              <SelectTrigger aria-label="Tag selected conversations" className="w-40"><SelectValue placeholder="Tag selected" /></SelectTrigger>
              <SelectContent>{['Clinical','Logistics','Billing','Urgent'].map(tag => <SelectItem key={tag} value={tag}>{tag}</SelectItem>)}</SelectContent>
            </Select>
            <Button variant="ghost" size="sm" disabled={inboxBusy} onClick={() => void manageInbox('archive', '', directConvs.filter(c => !c.archived && Date.now() - new Date(c.last_at).getTime() > 90 * 86400000).map(threadKey))}>Archive direct threads older than 90 days</Button>
          </>}
        </div>

        {activeTab === 'external' && <ExternalInbox onReply={(email, subject) => { setRecipientSearch(email); setNewMsgSubject(subject.startsWith('Re:') ? subject : `Re: ${subject}`); setNewMsgOpen(true); }} />}
        <div className={`grid min-w-0 grid-cols-1 md:grid-cols-3 md:grid-rows-[minmax(0,1fr)] gap-4 md:h-[calc(100dvh-14rem)] md:min-h-[28rem] md:overflow-hidden ${activeTab === 'external' ? 'hidden' : ''}`}>
          <div className={`min-w-0 md:min-h-0 md:h-full space-y-2 md:overflow-y-auto md:overscroll-contain md:pr-1 ${selected ? 'hidden md:block md:col-span-1' : 'md:col-span-3'}`}>
            {loading ? (
              <p className="text-sm text-muted-foreground text-center py-10">Loading...</p>
            ) : loadError ? (
              <Card><CardContent className="p-8 text-center space-y-2">
                <p className="text-sm font-medium text-destructive">Couldn't load your conversations.</p>
                <p className="text-xs text-muted-foreground">Your messages are safe — they just did not load. Please try again.</p>
                <Button size="sm" variant="outline" onClick={() => { setLoading(true); fetchConversations(); }}>Try again</Button>
              </CardContent></Card>
            ) : filteredConversations.length === 0 ? (
              <Card><CardContent className="p-8 text-center">
                <MessageSquare className="w-10 h-10 text-muted-foreground mx-auto mb-2" />
                <p className="text-sm text-muted-foreground">No messages yet</p>
              </CardContent></Card>
            ) : (
              filteredConversations.map((conv, i) => (
                <Card key={i} className={`cursor-pointer hover:shadow-md transition-shadow ${selected?.related_id === conv.related_id ? 'ring-2 ring-primary' : ''} ${conv.unread ? 'border-primary/40' : ''}`}
                  onClick={() => { markAsRead(conv); setSelected(current => current?.case_id === conv.case_id && current?.related_id === conv.related_id ? null : conv); }}>
                  <CardContent className="p-3">
                    {canManageInbox && <div className="mb-2" onClick={e => e.stopPropagation()}>
                      <Checkbox aria-label={`Select ${conv.patient_name}`} checked={checkedThreads.includes(threadKey(conv))} onCheckedChange={value => setCheckedThreads(prev => value ? [...new Set([...prev, threadKey(conv)])] : prev.filter(k => k !== threadKey(conv)))} />
                    </div>}
                    {conv.tags?.map(tag => <Badge key={tag} variant="secondary" className="mr-1 mb-1">{tag}</Badge>)}
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                                                    <span className={`text-sm truncate ${conv.unread ? 'font-bold' : 'font-medium'}`}>{conv.patient_name}</span>
                          <Badge variant="outline" className="text-[9px] shrink-0">{conv.isDirect ? 'Direct' : conv.related_type}</Badge>
                          {conv.unread_count > 0 && <Badge className="shrink-0 gap-1 text-[10px] px-1.5 py-0"><Mail className="h-3 w-3" />{conv.unread_count === 1 ? 'New message' : `${conv.unread_count} new`}</Badge>}
                        </div>
                        {conv.subject && !conv.isDirect && <p className="text-[10px] text-muted-foreground truncate">{conv.subject}</p>}
                        {conv.isDirect && (conv.participants?.length ?? 0) > 0 && (
                          <div className="flex flex-wrap gap-1 mt-0.5">
                            {conv.participants?.slice(0, 3).map(p => (
                              <Badge key={p} variant="secondary" className="max-w-full whitespace-normal [overflow-wrap:anywhere] text-[9px] font-normal">{p}</Badge>
                            ))}
                            {(conv.participants?.length ?? 0) > 3 && (
                              <Badge variant="outline" className="text-[9px] font-normal">+{(conv.participants?.length ?? 0) - 3}</Badge>
                            )}
                          </div>
                        )}
                        <p className={`text-xs truncate mt-0.5 ${conv.unread ? 'text-foreground' : 'text-muted-foreground'}`}><span className="font-semibold">{conv.last_sender_id === user?.id ? 'You: ' : 'Reply: '}</span>{conv.last_message.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()}</p>
                      </div>
                      <span className="max-w-20 text-right text-[10px] text-muted-foreground shrink-0">
                        {formatDistanceToNow(new Date(conv.last_at), { addSuffix: true })}
                      </span>
                    </div>
                  </CardContent>
                </Card>
              ))
            )}
          </div>

          {selected && (
            <div className="min-w-0 md:col-span-2 md:min-h-0 md:h-full">
              <Card className="flex h-[calc(100dvh-13rem)] min-h-[24rem] flex-col overflow-hidden md:h-full md:min-h-0"><CardContent className="flex min-h-0 flex-1 flex-col p-0">
                <div className="shrink-0 p-3 border-b border-border/50 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 sm:flex sm:flex-wrap">
                  <Button size="sm" variant="ghost" className="shrink-0 gap-1" onClick={() => setSelected(null)}>
                    <ArrowLeft className="h-4 w-4" /> All conversations
                  </Button>
                  {selected.case_id ? (
                    <RelationalChip
                      type="patient"
                      id={selected.case_id}
                      label={selected.patient_name}
                    />
                  ) : (
                    <div className="col-span-2 row-start-2 flex flex-wrap items-center gap-1 min-w-0 sm:flex-1">
                      <Badge variant="secondary" className="max-w-full whitespace-normal [overflow-wrap:anywhere]">{selected.subject || 'Direct Message'}</Badge>
                      {(selected.participants || []).map(p => (
                        <Badge key={p} variant="outline" className="max-w-full whitespace-normal [overflow-wrap:anywhere] text-[10px] font-normal">{p}</Badge>
                      ))}
                    </div>
                  )}
                  <Button size="icon" variant="ghost" className="col-start-2 row-start-1 ml-auto shrink-0" aria-label="Close conversation" title="Close conversation" onClick={() => setSelected(null)}>
                    <X className="h-4 w-4" />
                  </Button>
                </div>
                {selected.case_id ? (
                  <CommunicationHub caseId={selected.case_id} relatedType={selected.related_type as any} relatedId={selected.related_id} fill />
                ) : (
                  <CommunicationHub caseId="" relatedType="direct" relatedId={selected.related_id} subject={selected.subject} fill />
                )}
              </CardContent></Card>
            </div>
          )}
        </div>

        {/* New Message Dialog with Live Search */}
        <Dialog open={newMsgOpen} onOpenChange={setNewMsgOpen}>
          <DialogContent className="max-w-md max-h-[85dvh] overflow-y-auto">
            <DialogHeader><DialogTitle className="text-sm">New Direct Message</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1">
                <Label className="text-xs">Subject</Label>
                <Input value={newMsgSubject} onChange={e => setNewMsgSubject(e.target.value)} onFocus={() => setShowRecipientDropdown(false)} placeholder="Enter subject..." className="h-8 text-xs" />
              </div>
              <div className="space-y-1" ref={recipientBoxRef}>
                <Label className="text-xs">Recipients</Label>
                {/* Selected chips */}
                {newMsgRecipients.length > 0 && (
                  <div className="flex flex-wrap gap-1 mb-1">
                    {newMsgRecipients.map(r => (
                      <Badge key={r.user_id} variant="secondary" className="min-w-0 max-w-full gap-1 pr-1 text-xs">
                        <span className="min-w-0 truncate">{r.display_name || r.email || r.user_id.slice(0, 8)}</span>
                        <button onClick={() => removeRecipient(r.user_id)} className="hover:text-destructive ml-0.5">
                          <X className="w-3 h-3" />
                        </button>
                      </Badge>
                    ))}
                  </div>
                )}
                {/* Search input */}
                <div className="relative">
                  <Input
                    ref={searchInputRef}
                    value={recipientSearch}
                    onChange={e => { setRecipientSearch(e.target.value); setShowRecipientDropdown(true); }}
                    onFocus={() => setShowRecipientDropdown(true)}
                    onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setShowRecipientDropdown(false); } }}
                    placeholder="Search by name, email, company..."
                    className="h-8 text-xs"
                  />
                  {showRecipientDropdown && (filteredProfiles.length > 0 || canOfferTypedEmail) && (
                    <div className="absolute z-50 w-full mt-1 bg-popover border border-border rounded-md shadow-lg max-h-40 overflow-y-auto">
                      {canOfferTypedEmail && (
                        <button
                          type="button"
                          className="w-full text-left px-3 py-2 hover:bg-accent/50 text-xs border-b border-border"
                          disabled={addingTypedEmail}
                          onClick={() => { void addTypedEmailRecipient(); }}
                        >
                          <div className="font-medium truncate">Send to {typedEmail}</div>
                          <div className="text-muted-foreground text-[10px]">
                            {addingTypedEmail ? 'Adding…' : 'Not on file yet — will be saved as a contact'}
                          </div>
                        </button>
                      )}
                      {filteredProfiles.map(p => (
                        <button
                          key={p.user_id}
                          type="button"
                          className="w-full text-left px-3 py-2 hover:bg-accent/50 text-xs flex items-center justify-between gap-2"
                          onClick={() => addRecipient(p)}
                        >
                          <div className="min-w-0">
                            <div className="font-medium truncate">{p.display_name || p.email || p.user_id.slice(0, 8)}</div>
                            {p.email && <div className="text-muted-foreground text-[10px] truncate">{p.email}</div>}
                          </div>
                          {p.badge && <Badge variant="outline" className="text-[9px] shrink-0 capitalize">{p.badge}</Badge>}
                        </button>
                      ))}
                    </div>
                  )}

                </div>
              </div>
              <div className="space-y-1" onFocusCapture={() => setShowRecipientDropdown(false)} onMouseDown={() => setShowRecipientDropdown(false)}>
                <Label className="text-xs">Message</Label>
                <RichTextEditor value={newMsgContent} onChange={setNewMsgContent} minHeight="90px" placeholder="Type your message..." />
              </div>
              <MessageAttachmentsBar caseId={null} tags={['direct']} value={newMsgAttachments} onChange={setNewMsgAttachments} disabled={sending} />
            </div>
            <DialogFooter>
              <SubmitButton size="sm" busy={sendGuard.busy || sending} stage={sendGuard.stage} onClick={() => sendGuard.run(async (setStage) => { setStage('Sending message…'); await sendDirectMessage(); })} disabled={ !newMsgSubject.trim() || (!newMsgContent.replace(/<[^>]*>/g, '').trim() && newMsgAttachments.length === 0) || newMsgRecipients.length === 0}>
                Send
              </SubmitButton>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </main>
    </div>
  );
}
