/**
 * Living reference for the hierarchy primitives (docs/visual-hierarchy-proposal.md).
 * Every state and pattern is rendered here, so a screen can be checked against
 * the rule instead of against another screen.
 */
import { useState } from 'react';
import { Eye, Pencil, Share2, Download, Trash2 } from 'lucide-react';
import { PageHeader, Section } from '@/components/ui/page-header';
import { ContentCard, CardActions, DataRow } from '@/components/ui/content-card';
import { Field, StateSurface } from '@/components/ui/field';
import { CollapsibleSection } from '@/components/ui/collapsible-section';
import { Notice } from '@/components/ui/notice';
import { RefChip } from '@/components/ui/ref-chip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/status-badge';

export default function AdminDesignSystem() {
  const [name, setName] = useState('Illusion Aligners');

  return (
    <div className="mx-auto max-w-4xl p-4 sm:p-6">
      <PageHeader
        eyebrow="Admin"
        eyebrowTo="/admin/health"
        title="Interface rules"
        subtitle="One vocabulary for state, depth, actions and messages"
        status={<StatusBadge status="active" />}
        actions={
          <CardActions
            primary={<Button size="sm">Primary action</Button>}
            secondary={
              <Button size="sm" variant="outline">
                Secondary
              </Button>
            }
            menu={[{ label: 'Export as CSV', icon: <Download /> }]}
            destructive={[{ label: 'Delete', icon: <Trash2 /> }]}
          />
        }
      />

      <div className="space-y-6">
        <Section label="Field states" meta="4 states, one vocabulary">
          <ContentCard title="Every control reads the same way everywhere">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Editable" htmlFor="ds-name" hint="Normal control.">
                <Input id="ds-name" value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
              <Field label="Busy" state="busy">
                <Input value={name} readOnly />
              </Field>
              <Field label="View only" state="readonly" value="Pan Dental Surgery" />
              <Field
                label="Not permitted"
                state="denied"
                value="₹ 12,400"
                reason="Only an Accounts user can change a posted amount."
              />
            </div>
          </ContentCard>

          <StateSurface state="denied" reason="This invoice is posted — only Accounts can reopen it.">
            <ContentCard title="A whole card can carry the state" flush>
              <DataRow label="Invoice" value="INV-2043" />
              <DataRow label="Balance" value="₹ 0.00" />
            </ContentCard>
          </StateSurface>
        </Section>

        <Section label="Messages" meta="never a toast for a rule">
          <Notice tone="info">Nothing to act on — this is background context.</Notice>
          <Notice tone="instruction" title="Step 2">
            Add the people who will work on this organisation.
          </Notice>
          <Notice tone="warning">
            Two projects have no clinic linked — ask the coordinator to link them.
          </Notice>
          <Notice tone="error" title="Cannot submit">
            A performing doctor is required before this can be billed.
          </Notice>
        </Section>

        <Section label="References">
          <div className="flex flex-wrap gap-2">
            <RefChip label="Dr. Kavita Kumar" to="/entities" icon={<Eye />} />
            <RefChip label="Unlinked clinic (no record yet)" />
            <RefChip label="Vendor portal" masked />
          </div>
        </Section>

        <Section label="Rows and actions">
          <ContentCard
            title="Illusion Aligners"
            subtitle="Vendor · 3 open orders"
            status={<StatusBadge status="pending" />}
            actions={
              <CardActions
                primary={
                  <Button size="sm" variant="outline">
                    <Pencil className="mr-1.5 h-3.5 w-3.5" /> Edit
                  </Button>
                }
                menu={[
                  { label: 'Share', icon: <Share2 /> },
                  { label: 'Download', icon: <Download /> },
                  { label: 'Retire', disabled: true, reason: 'Only a Platform Admin can retire a vendor.' },
                ]}
                destructive={[{ label: 'Delete vendor', icon: <Trash2 /> }]}
              />
            }
            flush
          >
            <DataRow label="Contact" value="orders@illusion.example" />
            <DataRow label="Open orders" value="3" to="/vendor-orders" />
            <DataRow label="Last delivery" value="02/09/2026 14:20" />
          </ContentCard>
        </Section>

        <CollapsibleSection
          label="Attachments"
          count={13}
          summary="2 added today"
          attention
          storageKey="design-system-attachments"
        >
          <ContentCard flush>
            <DataRow label="scan-upper.stl" value="12/08/2026 09:14" />
            <DataRow label="consent.pdf" value="11/08/2026 17:02" />
          </ContentCard>
        </CollapsibleSection>

        <CollapsibleSection label="Notes" count={0} storageKey="design-system-notes" defaultOpen={false}>
          <Notice tone="info">Nothing here yet.</Notice>
        </CollapsibleSection>
      </div>
    </div>
  );
}
