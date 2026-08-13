import { createServerFn } from '@tanstack/react-start';
import { validatePortalPhotoUpload, handlePortalPhotoUpload } from '@/lib/portal-photo-upload.server';

export const portalPhotoUpload = createServerFn({ method: 'POST' })
  .inputValidator((d: unknown) => validatePortalPhotoUpload(d))
  .handler(({ data }) => handlePortalPhotoUpload(data));