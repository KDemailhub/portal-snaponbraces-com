import { createServerFn } from '@tanstack/react-start';
import {
  validatePortalPhotoUpload,
  handlePortalPhotoUpload,
  validatePortalSignPaths,
  handlePortalSignPaths,
} from '@/lib/portal-photo-upload.server';

export const portalPhotoUpload = createServerFn({ method: 'POST' })
  .inputValidator((d: unknown) => validatePortalPhotoUpload(d))
  .handler(({ data }) => handlePortalPhotoUpload(data));

export const portalSignPaths = createServerFn({ method: 'POST' })
  .inputValidator((d: unknown) => validatePortalSignPaths(d))
  .handler(({ data }) => handlePortalSignPaths(data));