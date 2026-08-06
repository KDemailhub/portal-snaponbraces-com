import { createServerFn } from '@tanstack/react-start';
import { validateEstimateDecide, handleEstimateDecide } from '@/lib/estimate-decide.server';

export const estimateDecide = createServerFn({ method: 'POST' })
  .inputValidator((d: unknown) => validateEstimateDecide(d))
  .handler(({ data }) => handleEstimateDecide(data));
