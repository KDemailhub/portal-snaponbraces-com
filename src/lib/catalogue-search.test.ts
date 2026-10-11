import { describe, expect, it } from 'vitest';
import { catalogueMatches, internalVariantSku } from './catalogue-search';
describe('flexible catalogue lookup', () => {
  const product = { name: 'Strip', description: 'Interproximal reduction', category_id: 'child' };
  const variants = [{ name: 'Fine', sku: 'IPR-20', description: 'Polishing strip', attributes: { grit: 'diamond' } }];
  const categories = [{ id: 'parent', name: 'Orthodontics' }, { id: 'child', parent_id: 'parent', name: 'Instruments' }];
  it('finds categories and ancestors', () => expect(catalogueMatches(product, variants, categories, 'orthodontics instruments')).toBe(true));
  it('finds variant details and SKU', () => expect(catalogueMatches(product, variants, categories, 'ipr-20 diamond polishing')).toBe(true));
  it('rejects unmatched terms', () => expect(catalogueMatches(product, variants, categories, 'diamond bracket')).toBe(false));
  it('creates distinct stable internal SKUs', () => {
    expect(internalVariantSku('1234-abcd')).toBe('SB-1234ABCD');
    expect(internalVariantSku('1234-abcd')).not.toBe(internalVariantSku('1234-abce'));
  });
});
