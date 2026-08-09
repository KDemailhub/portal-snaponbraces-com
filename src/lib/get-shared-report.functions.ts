import { createServerFn } from '@tanstack/react-start';
import { validateGetSharedReport, handleGetSharedReport } from '@/lib/get-shared-report.server';

type JsonValue = string | number | boolean | null | JsonValue[] | { [k: string]: JsonValue };

export const getSharedReport = createServerFn({ method: 'POST' })
  .inputValidator((d: unknown) => validateGetSharedReport(d))
  .handler(async ({ data }) => (await handleGetSharedReport(data)) as unknown as JsonValue);
