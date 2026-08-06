import { useEffect, useState, useCallback } from 'react';
import { Upload } from 'lucide-react';

interface Props {
  onFilesDropped: (files: File[]) => void;
  disabled?: boolean;
}

/**
 * Page-level drag-and-drop overlay. Listens on window for dragenter,
 * shows a full-page overlay, and accepts dropped files anywhere.
 */
export default function PageDropZone({ onFilesDropped, disabled }: Props) {
  const [active, setActive] = useState(false);
  const [counter, setCounter] = useState(0);

  const onDragEnter = useCallback((e: DragEvent) => {
    if (disabled) return;
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    setCounter(c => c + 1);
    setActive(true);
  }, [disabled]);

  const onDragLeave = useCallback((e: DragEvent) => {
    if (disabled) return;
    e.preventDefault();
    setCounter(c => {
      const next = c - 1;
      if (next <= 0) setActive(false);
      return Math.max(0, next);
    });
  }, [disabled]);

  const onDragOver = useCallback((e: DragEvent) => {
    if (disabled) return;
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
  }, [disabled]);

  const onDrop = useCallback((e: DragEvent) => {
    if (disabled) return;
    e.preventDefault();
    setActive(false);
    setCounter(0);
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length) onFilesDropped(files);
  }, [disabled, onFilesDropped]);

  useEffect(() => {
    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, [onDragEnter, onDragLeave, onDragOver, onDrop]);

  if (!active) return null;

  return (
    <div className="fixed inset-0 z-[100] pointer-events-none flex items-center justify-center bg-background/80 backdrop-blur-xs">
      <div className="border-4 border-dashed border-primary rounded-2xl p-12 bg-card shadow-2xl flex flex-col items-center gap-3">
        <Upload className="h-12 w-12 text-primary animate-bounce" />
        <p className="text-xl font-semibold">Drop files anywhere to attach</p>
        <p className="text-sm text-muted-foreground">Photos will be auto-tagged with AI</p>
      </div>
    </div>
  );
}
