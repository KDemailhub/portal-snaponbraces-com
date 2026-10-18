import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CheckCircle2, XCircle, RefreshCw, Loader2, AlertTriangle } from "lucide-react";
import { format } from "date-fns";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { supabase } from "@/integrations/supabase/client";
import { healthCheck } from "@/lib/health-check.functions";
import AccessCoveragePanel from "@/components/access/AccessCoveragePanel";
import TestDataReviewPanel from "@/components/access/TestDataReviewPanel";

type WiringReport = {
  unmappedEvents: string[];
  pendingEmails: number;
  dlqEmails: number;
  stalePending: number;
  emailsDisabledRecently: boolean;
  lastDisabledAt: string | null;
};

type Check = { name: string; ok: boolean; ms: number; detail?: string };
type HealthResponse = {
  status: "healthy" | "degraded";
  checked_at: string;
  total_ms: number;
  checks: Check[];
};

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;
const ANON_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;

export default function AdminHealth() {
  useDocumentTitle("System Health");
  const [data, setData] = useState<HealthResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wiring, setWiring] = useState<WiringReport | null>(null);

  const loadWiring = async () => {
    try {
      const [{ data: events }, { data: templates }, { data: emails }] = await Promise.all([
        supabase.from("domain_events").select("event_type").limit(1000),
        supabase.from("notification_templates").select("event_type"),
        supabase.from("email_send_log").select("status, created_at, error_message").gte(
          "created_at",
          new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString(),
        ),
      ]);
      const tplSet = new Set((templates ?? []).map((t: any) => t.event_type));
      const eventTypes = Array.from(new Set((events ?? []).map((e: any) => e.event_type)));
      const unmapped = eventTypes.filter((et) => !tplSet.has(et)).sort();
      const pending = (emails ?? []).filter((e: any) => e.status === "pending").length;
      const dlq = (emails ?? []).filter((e: any) => e.status === "dlq").length;
      const stale = (emails ?? []).filter((e: any) =>
        e.status === "pending" &&
        Date.now() - new Date(e.created_at).getTime() > 30 * 60 * 1000
      ).length;
      // Detect "Emails disabled for this project" failures in the last 24h —
      // surfaces when the project-level email toggle is off so an admin can
      // re-enable it immediately. The toggle is project-scoped, not workspace-scoped.
      const cutoff = Date.now() - 24 * 60 * 60 * 1000;
      const disabledRows = (emails ?? []).filter((e: any) =>
        e.status === "dlq" &&
        typeof e.error_message === "string" &&
        e.error_message.toLowerCase().includes("emails disabled") &&
        new Date(e.created_at).getTime() > cutoff
      );
      const lastDisabled = disabledRows
        .map((r: any) => r.created_at)
        .sort()
        .pop() ?? null;
      setWiring({
        unmappedEvents: unmapped,
        pendingEmails: pending,
        dlqEmails: dlq,
        stalePending: stale,
        emailsDisabledRecently: disabledRows.length > 0,
        lastDisabledAt: lastDisabled,
      });
    } catch (e) {
      // non-fatal
    }
  };

  const run = async () => {
    setLoading(true);
    setError(null);
    try {
      const json = (await healthCheck({ data: undefined })) as unknown as HealthResponse;
      setData(json);
      await loadWiring();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    run();
  }, []);

  return (
    <div className="container max-w-3xl py-8 space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">System Health</h1>
          <p className="text-muted-foreground mt-1">
            Lightweight read-only probes for the database, REST API, auth, and storage.
          </p>
        </div>
        <Button onClick={run} disabled={loading} variant="outline">
          {loading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-2" />}
          Re-check
        </Button>
      </div>

      {error && (
        <Card className="border-destructive">
          <CardContent className="pt-6 text-destructive">{error}</CardContent>
        </Card>
      )}

      <AccessCoveragePanel />
      <TestDataReviewPanel />

      {data && (
        <>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-4 space-y-0">
              <div>
                <CardTitle className="flex items-center gap-2">
                  {data.status === "healthy" ? (
                    <CheckCircle2 className="h-5 w-5 text-success" />
                  ) : (
                    <XCircle className="h-5 w-5 text-destructive" />
                  )}
                  {data.status === "healthy" ? "All systems operational" : "Degraded"}
                </CardTitle>
                <CardDescription className="mt-1">
                  Checked {format(new Date(data.checked_at), "dd/MM/yyyy HH:mm")} · {data.total_ms} ms total
                </CardDescription>
              </div>
              <Badge variant={data.status === "healthy" ? "default" : "destructive"}>
                {data.status.toUpperCase()}
              </Badge>
            </CardHeader>
          </Card>

          <div className="space-y-2">
            {data.checks.map((c) => (
              <Card key={c.name}>
                <CardContent className="py-4 flex items-center gap-3">
                  {c.ok ? (
                    <CheckCircle2 className="h-5 w-5 text-success shrink-0" />
                  ) : (
                    <XCircle className="h-5 w-5 text-destructive shrink-0" />
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="font-medium">{c.name.replace(/_/g, " ")}</div>
                    {c.detail && (
                      <div className="text-sm text-muted-foreground truncate">{c.detail}</div>
                    )}
                  </div>
                  <div className="text-sm text-muted-foreground tabular-nums shrink-0">{c.ms} ms</div>
                </CardContent>
              </Card>
            ))}
          </div>

          {wiring && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <AlertTriangle className="h-4 w-4 text-warning" />
                  Wiring &amp; Email Queue
                </CardTitle>
                <CardDescription>
                  Events firing without a notification template, and stuck email sends (last 7 days).
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {wiring.emailsDisabledRecently ? (
                  <div className="rounded-md border border-destructive/50 bg-destructive/5 p-3 flex items-start gap-3">
                    <XCircle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
                    <div className="flex-1 min-w-0 text-sm">
                      <div className="font-medium text-destructive">Project Emails: DISABLED</div>
                      <div className="text-muted-foreground mt-0.5">
                        Sends were rejected with "Emails disabled for this project"
                        {wiring.lastDisabledAt
                          ? ` (last at ${format(new Date(wiring.lastDisabledAt), "dd/MM/yyyy HH:mm")})`
                          : ""}
                        . Re-enable in <strong>Cloud → Emails</strong>. This setting is project-scoped and persists across workspace switches.
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-md border border-success/30 bg-success p-3 flex items-center gap-3">
                    <CheckCircle2 className="h-5 w-5 text-success shrink-0" />
                    <div className="text-sm">
                      <span className="font-medium text-success">Project Emails: ENABLED</span>
                      <span className="text-muted-foreground"> — no "disabled" rejections in the last 24h.</span>
                    </div>
                  </div>
                )}
                <div className="grid grid-cols-3 gap-3 text-center">
                  <div className="rounded-md border p-3">
                    <div className="text-2xl font-semibold">{wiring.pendingEmails}</div>
                    <div className="text-xs text-muted-foreground">Pending</div>
                  </div>
                  <div className="rounded-md border p-3">
                    <div className="text-2xl font-semibold text-warning">{wiring.stalePending}</div>
                    <div className="text-xs text-muted-foreground">Stuck &gt; 30m</div>
                  </div>
                  <div className="rounded-md border p-3">
                    <div className="text-2xl font-semibold text-destructive">{wiring.dlqEmails}</div>
                    <div className="text-xs text-muted-foreground">Failed (DLQ)</div>
                  </div>
                </div>
                <div>
                  <div className="text-sm font-medium mb-2">
                    Unmapped events ({wiring.unmappedEvents.length})
                  </div>
                  {wiring.unmappedEvents.length === 0 ? (
                    <div className="text-sm text-muted-foreground">All event types have templates.</div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {wiring.unmappedEvents.map((et) => (
                        <Badge key={et} variant="outline" className="font-mono text-xs">{et}</Badge>
                      ))}
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          )}

          <Card className="bg-muted/40">
            <CardContent className="pt-6 text-sm text-muted-foreground space-y-2">
              <p>
                <strong>Endpoint:</strong>{" "}
                <code className="text-xs">{SUPABASE_URL}/functions/v1/health-check</code>
              </p>
              <p>
                Public, read-only, no secrets. Returns HTTP 200 when healthy and 503 when degraded —
                point any uptime monitor (UptimeRobot, BetterStack, Pingdom) at this URL.
              </p>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
