/**
 * CaseNetwork — full-page relationship map for a single project. Pairs with
 * CaseGraph (CareFlow timeline). Same /case routing family, switchable via
 * the header link.
 */
import { useEffect, useState } from 'react';
import { useParams, Link } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import BackButton from '@/components/BackButton';
import { Button } from '@/components/ui/button';
import { Network as NetworkIcon, ListTree } from 'lucide-react';
import RelationshipNetwork from '@/components/network/RelationshipNetwork';

export default function CaseNetwork() {
  const { patientId } = useParams<{ patientId: string }>();
  const [name, setName] = useState('');

  useEffect(() => {
    if (!patientId) return;
    supabase.from('patients').select('patient_name').eq('id', patientId).maybeSingle()
      .then(({ data }) => setName(data?.patient_name ?? 'Project'));
  }, [patientId]);

  if (!patientId) return null;

  return (
    <div className="p-3 sm:p-5 space-y-4">
      <div className="flex items-center gap-2">
        <BackButton fallback="/graph" />
        <div className="flex-1 min-w-0">
          <div className="inline-flex items-center gap-2 text-xs uppercase tracking-wider text-muted-foreground">
            <NetworkIcon className="h-3.5 w-3.5" /> Relationship map
          </div>
          <h1 className="text-lg sm:text-xl font-semibold truncate">{name}</h1>
        </div>
        <Button asChild variant="outline" size="sm" className="gap-1.5">
          <Link to={`/case/${patientId}`}>
            <ListTree className="h-3.5 w-3.5" /> CareFlow view
          </Link>
        </Button>
      </div>
      <RelationshipNetwork patientId={patientId} />
    </div>
  );
}
