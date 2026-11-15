import { describe, expect, it } from 'vitest';
import { clearSectionFile, isModelAnalysisPdf, selectSectionFile, type PlanMediaSectionLike } from './plan-media';

const file = new File(['video'], 'smile.mp4', { type: 'video/mp4' });

describe('plan media section updates', () => {
  it('fills an existing empty preset section instead of requiring a new section', () => {
    const empty: PlanMediaSectionLike = {
      section_type: 'video',
      data_json: { _builder: { section_title: 'Simulation' } },
      file_url: null,
      caption: 'Simulation',
      sort_order: 0,
    };

    const updated = selectSectionFile(empty, file, 'blob:selected-video');

    expect(updated.file).toBe(file);
    expect(updated.file_url).toBe('blob:selected-video');
    expect(updated.caption).toBe('Simulation');
    expect(updated.data_json._builder.section_title).toBe('Simulation');
    expect(updated.data_json.file_name).toBe('smile.mp4');
    expect(updated.data_json.file_mime).toBe('video/mp4');
  });

  it('attaches a PDF to Model Analysis without discarding manual table data', () => {
    const pdf = new File(['%PDF'], 'analysis.pdf', { type: 'application/pdf' });
    const manual: PlanMediaSectionLike = {
      section_type: 'model_analysis',
      data_json: { discrepancies: [{ description: 'Space', value: '2' }] },
      file_url: null,
      caption: 'Model Analysis',
      sort_order: 0,
    };

    const updated = selectSectionFile(manual, pdf, 'blob:selected-pdf');

    expect(updated.data_json.embedded_pdf).toBe(true);
    expect(updated.data_json.discrepancies).toEqual(manual.data_json.discrepancies);
    expect(isModelAnalysisPdf(updated)).toBe(true);
  });

  it('can remove a PDF and return to the preserved manual table', () => {
    const section: PlanMediaSectionLike = {
      section_type: 'model_analysis',
      data_json: {
        embedded_pdf: true,
        storage_path: 'user/plan/old.pdf',
        discrepancies: [{ description: 'Space', value: '2' }],
      },
      file_url: 'user/plan/old.pdf',
      file: new File(['%PDF'], 'old.pdf', { type: 'application/pdf' }),
      caption: 'Model Analysis',
      sort_order: 0,
    };

    const cleared = clearSectionFile(section);

    expect(cleared.file).toBeUndefined();
    expect(cleared.file_url).toBeNull();
    expect(cleared.data_json.embedded_pdf).toBe(false);
    expect(cleared.data_json.storage_path).toBeUndefined();
    expect(cleared.data_json.discrepancies).toEqual(section.data_json.discrepancies);
    expect(isModelAnalysisPdf(cleared)).toBe(false);
  });
});
