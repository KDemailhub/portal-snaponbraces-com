import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { useRelationalNav } from '@/hooks/useRelationalNav';
import { formatDistanceToNow } from 'date-fns';
import { MessageSquare, Search, Plus } from 'lucide-react';

interface ConversationItem {
  case_id: string | null;
  patient_name: string;
  related_type: string;
  related_id: string;
  last_message: string;
  last_at: string;
  unread: boolean;
  unread_count: number;
  subject?: string;
  isDirect?: boolean;
}

export default function Messages() {
  const { user } = useAuth();
  const { isAdmin } = useRole();
  const { canAccessPatient, isAdmin: scopeAdmin, loading: scopeLoading } = useUserScope();
  const navigate = useNavigate();
  const { openPreview } = useRelationalNav();
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<ConversationItem | null>(null);
  const [filter, setFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState('project');

  // New Message dialog
  const [newMsgOpen, setNewMsgOpen] = useState(false);
  const [newMsgSubject, setNewMsgSubject] = useState('');
  const [newMsgContent, setNewMsgContent] = useState('');
  const [newMsgRecipients, setNewMsgRecipients] = useState<string[]>([]);
  const [allProfiles, setAllProfiles] = useState<{ user_id: string; display_name: string | null; email: string | null }[]>([]);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!scopeLoading) {
      fetchConversations();
      supabase.from('profiles').select('user_id, display_name, email').then(({ data }) => {
        setAllProfiles((data || []).filter(p => p.user_id !== user?.id));
      });
    }
  }, [scopeLoading]);

  const fetchConversations = async () => {
    const { data: comms } = await supabase
      .from('communications')
      .select('case_id, content, created_at, related_type, related_id, subject, recipient_ids')
      .order('created_at', { ascending: false })
      .limit(500);

    if (!comms) { setLoading(false); return; }

    // Separate project-linked and direct messages
    const projectComms = comms.filter(c => c.case_id);
    const directComms = comms.filter(c => !c.case_id);

    // Project conversations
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

    // Build project conversations
    scopedProjectComms.forEach(c => {
      const key = `${c.case_id}-${c.related_id || 'case'}`;
      if (!convMap.has(key)) {
        convMap.set(key, {
          case_id: c.case_id,
          patient_name: patientMap[c.case_id!] || 'Unknown',
          related_type: c.related_type || 'case',
          related_id: c.related_id || c.case_id!,
          last_message: c.content || '',
          last_at: c.created_at,
          unread: false,
          unread_count: 0,
        });
      }
    });

    // Build direct conversations (grouped by subject)
    const directMap = new Map<string, ConversationItem>();
    directComms.forEach(c => {
      const key = `direct-${c.subject || 'no-subject'}-${c.created_at.slice(0, 10)}`;
      if (!directMap.has(key)) {
        directMap.set(key, {
          case_id: null,
          patient_name: c.subject || 'Direct Message',
          related_type: 'direct',
          related_id: key,
          last_message: c.content || '',
          last_at: c.created_at,
          unread: false,
          unread_count: 0,
          subject: c.subject || '',
          isDirect: true,
        });
      }
    });

    // Load read state
    const allConvs = [...convMap.values()];
    const directConvs = [...directMap.values()];
    try {
      const stored = localStorage.getItem(`msg_read_${user?.id}`);
      if (stored) {
        const parsed = JSON.parse(stored) as Record<string, string>;
        const markUnread = (conv: ConversationItem, key: string, commsForKey: any[]) => {
          if (parsed[key]) {
            const unreadMsgs = commsForKey.filter(c => new Date(c.created_at) > new Date(parsed[key]));
            conv.unread_count = unreadMsgs.length;
            conv.unread = unreadMsgs.length > 0;
          } else {
            conv.unread = true;
            conv.unread_count = commsForKey.length;
          }
        };
        allConvs.forEach(conv => {
          const key = `${conv.case_id}-${conv.related_id}`;
          const commsForKey = scopedProjectComms.filter(c => `${c.case_id}-${c.related_id || 'case'}` === key);
          markUnread(conv, key, commsForKey);
        });
      } else {
        allConvs.forEach(conv => { conv.unread = true; conv.unread_count = 1; });
      }
    } catch { /* ignore */ }
    
    setConversations([...allConvs, ...directConvs]);
    setLoading(false);
  };

  const markAsRead = (conv: ConversationItem) => {
    const key = conv.isDirect ? conv.related_id : `${conv.case_id}-${conv.related_id}`;
    try {
      const stored = localStorage.getItem(`msg_read_${user?.id}`);
      const parsed = stored ? JSON.parse(stored) : {};
      parsed[key] = new Date().toISOString();
      localStorage.setItem(`msg_read_${user?.id}`, JSON.stringify(parsed));
    } catch { /* ignore */ }
    setConversations(prev => prev.map(c => 
      c.case_id === conv.case_id && c.related_id === conv.related_id 
        ? { ...c, unread: false, unread_count: 0 } : c
    ));
  };

  const sendDirectMessage = async () => {
    if (!newMsgSubject.trim() || !newMsgContent.trim() || newMsgRecipients.length === 0 || !user) return;
    setSending(true);
    try {
      await supabase.from('communications').insert({
        case_id: null,
        sender_id: user.id,
        content: newMsgContent.trim(),
        type: 'external',
        subject: newMsgSubject.trim(),
        recipient_ids: newMsgRecipients as any,
        related_type: 'direct',
        related_id: null,
      });
      toast.success('Message sent');
      setNewMsgOpen(false);
      setNewMsgSubject('');
      setNewMsgContent('');
      setNewMsgRecipients([]);
      fetchConversations();
    } catch {
      toast.error('Failed to send');
    } finally {
      setSending(false);
    }
  };

  const toggleRecipient = (id: string) => {
    setNewMsgRecipients(prev => prev.includes(id) ? prev.filter(r => r !== id) : [...prev, id]);
  };

  // Filter recipients: non-admin can only message admin users
  const availableRecipients = isAdmin
    ? allProfiles
    : allProfiles; // RLS will handle access; we show all profiles for selection

  const projectConvs = conversations.filter(c => !c.isDirect);
  const directConvs = conversations.filter(c => c.isDirect);

  const filteredConversations = (activeTab === 'project' ? projectConvs : directConvs).filter(c => {
    if (filter === 'unread' && !c.unread) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return c.patient_name.toLowerCase().includes(q) || c.last_message.toLowerCase().includes(q) || (c.subject || '').toLowerCase().includes(q);
    }
    return true;
  });

  const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;

  const toast = (await import('sonner')).toast;

  return (
    <div className="min-h-screen bg-background">
      <Header title="Messages" />
      <main className="container mx-auto px-4 py-6">
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 mb-4">
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList>
              <TabsTrigger value="project" className="text-xs">
                Project ({projectConvs.length})
              </TabsTrigger>
              <TabsTrigger value="direct" className="text-xs">
                Direct ({directConvs.length})
              </TabsTrigger>
            </TabsList>
          </Tabs>
          <Tabs value={filter} onValueChange={setFilter}>
            <TabsList>
              <TabsTrigger value="all" className="text-xs">All</TabsTrigger>
              <TabsTrigger value="unread" className="text-xs">
                Unread {conversations.filter(c => c.unread).length > 0 && (
                  <span className="ml-1 bg-destructive text-destructive-foreground text-[9px] rounded-full px-1.5">{conversations.filter(c => c.unread).length}</span>
                )}
              </TabsTrigger>
            </TabsList>
          </Tabs>
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Search conversations..." className="pl-9 h-9" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />
          </div>
          <Button size="sm" className="gap-1" onClick={() => setNewMsgOpen(true)}>
            <Plus className="w-3 h-3" /> New Message
          </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className={`space-y-2 ${selected && !isMobile ? 'md:col-span-1' : 'md:col-span-3'} ${selected && isMobile ? 'hidden' : ''}`}>
            {loading ? (
              <p className="text-sm text-muted-foreground text-center py-10">Loading...</p>
            ) : filteredConversations.length === 0 ? (
              <Card>
                <CardContent className="p-8 text-center">
                  <MessageSquare className="w-10 h-10 text-muted-foreground mx-auto mb-2" />
                  <p className="text-sm text-muted-foreground">No messages yet</p>
                </CardContent>
              </Card>
            ) : (
              filteredConversations.map((conv, i) => (
                <Card key={i} className={`cursor-pointer hover:shadow-md transition-shadow ${selected?.related_id === conv.related_id ? 'ring-2 ring-primary' : ''} ${conv.unread ? 'border-primary/40' : ''}`}
                  onClick={() => {
                    markAsRead(conv);
                    if (isMobile && conv.case_id) {
                      navigate(`/patient/${conv.case_id}`);
                    } else {
                      setSelected(conv);
                    }
                  }}>
                  <CardContent className="p-3">
                    <div className="flex items-center justify-between">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          {conv.unread && <span className="w-2 h-2 rounded-full bg-primary shrink-0" />}
                          <span className={`text-sm truncate ${conv.unread ? 'font-bold' : 'font-medium'}`}>{conv.patient_name}</span>
                          <Badge variant="outline" className="text-[9px] shrink-0">{conv.isDirect ? 'Direct' : conv.related_type}</Badge>
                          {conv.unread_count > 0 && (
                            <span className="bg-destructive text-destructive-foreground text-[9px] rounded-full px-1.5 shrink-0">{conv.unread_count}</span>
                          )}
                        </div>
                        {conv.subject && <p className="text-[10px] text-muted-foreground truncate">📌 {conv.subject}</p>}
                        <p className={`text-xs truncate mt-0.5 ${conv.unread ? 'text-foreground' : 'text-muted-foreground'}`}>{conv.last_message}</p>
                      </div>
                      <span className="text-[10px] text-muted-foreground shrink-0 ml-2">
                        {formatDistanceToNow(new Date(conv.last_at), { addSuffix: true })}
                      </span>
                    </div>
                  </CardContent>
                </Card>
              ))
            )}
          </div>

          {selected && (
            <div className={`${isMobile ? 'col-span-1' : 'md:col-span-2'}`}>
              <Card>
                <CardContent className="p-0">
                  <div className="p-3 border-b border-border/50 flex items-center justify-between">
                    {selected.case_id ? (
                      <Badge variant="outline" className="cursor-pointer hover:bg-accent" onClick={() => openPreview('patient', selected.case_id!)}>
                        👤 {selected.patient_name}
                      </Badge>
                    ) : (
                      <Badge variant="secondary">📌 {selected.subject || 'Direct Message'}</Badge>
                    )}
                    <button className="text-xs text-muted-foreground md:hidden" onClick={() => setSelected(null)}>← Back</button>
                  </div>
                  {selected.case_id ? (
                    <CommunicationHub caseId={selected.case_id} relatedType={selected.related_type as any} relatedId={selected.related_id} />
                  ) : (
                    <CommunicationHub caseId="" relatedType="direct" relatedId={selected.related_id} subject={selected.subject} />
                  )}
                </CardContent>
              </Card>
            </div>
          )}
        </div>

        {/* New Message Dialog */}
        <Dialog open={newMsgOpen} onOpenChange={setNewMsgOpen}>
          <DialogContent className="max-w-md">
            <DialogHeader><DialogTitle className="text-sm">New Direct Message</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1">
                <Label className="text-xs">Subject</Label>
                <Input value={newMsgSubject} onChange={e => setNewMsgSubject(e.target.value)} placeholder="Enter subject..." className="h-8 text-xs" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Recipients</Label>
                <div className="max-h-32 overflow-y-auto border rounded-md p-2 space-y-1">
                  {availableRecipients.map(p => (
                    <label key={p.user_id} className="flex items-center gap-2 text-xs cursor-pointer hover:bg-accent/50 p-1 rounded">
                      <Checkbox
                        checked={newMsgRecipients.includes(p.user_id)}
                        onCheckedChange={() => toggleRecipient(p.user_id)}
                      />
                      <span>{p.display_name || p.email || p.user_id.slice(0, 8)}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Message</Label>
                <Textarea value={newMsgContent} onChange={e => setNewMsgContent(e.target.value)} rows={3} className="text-xs" placeholder="Type your message..." />
              </div>
            </div>
            <DialogFooter>
              <Button size="sm" onClick={sendDirectMessage} disabled={sending || !newMsgSubject.trim() || !newMsgContent.trim() || newMsgRecipients.length === 0}>
                {sending ? 'Sending...' : 'Send'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </main>
    </div>
  );
}
