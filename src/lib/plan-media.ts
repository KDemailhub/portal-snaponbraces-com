export interface PlanMediaSectionLike {
  section_type: string;
  data_json: any;
  file_url: string | null;
  caption: string;
  sort_order: number;
  file?: File;
}

/** Attach a newly selected file to an existing section, including empty
 * sections created by a preset. The caller supplies the session-only preview
 * URL; the normal plan save flow replaces it with the private storage path. */
export function selectSectionFile<T extends PlanMediaSectionLike>(
  section: T,
  file: File,
  previewUrl: string,
): T {
  return {
    ...section,
    file,
    file_url: previewUrl,
    data_json: {
      ...(section.data_json || {}),
      ...(section.section_type === 'model_analysis' ? { embedded_pdf: true } : {}),
      file_name: file.name,
      file_mime: file.type || 'application/octet-stream',
      file_size: file.size,
      // A newly chosen file must not fall back to the previous saved object.
      storage_path: undefined,
    },
  };
}

/** Remove the attachment while preserving manual content and builder metadata. */
export function clearSectionFile<T extends PlanMediaSectionLike>(section: T): T {
  return {
    ...section,
    file: undefined,
    file_url: null,
    data_json: {
      ...(section.data_json || {}),
      ...(section.section_type === 'model_analysis' ? { embedded_pdf: false } : {}),
      storage_path: undefined,
      file_name: undefined,
      file_mime: undefined,
      file_size: undefined,
    },
  };
}

export function isModelAnalysisPdf(section: Pick<PlanMediaSectionLike, 'data_json' | 'file_url'>): boolean {
  return Boolean(
    section.file_url &&
    (section.data_json?.embedded_pdf || /\.pdf(?:$|[?#])/i.test(section.file_url)),
  );
}
