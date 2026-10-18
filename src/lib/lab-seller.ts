/**
 * lab-seller — the supplying lab's billing identity for case-conversion
 * invoices. Mirrors the Shop seller rule: the seller is the lab's typed
 * organisation, its legal billing profile is frozen onto the invoice at
 * creation, and a missing or incomplete profile BLOCKS issuance — the
 * buyer clinic is never inferred as the issuer.
 */
export interface LabSellerOrganisation {
  id: string;
  name: string;
  legal_name: string | null;
  billing_address: string | null;
  tax_identifier: string | null;
  invoice_prefix: string | null;
  invoice_footer: string | null;
  archived_at: string | null;
}

export function labSellerSnapshot(org: LabSellerOrganisation | null, labName: string) {
  const label = labName?.trim() || 'the supplying lab';
  if (!org) {
    throw new Error(
      `The lab "${label}" is not linked to an organisation. Link it in Workspace Setup so its billing identity can be used.`,
    );
  }
  if (org.archived_at) {
    throw new Error(`The organisation behind lab "${label}" is archived. Billing is blocked until it is restored.`);
  }
  const name = org.legal_name?.trim();
  const address = org.billing_address?.trim();
  const prefix = org.invoice_prefix?.trim();
  if (!name || !address || !prefix) {
    throw new Error(
      `"${org.name}" (lab "${label}") needs a legal name, billing address and invoice prefix in Organisation → Finance before cases can be billed.`,
    );
  }
  return {
    issuer_org_id: org.id,
    prefix,
    merchant_details: {
      name,
      address,
      gst_number: org.tax_identifier?.trim() || '',
      invoice_prefix: prefix,
      terms_conditions: org.invoice_footer || '',
    },
  };
}

/** True when the request will produce a billable invoice on conversion. */
export function caseRequestIsBillable(
  itemRows: Array<{ rate: unknown; qty: unknown }> | null | undefined,
  legacyItems: unknown,
): boolean {
  if (itemRows && itemRows.length > 0) {
    return itemRows.some((r) => Number(r.rate) > 0 || Number(r.qty) > 0);
  }
  const legacy = Array.isArray(legacyItems) ? legacyItems : [];
  return legacy.some((it) => Number((it as { rate?: unknown })?.rate) > 0 || Number((it as { qty?: unknown })?.qty) > 0);
}
