import { createServerFn } from '@tanstack/react-start';
import { validateGetSharedReport, handleGetSharedReport } from '@/lib/get-shared-report.server';

export const getSharedReport = createServerFn({ method: 'POST' })
  .inputValidator((d: unknown) => validateGetSharedReport(d))
  .handler(({ data }) => handleGetSharedReport(data));
