import { createServerFn } from '@tanstack/react-start';
import { validateAppointmentCompanionRequest, handleAppointmentCompanionRequest } from '@/lib/appointment-companion-request.server';

export const appointmentCompanionRequest = createServerFn({ method: 'POST' })
  .inputValidator((d: unknown) => validateAppointmentCompanionRequest(d))
  .handler(({ data }) => handleAppointmentCompanionRequest(data));
