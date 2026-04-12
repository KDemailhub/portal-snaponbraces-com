import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ArrowLeft, Plus, FileText, Sparkles } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import SOAPNoteEditor from '@/components/SOAPNoteEditor';
import { format } from 'date-fns';

export default function ClinicalNotes() {
  const { id: patientId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { isAdmin } = useRole();
  const [notes, setNotes] = useState<any[]>([]);
  const [selectedNote, setSelectedNote] = useState<any>(null);
  const [showNew, setShowNew] = useState(false);
  const [patientName, setPatientName] = useState('');

  useEffect(() => {
    if (patientId) loadNotes();
  }, [patientId]);

  const loadNotes = async () => {
    const { data: patient } = await supabase.from('patients').select('patient_name').eq('id', patientId).single();
    setPatientName(patient?.patient_name || '');

    const { data } = await supabase.from('clinical_notes').select('*')
      .eq('patient_id', patientId).order('created_at', { ascending: false });
    setNotes(data || []);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" onClick={() => navigate(-1)}><ArrowLeft className="w-4 h-4" /></Button>
        <div>
          <h1 className="text-xl font-bold">Clinical Notes</h1>
          <p className="text-sm text-muted-foreground">{patientName}</p>
        </div>
        <div className="ml-auto">
          <Button size="sm" onClick={() => { setSelectedNote(null); setShowNew(true); }} className="gap-1">
            <Plus className="w-3 h-3" /> New SOAP Note
          </Button>
        </div>
      </div>

      {showNew && patientId && (
        <SOAPNoteEditor patientId={patientId} onSaved={() => { setShowNew(false); loadNotes(); }} />
      )}

      {selectedNote && patientId && (
        <SOAPNoteEditor patientId={patientId} existingNote={selectedNote} onSaved={() => { setSelectedNote(null); loadNotes(); }} />
      )}

      {!showNew && !selectedNote && (
        <div className="space-y-2">
          {notes.length === 0 && <Card className="p-8 text-center"><p className="text-muted-foreground text-sm">No clinical notes yet</p></Card>}
          {notes.map(note => (
            <Card key={note.id} className="cursor-pointer hover:shadow-md transition-shadow" onClick={() => setSelectedNote(note)}>
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <FileText className="w-4 h-4 text-primary" />
                    <span className="text-sm font-medium capitalize">{note.note_type} Note</span>
                    {note.ai_generated && <Badge variant="secondary" className="text-[9px] gap-1"><Sparkles className="w-3 h-3" /> AI</Badge>}
                  </div>
                  <span className="text-xs text-muted-foreground">{format(new Date(note.created_at), 'dd/MM/yyyy HH:mm')}</span>
                </div>
                {note.assessment && <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{note.assessment}</p>}
                {note.icd10_codes?.length > 0 && (
                  <div className="flex gap-1 mt-1">{(note.icd10_codes || []).map((c: any, i: number) => { const label = typeof c === 'object' && c !== null ? c.code || '' : String(c); return <Badge key={`${label}-${i}`} variant="outline" className="text-[9px]">{label}</Badge>; })}</div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
