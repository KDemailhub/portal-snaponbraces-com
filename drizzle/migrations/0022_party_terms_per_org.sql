-- A visiting doctor may hold different active settlement terms at each organisation.
DROP INDEX IF EXISTS public.idx_party_terms_unique;
CREATE UNIQUE INDEX idx_party_terms_unique ON public.party_finance_terms (party_entity_id, org_id) NULLS NOT DISTINCT WHERE is_active;