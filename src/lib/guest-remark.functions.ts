import { createServerFn } from '@tanstack/react-start';
import { validateGuestRemark, handleSubmitGuestRemark } from '@/lib/guest-remark.server';

type JsonValue = string | number | boolean | null | JsonValue[] | { [k: string]: JsonValue };

/** Public: post a remark from a share link (no account). */
export const submitGuestRemark = createServerFn({ method: 'POST' })
  .inputValidator((d: unknown) => validateGuestRemark(d))
  .handler(async ({ data }) => (await handleSubmitGuestRemark(data)) as unknown as JsonValue);
