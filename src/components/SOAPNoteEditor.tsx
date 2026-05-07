import { useState, useRef } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Save, Mic, Sparkles, Loader2, Play, Pause, Upload } from 'lucide-react';
import ICD10Picker from './ICD10Picker';
import AudioRecorder from './AudioRecorder';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { useEffectiveUser } from '@/hooks/useEffectiveUser';
import { usePermissions } from '@/hooks/usePermissions';

interface SOAPNoteEditorProps {
  patientId: string;
  appointmentId?: string;
  existingNote?: any;
  onSaved?: () => void;
  readOnly?: boolean;
}

export default function SOAPNoteEditor({ patientId, appointmentId, existingNote, onSaved, readOnly }: SOAPNoteEditorProps) {
  const { user } = useAuth();
  const { effectiveUserId } = useEffectiveUser();
  const { can } = usePermissions();
  const canEditNotes = can('clinical', 'edit', 'notes') || can('clinical', 'edit') || can('clinical', 'create');
  const effectiveReadOnly = readOnly || !canEditNotes;
  const [subjective, setSubjective] = useState(existingNote?.subjective || '');
  const [objective, setObjective] = useState(existingNote?.objective || '');
  const [assessment, setAssessment] = useState(existingNote?.assessment || '');
  const [planText, setPlanText] = useState(existingNote?.plan_text || '');
  const [icd10Codes, setIcd10Codes] = useState<string[]>(() => {
    const raw = existingNote?.icd10_codes || [];
    return raw.map((c: any) => typeof c === 'object' && c !== null ? c.code || '' : String(c)).filter(Boolean);
  });
  const [isAiPopulated, setIsAiPopulated] = useState(false);
  const [vitals, setVitals] = useState<any>(existingNote?.vitals || {});
  const [saving, setSaving] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [showRecorder, setShowRecorder] = useState(false);
  const [voiceUrl, setVoiceUrl] = useState(existingNote?.voice_recording_url || '');
  const [audioUploading, setAudioUploading] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const pendingBlobRef = useRef<Blob | null>(null);

  const uploadAudio = async (blob: Blob): Promise<string | null> => {
    setAudioUploading(true);
    try {
      const timestamp = Date.now();
      const path = `clinical-audio/${patientId}/${timestamp}.webm`;
      const { error } = await supabase.storage.from('case-files').upload(path, blob, {
        contentType: 'audio/webm',
        upsert: false,
      });
      if (error) throw error;
      const { data: urlData } = supabase.storage.from('case-files').getPublicUrl(path);
      return urlData.publicUrl;
    } catch (err) {
      console.error('Audio upload error:', err);
      toast.error('Failed to upload audio recording');
      return null;
    } finally {
      setAudioUploading(false);
    }
  };

  const save = async () => {
    if (!user) return;
    setSaving(true);
    const providerId = effectiveUserId || user.id;

    // Upload pending audio blob if exists
    let finalVoiceUrl = voiceUrl;
    if (pendingBlobRef.current) {
      const url = await uploadAudio(pendingBlobRef.current);
      if (url) {
        finalVoiceUrl = url;
        setVoiceUrl(url);
      }
      pendingBlobRef.current = null;
    }

    const payload = {
      patient_id: patientId,
      provider_id: providerId,
      appointment_id: appointmentId || null,
      note_type: 'soap',
      subjective, objective, assessment, plan_text: planText,
      icd10_codes: icd10Codes,
      vitals,
      voice_recording_url: finalVoiceUrl || null,
      ai_generated: isAiPopulated || existingNote?.ai_generated || false,
      updated_at: new Date().toISOString(),
    };
    const { error } = existingNote?.id
      ? await supabase.from('clinical_notes').update(payload).eq('id', existingNote.id)
      : await supabase.from('clinical_notes').insert(payload);
    if (error) toast.error('Failed to save note');
    else { toast.success('Clinical note saved'); onSaved?.(); }
    setSaving(false);
  };

  const aiAnalyze = async () => {
    if (!subjective && !objective) { toast.error('Add subjective or objective findings first'); return; }
    setAiLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('ai-clinical-notes', {
        body: { subjective, objective, assessment, plan_text: planText },
      });
      if (error) throw error;
      if (data?.assessment) setAssessment(data.assessment);
      if (data?.plan_text) setPlanText(data.plan_text);
      if (data?.icd10_codes?.length) {
        const codes = data.icd10_codes.map((c: any) => typeof c === 'object' && c !== null ? c.code || '' : String(c)).filter(Boolean);
        setIcd10Codes(prev => [...new Set([...prev, ...codes])]);
      }
      setIsAiPopulated(true);
      toast.success('AI analysis applied');
    } catch {
      toast.error('AI analysis failed');
    }
    setAiLoading(false);
  };

  const handleRecorded = (blob: Blob, transcription: string) => {
    pendingBlobRef.current = blob;
    // Put transcription into subjective if empty, otherwise append
    if (!subjective.trim()) {
      setSubjective(transcription);
    } else {
      setSubjective(prev => prev + '\n\n' + transcription);
    }
    setShowRecorder(false);
  };

  const handleAIAnalysisFromRecorder = (analysis: any) => {
    if (analysis.subjective) setSubjective(prev => prev ? prev + '\n' + analysis.subjective : analysis.subjective);
    if (analysis.objective) setObjective(prev => prev ? prev + '\n' + analysis.objective : analysis.objective);
    if (analysis.assessment) setAssessment(prev => prev ? prev + '\n' + analysis.assessment : analysis.assessment);
    if (analysis.plan) setPlanText(prev => prev ? prev + '\n' + analysis.plan : analysis.plan);
    if (analysis.icd10_codes?.length) {
      const codes = analysis.icd10_codes.map((c: any) => typeof c === 'object' && c !== null ? c.code || '' : String(c)).filter(Boolean);
      setIcd10Codes(prev => [...new Set([...prev, ...codes])]);
    }
    setIsAiPopulated(true);
    setShowRecorder(false);
    toast.success('AI extracted SOAP fields from recording');
  };

  const togglePlayback = () => {
    if (!audioRef.current) return;
    if (isPlaying) {
      audioRef.current.pause();
    } else {
      audioRef.current.play();
    }
    setIsPlaying(!isPlaying);
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <CardTitle className="text-sm">SOAP Note</CardTitle>
            {existingNote?.ai_generated && (
              <Badge variant="secondary" className="text-[9px] gap-1"><Sparkles className="w-3 h-3" /> AI Transcribed</Badge>
            )}
          </div>
          {!effectiveReadOnly && (
            <div className="flex gap-1">
              <Button size="sm" variant="outline" onClick={() => setShowRecorder(!showRecorder)} className="gap-1 text-xs">
                <Mic className="w-3 h-3" />
                {showRecorder ? 'Hide Recorder' : 'Voice Record'}
              </Button>
              <Button size="sm" variant="outline" onClick={aiAnalyze} disabled={aiLoading} className="gap-1 text-xs">
                {aiLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                AI Analyze
              </Button>
            </div>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Voice Recorder */}
        {showRecorder && !effectiveReadOnly && (
          <AudioRecorder
            onRecorded={handleRecorded}
            onAIAnalysis={handleAIAnalysisFromRecorder}
          />
        )}

        {/* Existing voice recording playback */}
        {voiceUrl && (
          <div className="flex items-center gap-2 p-2 rounded-md bg-muted/50 border">
            <Button size="sm" variant="ghost" onClick={togglePlayback} className="h-7 w-7 p-0">
              {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            </Button>
            <span className="text-xs text-muted-foreground">Voice recording attached</span>
            <audio
              ref={audioRef}
              src={voiceUrl}
              onEnded={() => setIsPlaying(false)}
              className="hidden"
            />
          </div>
        )}

        {/* Pending audio indicator */}
        {pendingBlobRef.current && !voiceUrl && (
          <div className="flex items-center gap-2 p-2 rounded-md bg-primary/5 border border-primary/20">
            <Upload className="w-3 h-3 text-primary" />
            <span className="text-xs text-muted-foreground">Audio recording will be uploaded on save</span>
          </div>
        )}

        {/* Vitals */}
        <div>
          <Label className="text-xs font-medium mb-1 block">Vitals</Label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="space-y-1">
              <Label className="text-[10px] text-muted-foreground">BP (mmHg)</Label>
              <Input className="h-7 text-xs" placeholder="120/80" value={vitals.bp || ''} disabled={effectiveReadOnly}
                onChange={e => setVitals((v: any) => ({ ...v, bp: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-muted-foreground">Pulse</Label>
              <Input className="h-7 text-xs" placeholder="72" value={vitals.pulse || ''} disabled={effectiveReadOnly}
                onChange={e => setVitals((v: any) => ({ ...v, pulse: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-muted-foreground">Temp (°F)</Label>
              <Input className="h-7 text-xs" placeholder="98.6" value={vitals.temp || ''} disabled={effectiveReadOnly}
                onChange={e => setVitals((v: any) => ({ ...v, temp: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-muted-foreground">SpO2 (%)</Label>
              <Input className="h-7 text-xs" placeholder="98" value={vitals.spo2 || ''} disabled={effectiveReadOnly}
                onChange={e => setVitals((v: any) => ({ ...v, spo2: e.target.value }))} />
            </div>
          </div>
        </div>

        <div className="space-y-1">
          <Label className="text-xs font-medium">S — Subjective</Label>
          <Textarea className="text-xs" rows={3} value={subjective} disabled={effectiveReadOnly}
            onChange={e => setSubjective(e.target.value)} placeholder="Patient's complaints, history of present illness..." />
        </div>
        <div className="space-y-1">
          <Label className="text-xs font-medium">O — Objective</Label>
          <Textarea className="text-xs" rows={3} value={objective} disabled={effectiveReadOnly}
            onChange={e => setObjective(e.target.value)} placeholder="Clinical findings, examination results..." />
        </div>
        <div className="space-y-1">
          <Label className="text-xs font-medium">A — Assessment</Label>
          <Textarea className="text-xs" rows={3} value={assessment} disabled={effectiveReadOnly}
            onChange={e => setAssessment(e.target.value)} placeholder="Diagnosis, clinical impression..." />
        </div>
        <div className="space-y-1">
          <Label className="text-xs font-medium">P — Plan</Label>
          <Textarea className="text-xs" rows={3} value={planText} disabled={effectiveReadOnly}
            onChange={e => setPlanText(e.target.value)} placeholder="Treatment plan, medications, follow-up..." />
        </div>

        <div className="space-y-1">
          <Label className="text-xs font-medium">ICD-10 Codes</Label>
          <ICD10Picker selectedCodes={icd10Codes} onCodesChange={setIcd10Codes} readOnly={effectiveReadOnly} />
        </div>

        {!effectiveReadOnly && (
          <div className="flex gap-2 flex-wrap">
            <Button size="sm" onClick={save} disabled={saving || audioUploading}>
              {audioUploading ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Save className="w-3 h-3 mr-1" />}
              {audioUploading ? 'Uploading...' : saving ? 'Saving...' : 'Save Note'}
            </Button>
            {(assessment || icd10Codes.length > 0) && (
              <Button size="sm" variant="outline" onClick={async () => {
                if (!user) return;
                const providerId = effectiveUserId || user.id;
                const { error } = await supabase.from('clinical_findings').insert({
                  patient_id: patientId,
                  provider_id: providerId,
                  finding_description: assessment || null,
                  icd10_codes: icd10Codes,
                  severity: 'moderate',
                  status: 'active',
                  created_by: providerId,
                });
                if (error) toast.error('Failed to save finding');
                else toast.success('Finding saved from SOAP note');
              }}>
                <Sparkles className="w-3 h-3 mr-1" /> Save as Finding
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
