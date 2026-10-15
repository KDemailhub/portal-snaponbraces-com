import { describe, it, expect } from 'vitest';
import { checkUpload } from './upload-limits';

const f = (name: string, type = '') => ({ name, type, size: 1000 });

describe('upload allowlist', () => {
  it('case-files accepts scans, archives, DICOM, images and PDFs', () => {
    for (const n of ['a.stl', 'a.ply', 'a.zip', 'a.dcm', 'a.pdf', 'a.jpg', 'a.png'])
      expect(checkUpload('case-files', f(n, 'application/octet-stream'))).toBeNull();
  });
  it('case-files refuses other extensions such as .docx', () => {
    expect(checkUpload('case-files', f('a.docx', 'application/octet-stream'))).not.toBeNull();
  });
  it('every bucket refuses HTML, SVG and executables', () => {
    for (const b of ['case-files', 'tools', 'kb-assets', 'assets', 'branding', 'product-images', 'patient-portal-photos', 'other'])
      for (const [n, t] of [['x.html', 'text/html'], ['x.svg', 'image/svg+xml'], ['x.exe', 'application/octet-stream'], ['x.png', 'image/svg+xml']])
        expect(checkUpload(b, f(n, t))).not.toBeNull();
  });
});
