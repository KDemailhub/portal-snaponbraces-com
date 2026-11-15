import { useEffect, useState } from 'react';
import FilePreviewModal, { type PreviewFile } from '@/components/FilePreviewModal';
import { cn } from '@/lib/utils';

/** A local file chosen in a composer. Opens the real bytes before the user
 * submits the form; non-browser formats still offer Open/Download in the modal. */
export default function PendingFilePreview({
  file,
  label,
  className,
}: {
  file: File;
  label?: string;
  className?: string;
}) {
  const [preview, setPreview] = useState<PreviewFile | null>(null);

  useEffect(() => () => {
    if (preview?.url.startsWith('blob:')) URL.revokeObjectURL(preview.url);
  }, [preview]);

  const open = () => {
    if (preview) return;
    setPreview({
      name: file.name,
      url: URL.createObjectURL(file),
      type: file.type || 'application/octet-stream',
      size: file.size,
    });
  };

  const close = () => {
    if (preview?.url.startsWith('blob:')) URL.revokeObjectURL(preview.url);
    setPreview(null);
  };

  return (
    <>
      <button
        type="button"
        onClick={open}
        className={cn('min-w-0 truncate text-left underline decoration-muted-foreground/40 underline-offset-2 hover:text-primary', className)}
        title={`Preview ${file.name}`}
      >
        {label || file.name}
      </button>
      <FilePreviewModal file={preview} isOpen={!!preview} onClose={close} />
    </>
  );
}
