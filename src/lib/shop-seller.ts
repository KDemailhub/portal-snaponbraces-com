export interface ShopSellerOrganisation {
  id: string;
  name: string;
  legal_name: string | null;
  billing_address: string | null;
  tax_identifier: string | null;
  invoice_prefix: string | null;
  invoice_footer: string | null;
  archived_at: string | null;
}

export function shopSellerSnapshot(org: ShopSellerOrganisation | null) {
  if (!org || org.archived_at) throw new Error('Shop seller is not configured or is archived. A platform administrator must select the selling organisation.');
  const name = org.legal_name?.trim();
  const address = org.billing_address?.trim();
  const prefix = org.invoice_prefix?.trim();
  if (!name || !address || !prefix) throw new Error('Shop seller needs a legal name, billing address and invoice prefix in Organisation → Finance.');
  return {
    issuer_org_id: org.id,
    merchant_details: {
      name, address, gst_number: org.tax_identifier?.trim() || '',
      invoice_prefix: prefix, terms_conditions: org.invoice_footer || '',
    },
  };
}

/** A child Shop bill must inherit the saved seller, not today's settings. */
export function savedShopSeller(issuerOrgId: string | null, merchant: unknown) {
  const details = merchant && typeof merchant === 'object' && !Array.isArray(merchant)
    ? merchant as Record<string, unknown> : {};
  const prefix = typeof details.invoice_prefix === 'string' ? details.invoice_prefix.trim() : '';
  if (!issuerOrgId || !prefix || typeof details.name !== 'string' || !details.name.trim()
    || typeof details.address !== 'string' || !details.address.trim()) {
    throw new Error('This Shop estimate has no complete saved seller. Ask a platform administrator to review it before approval.');
  }
  return { issuer_org_id: issuerOrgId, prefix };
}