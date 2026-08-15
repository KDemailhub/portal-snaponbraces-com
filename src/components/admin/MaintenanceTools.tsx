/**
 * MaintenanceTools — admin-only one-shot maintenance utilities.
 *
 * Used from /admin/data-quality. Currently surfaces two tools:
 *   • Legacy @dummy.local cleanup (cleanup-legacy-dummy-users)
 *   • Asset dedup backfill (asset-dedup-backfill)
 *
 * Both tools support a dry-run preview before the destructive action.
 */
import { useState } from 'react';
import { cleanupLegacyDummyUsers } from '@/lib/cleanup-legacy-dummy-users.functions';
import { assetDedupBackfill } from '@/lib/asset-dedup-backfill.functions';
import { runTestWorld } from '@/lib/test-world.functions';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Loader2, UserMinus, Layers, FlaskConical } from 'lucide-react';
import { toast } from 'sonner';

type AnyResult = Record<string, unknown> | null;

export default function MaintenanceTools() {
  return (
    <div className="mt-8 space-y-4">
      <div>
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Maintenance Tools</h2>
        <p className="text-xs text-muted-foreground mt-1">
          One-shot admin utilities. Always run with <span className="font-medium">Preview</span> first to inspect what will change.
        </p>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <LegacyDummyCleanupCard />
        <AssetDedupBackfillCard />
        <TestWorldCard />
      </div>
    </div>
  );
}

function TestWorldCard() {
  const [loading, setLoading] = useState<'seed' | 'remove' | null>(null);
  const [result, setResult] = useState<AnyResult>(null);

  const invoke = async (action: 'seed' | 'remove') => {
    if (action === 'remove' && !confirm('This deletes every ZZ TEST / TEST-nnn record and every *.test@inkd-test.local login. Continue?')) return;
    setLoading(action);
    try {
      const data = await runTestWorld({ data: { action } });
      setResult(data as AnyResult);
      toast.success(action === 'seed' ? 'Test world seeded' : 'Test world removed');
    } catch (e) {
      toast.error((e as Error).message || 'Failed');
    } finally {
      setLoading(null);
    }
  };

  return (
    <Card className="p-4">
      <div className="flex items-start gap-3 mb-3">
        <FlaskConical className="h-5 w-5 text-foreground/70 mt-0.5" />
        <div>
          <h3 className="text-sm font-semibold">Test world (sandbox dataset)</h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Creates two clearly-labelled test organisations, 14 role logins, 8 test projects and one linked record in every
            module. Everything is prefixed <code>ZZ TEST</code> / <code>TEST-</code>, seeding is idempotent, and Remove
            deletes all of it. Shared password: <code>TestWorld@2026!</code>
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => invoke('seed')} disabled={!!loading}>
          {loading === 'seed' && <Loader2 className="w-3 h-3 mr-1 animate-spin" />} Seed / re-seed
        </Button>
        <Button size="sm" variant="destructive" onClick={() => invoke('remove')} disabled={!!loading}>
          {loading === 'remove' && <Loader2 className="w-3 h-3 mr-1 animate-spin" />} Remove test world
        </Button>
      </div>
      {result && (
        <pre className="mt-3 max-h-64 overflow-auto rounded bg-muted p-2 text-[11px] leading-relaxed">
          {JSON.stringify(result, null, 2)}
        </pre>
      )}
    </Card>
  );
}

function LegacyDummyCleanupCard() {
  const [loading, setLoading] = useState<'dry' | 'run' | null>(null);
  const [result, setResult] = useState<AnyResult>(null);

  const invoke = async (dryRun: boolean) => {
    if (!dryRun && !confirm('This will permanently delete all @dummy.local accounts. Continue?')) return;
    setLoading(dryRun ? 'dry' : 'run');
    try {
      const data = await cleanupLegacyDummyUsers({ data: { dry_run: dryRun } });
      setResult(data);
      toast.success(dryRun ? 'Preview complete' : 'Cleanup complete');
    } catch (e) {
      toast.error((e as Error).message || 'Failed');
    } finally {
      setLoading(null);
    }
  };

  return (
    <Card className="p-4">
      <div className="flex items-start gap-3 mb-3">
        <UserMinus className="h-5 w-5 text-foreground/70 mt-0.5" />
        <div>
          <h3 className="text-sm font-semibold">Legacy dummy account cleanup</h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Snapshots invoices/receipts/expenses owned by every <code>@dummy.local</code> account into archives, then deletes those auth users.
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => invoke(true)} disabled={!!loading}>
          {loading === 'dry' && <Loader2 className="w-3 h-3 mr-1 animate-spin" />} Preview
        </Button>
        <Button size="sm" variant="destructive" onClick={() => invoke(false)} disabled={!!loading}>
          {loading === 'run' && <Loader2 className="w-3 h-3 mr-1 animate-spin" />} Run cleanup
        </Button>
      </div>
      {result ? (
        <pre className="mt-3 text-[10px] bg-muted/40 rounded p-2 overflow-auto max-h-64">
          {JSON.stringify(result, null, 2)}
        </pre>
      ) : null}
    </Card>
  );
}

function AssetDedupBackfillCard() {
  const [loading, setLoading] = useState<'dry' | 'run' | null>(null);
  const [result, setResult] = useState<AnyResult>(null);

  const invoke = async (dryRun: boolean) => {
    setLoading(dryRun ? 'dry' : 'run');
    try {
      const data = await assetDedupBackfill({ data: { dry_run: dryRun, limit: 200 } });
      setResult(data);
      toast.success(dryRun ? 'Preview complete' : 'Batch complete — re-run until "done": true');
    } catch (e) {
      toast.error((e as Error).message || 'Failed');
    } finally {
      setLoading(null);
    }
  };

  return (
    <Card className="p-4">
      <div className="flex items-start gap-3 mb-3">
        <Layers className="h-5 w-5 text-foreground/70 mt-0.5" />
        <div>
          <h3 className="text-sm font-semibold">Asset dedup backfill</h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Hashes legacy uploads, repoints links to the canonical row, and soft-deletes duplicates. Processes 200 assets per call; re-run until <code>done: true</code>.
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => invoke(true)} disabled={!!loading}>
          {loading === 'dry' && <Loader2 className="w-3 h-3 mr-1 animate-spin" />} Preview
        </Button>
        <Button size="sm" onClick={() => invoke(false)} disabled={!!loading}>
          {loading === 'run' && <Loader2 className="w-3 h-3 mr-1 animate-spin" />} Run batch
        </Button>
      </div>
      {result ? (
        <pre className="mt-3 text-[10px] bg-muted/40 rounded p-2 overflow-auto max-h-64">
          {JSON.stringify(result, null, 2)}
        </pre>
      ) : null}
    </Card>
  );
}