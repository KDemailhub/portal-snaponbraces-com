/**
 * OrgProfileEditor — the organisation's own identity, editable in place.
 *
 * Platform admin only, because renaming a tenant or moving the default flag
 * affects every other organisation. Owners/admins of the organisation see the
 * same fields with the reason they cannot change them, rather than a blank
 * read-only card that gives no explanation.
 *
 * Writes go through public.update_organisation, which re-checks the caller,
 * enforces name/short-code uniqueness, refuses to leave the deployment without
 * a default tenant, and writes the exact before/after into the activity log.
 */
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SubmitButton } from '@/components/ui/submit-button';
import { Button } from '@/components/ui/button';
import EntityAvatar from '@/components/EntityAvatar';
import ThumbnailPickerSheet from '@/components/ThumbnailPickerSheet';
import { toast } from 'sonner';
import { Field } from '@/components/ui/field';
import { Notice } from '@/components/ui/notice';

export type OrgProfile = {
  id: string;
  name: string;
  slug: string | null;
  kind: string;
  is_default: boolean;
  thumbnail_url?: string | null;
};

const KINDS = [
  { value: 'clinic', label: 'Clinic' },
  { value: 'lab', label: 'Lab' },
  { value: 'clinic_lab', label: 'Clinic + lab' },
  { value: 'platform', label: 'Platform' },
];

export default function OrgProfileEditor({
  org,
  canEdit,
  peopleCount,
  modulesEnabled,
  modulesTotal,
  onSaved,
}: {
  org: OrgProfile;
  canEdit: boolean;
  peopleCount: number;
  modulesEnabled: number;
  modulesTotal: number;
  onSaved: () => void | Promise<void>;
}) {
  const [name, setName] = useState(org.name);
  const [slug, setSlug] = useState(org.slug ?? '');
  const [kind, setKind] = useState(org.kind);
  const [isDefault, setIsDefault] = useState(org.is_default);
  const [logoOpen, setLogoOpen] = useState(false);
  const [shopSellerId, setShopSellerId] = useState<string | null>(null);
  const [sellerLoading, setSellerLoading] = useState(true);
  const [sellerSaving, setSellerSaving] = useState(false);
  const [sellerError, setSellerError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setSellerLoading(true);
    supabase.from('app_settings').select('value').eq('key', 'shop_seller_org_id').maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) setSellerError('Could not load the Shop seller. Try opening this organisation again.');
        else setShopSellerId(typeof data?.value === 'string' ? data.value : null);
        setSellerLoading(false);
      });
    return () => { cancelled = true; };
  }, [org.id]);

  const makeShopSeller = async () => {
    if (!canEdit) return;
    setSellerSaving(true);
    setSellerError('');
    try {
      const { error } = await supabase.from('app_settings').upsert({ key: 'shop_seller_org_id', value: org.id }, { onConflict: 'key' });
      if (error) throw error;
      const { data, error: readError } = await supabase.from('app_settings').select('value').eq('key', 'shop_seller_org_id').maybeSingle();
      if (readError || data?.value !== org.id) throw new Error('The Shop seller could not be confirmed. Try again.');
      setShopSellerId(org.id);
      toast.success('Shop seller saved');
    } catch (error) {
      setSellerError(error instanceof Error ? error.message : 'Could not save the Shop seller.');
    } finally {
      setSellerSaving(false);
    }
  };

  useEffect(() => {
    setName(org.name);
    setSlug(org.slug ?? '');
    setKind(org.kind);
    setIsDefault(org.is_default);
  }, [org.id, org.name, org.slug, org.kind, org.is_default]);

  const dirty =
    name.trim() !== org.name ||
    slug.trim() !== (org.slug ?? '') ||
    kind !== org.kind ||
    isDefault !== org.is_default;

  const save = async () => {
    if (!name.trim()) {
      toast.error('A name is required.');
      return;
    }
    const { error } = await supabase.rpc('update_organisation', {
      _org_id: org.id,
      _name: name.trim(),
      _slug: slug.trim() || undefined,
      _kind: kind,
      _is_default: isDefault,
    });
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success('Organisation updated. The change is in the activity log.');
    await onSaved();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Profile</CardTitle>
        <p className="text-sm text-muted-foreground">
          {canEdit
            ? 'Editable here. Names and short codes must stay unique across the deployment.'
            : 'Only a platform administrator can rename a tenant or change its kind, because it affects every other organisation.'}
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center gap-3">
          <EntityAvatar name={org.name} url={org.thumbnail_url} size="lg" />
          <div className="min-w-0">
            <div className="text-sm font-medium">Logo</div>
            <p className="text-xs text-muted-foreground">
              {canEdit
                ? 'Shown wherever this organisation appears. Initials are used until you set one.'
                : 'Only a platform administrator can change the logo.'}
            </p>
          </div>
          {canEdit && (
            <Button variant="outline" size="sm" className="ml-auto" onClick={() => setLogoOpen(true)}>
              {org.thumbnail_url ? 'Change logo' : 'Set logo'}
            </Button>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="org-name">Name</Label>
            <Input id="org-name" value={name} disabled={!canEdit} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="org-slug">Short code</Label>
            <Input
              id="org-slug"
              value={slug}
              disabled={!canEdit}
              placeholder="auto from the name"
              onChange={(e) => setSlug(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Kind</Label>
            <Select value={kind} onValueChange={setKind} disabled={!canEdit}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {KINDS.map((k) => <SelectItem key={k.value} value={k.value}>{k.label}</SelectItem>)}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Kind decides which modules a new organisation starts with. Changing it later does not switch modules on or off.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label>Default organisation</Label>
            <div className="flex items-center gap-2 h-9">
              <Switch checked={isDefault} disabled={!canEdit || org.is_default} onCheckedChange={setIsDefault} />
              <span className="text-sm text-muted-foreground">
                {org.is_default
                  ? 'This is the default. Make another organisation the default to move it.'
                  : 'Make this the organisation new records fall back to.'}
              </span>
            </div>
          </div>
        </div>

        <div className="border-t pt-3 space-y-3">
          <Field label="Shop seller" state={sellerLoading ? 'busy' : canEdit ? 'readonly' : 'denied'}
            reason="Only a platform administrator can select the Shop seller."
            value={shopSellerId === org.id ? org.name : shopSellerId ? 'Another organisation' : 'Not configured'}>
            <span className="text-sm">Loading…</span>
          </Field>
          {sellerError && <Notice tone="error">{sellerError}</Notice>}
          {canEdit && shopSellerId !== org.id && (
            <Button variant="outline" onClick={makeShopSeller} disabled={sellerLoading || sellerSaving}>
              {sellerSaving ? 'Saving…' : 'Use this organisation as Shop seller'}
            </Button>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2 text-sm border-t pt-3">
          <div><div className="text-muted-foreground text-xs">People linked</div>{peopleCount}</div>
          <div><div className="text-muted-foreground text-xs">Features turned on</div>{modulesEnabled} of {modulesTotal}</div>
        </div>

        <div className="flex justify-end">
          {canEdit ? (
            <SubmitButton onClick={save} disabled={!dirty}>Save changes</SubmitButton>
          ) : (
            <SubmitButton notPermitted notPermittedReason="Platform administrators edit organisation profiles">
              Save changes
            </SubmitButton>
          )}
        </div>

        {canEdit && (
          <ThumbnailPickerSheet
            open={logoOpen}
            onOpenChange={setLogoOpen}
            entityId={org.id}
            table="organisations"
            currentUrl={org.thumbnail_url ?? null}
            onSaved={() => { void onSaved(); }}
          />
        )}
      </CardContent>
    </Card>
  );
}