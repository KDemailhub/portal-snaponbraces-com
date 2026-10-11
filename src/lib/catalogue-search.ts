type SearchProduct = { name: string; description?: string | null; category_id?: string | null };
type SearchVariant = { name: string; sku?: string | null; description?: string | null; attributes?: Record<string, string> };
type SearchCategory = { id: string; name: string; parent_id?: string | null };
export function catalogueMatches(product: SearchProduct, variants: SearchVariant[], categories: SearchCategory[], query: string) {
  const normalize = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  const tokens = normalize(query).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const names: string[] = [];
  let category = categories.find(c => c.id === product.category_id);
  const seen = new Set<string>();
  while (category && !seen.has(category.id)) {
    seen.add(category.id); names.push(category.name);
    const parentId = category.parent_id;
    category = categories.find(c => c.id === parentId);
  }
  const text = normalize([product.name, product.description, ...names, ...variants.flatMap(v => [v.name, v.sku, v.description, ...Object.keys(v.attributes ?? {}), ...Object.values(v.attributes ?? {})])].filter(Boolean).join(' '));
  return tokens.every(token => text.includes(token));
}
export function internalVariantSku(id: string) { return `SB-${id.replace(/-/g, '').toUpperCase()}`; }
