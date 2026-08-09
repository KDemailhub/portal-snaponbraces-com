import { createServerFn } from '@tanstack/react-start';
import { validateEstimateResolve, handleEstimateResolve } from '@/lib/estimate-resolve.server';

export const estimateResolve = createServerFn({ method: 'POST' })
  .inputValidator((d: unknown) => validateEstimateResolve(d))
  .handler(({ data }) => handleEstimateResolve(data));
