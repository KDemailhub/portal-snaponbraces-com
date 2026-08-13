import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import {
  validateProvision,
  validateFinish,
  handleProvisionOrgMember,
  handleFinishProvisioning,
} from '@/lib/provision-org-member.server';

export const provisionOrgMember = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateProvision(d))
  .handler(({ data, context }) => handleProvisionOrgMember(data, context as any));

export const finishProvisioning = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateFinish(d))
  .handler(({ data, context }) => handleFinishProvisioning(data, context as any));