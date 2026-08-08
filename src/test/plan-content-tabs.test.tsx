/**
 * Regression guard: shared links and the in-app plan view must derive tab
 * labels and tab ORDER from the preset's section titles — never from element
 * captions — so renaming/reordering a preset section flows through everywhere.
 */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import PlanContentTabs, { type PlanContentSection } from '@/components/plan/PlanContentTabs';

const presetFields = [
  {
    kind: 'section', id: 'sec_feas', title: 'Feasibility',
    elements: [{ id: 'el_feas', type: 'feasibility', label: 'Feasibility grid' }],
  },
  {
    kind: 'section', id: 'sec_img', title: 'Images Analysis',
    elements: [{ id: 'el_img', type: 'image', label: 'Intraoral photos' }],
  },
  {
    kind: 'section', id: 'sec_sim', title: 'Simulation Table',
    elements: [{ id: 'el_tbl', type: 'table', label: 'Step table' }],
  },
];

// Deliberately supplied out of preset order, with element-style captions that
// must NOT become tab labels.
const sections: PlanContentSection[] = [
  { id: 's1', section_type: 'table', data_json: { _builder: { section_id: 'sec_sim', element_id: 'el_tbl' } }, file_url: null, caption: 'Simulation Table — Step table', sort_order: 3 },
  { id: 's2', section_type: 'feasibility', data_json: { _builder: { section_id: 'sec_feas', element_id: 'el_feas' } }, file_url: null, caption: 'Feasibility — Feasibility grid', sort_order: 1 },
  { id: 's3', section_type: 'image', data_json: { _builder: { section_id: 'sec_img', element_id: 'el_img' } }, file_url: 'https://example.com/a.jpg', caption: 'Images Analysis — Intraoral photos', sort_order: 2 },
];

function tabLabels() {
  return screen.getAllByRole('button').map((b) => b.textContent?.trim());
}

describe('PlanContentTabs preset overlay', () => {
  it('labels tabs with preset section titles in preset order', () => {
    render(<PlanContentTabs planId="p1" sections={sections} presetFields={presetFields} includeRemarks={false} />);
    const labels = tabLabels();
    expect(labels).toEqual(['Feasibility', 'Images Analysis', 'Simulation Table']);
  });

  it('resolves legacy rows that only carry an element id, keeping preset order', () => {
    const legacy: PlanContentSection[] = [
      { id: 'l1', section_type: 'image', data_json: { element: { id: 'el_img' } }, file_url: 'https://example.com/a.jpg', caption: 'Intraoral photos', sort_order: 2 },
      { id: 'l2', section_type: 'feasibility', data_json: { element: { id: 'el_feas' } }, file_url: null, caption: 'Feasibility grid', sort_order: 1 },
    ];
    render(<PlanContentTabs planId="p2" sections={legacy} presetFields={presetFields} includeRemarks={false} />);
    expect(tabLabels()).toEqual(['Feasibility', 'Images Analysis']);
  });

  it('falls back to type labels when no preset is available', () => {
    const orphan: PlanContentSection[] = [
      { id: 'o1', section_type: 'image', data_json: {}, file_url: 'https://example.com/a.jpg', caption: 'Something custom', sort_order: 1 },
      { id: 'o2', section_type: 'table', data_json: { rows: [] }, file_url: null, caption: 'Another thing', sort_order: 2 },
    ];
    render(<PlanContentTabs planId="p3" sections={orphan} includeRemarks={false} />);
    expect(tabLabels()).toEqual(['Images', 'Tables']);
  });
});
