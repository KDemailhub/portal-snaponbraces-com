import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isValidUuid = (v: unknown): v is string => typeof v === "string" && UUID_RE.test(v);

/** Stops malformed ids in links from ever reaching the database. */
export function InvalidLinkGuard({ id, backTo, backLabel, children }: { id: string | undefined; backTo: string; backLabel: string; children: ReactNode }) {
  if (id === undefined || isValidUuid(id)) return <>{children}</>;
  return (
    <div className="mx-auto max-w-md p-8 text-center space-y-3">
      <h1 className="text-lg font-semibold">This link doesn't lead anywhere</h1>
      <p className="text-sm text-muted-foreground">The address looks incomplete or out of date. Nothing has been changed.</p>
      <Button asChild><Link to={backTo}>{backLabel}</Link></Button>
    </div>
  );
}
