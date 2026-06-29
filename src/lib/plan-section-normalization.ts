import { createBlankIPRFromMovement, detectExtractions, IPRData, ToothMovementData } from '@/lib/csv-parser';

type PlanSectionLike = {
  id?: string;
  plan_id?: string;
  section_type: string;
  data_json: any;
  file_url?: string | null;
  caption?: string | null;
  sort_order?: number;
};

const hasArchGrid = (ipr: IPRData | null | undefined) =>
  Boolean((ipr?.maxilla?.steps?.length || 0) > 0 || (ipr?.mandible?.steps?.length || 0) > 0);

const hasMovementTeeth = (movement: ToothMovementData | null | undefined) =>
  Boolean((movement?.maxilla?.teeth?.length || 0) > 0 || (movement?.mandible?.teeth?.length || 0) > 0);

export function ensureBlankIPRSections<T extends PlanSectionLike>(sections: T[]): T[] {
  const next: PlanSectionLike[] = sections.map(section => ({ ...section }));
  const planKeys = new Set(next.map(section => section.plan_id || '__single_plan__'));

  planKeys.forEach((planKey) => {
    const planSections = next.filter(section => (section.plan_id || '__single_plan__') === planKey);
    const iprSection = planSections.find(section => section.section_type === 'ipr');
    if (iprSection && hasArchGrid(iprSection.data_json as IPRData)) return;

    const movementSection = planSections.find(section => section.section_type === 'movement' && hasMovementTeeth(section.data_json as ToothMovementData));
    if (!movementSection) return;

    const movement = movementSection.data_json as ToothMovementData;
    const blankIPR = createBlankIPRFromMovement(movement);
    if (!hasArchGrid(blankIPR)) return;

    const existingMeta = iprSection?.data_json?._builder;
    const data_json = {
      ...blankIPR,
      extractions: movement.extractions || detectExtractions(movement),
      ...(existingMeta ? { _builder: existingMeta, section_title: iprSection?.data_json?.section_title || existingMeta.section_title } : {}),
    };

    if (iprSection) {
      iprSection.data_json = data_json;
      iprSection.caption = iprSection.caption || 'IPR 1 (combined)';
      return;
    }

    next.push({
      id: `generated-ipr-${planKey}`,
      plan_id: movementSection.plan_id,
      section_type: 'ipr',
      data_json,
      file_url: null,
      caption: 'IPR 1 (combined)',
      sort_order: Math.max(0, (movementSection.sort_order ?? 100) - 1),
    });
  });

  return next.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)) as T[];
}