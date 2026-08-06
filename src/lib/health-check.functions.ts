import { createServerFn } from '@tanstack/react-start';
import { handleHealthCheck } from '@/lib/health-check.server';

export const healthCheck = createServerFn({ method: 'POST' }).handler(() => handleHealthCheck());
