import { toast } from 'sonner';

interface UndoOptions {
  message: string;
  duration?: number;
  onUndo: () => void | Promise<void>;
  onCommit?: () => void | Promise<void>;
}

/**
 * Shows a toast with an Undo action. If the user clicks Undo, `onUndo` runs
 * and `onCommit` is NEVER called. Otherwise after `duration` ms, `onCommit`
 * runs (use this to perform the actual delete/destructive operation).
 */
export function undoToast({ message, duration = 5000, onUndo, onCommit }: UndoOptions) {
  let undone = false;
  const id = toast(message, {
    duration,
    action: {
      label: 'Undo',
      onClick: () => {
        undone = true;
        Promise.resolve(onUndo()).catch(err => console.error('Undo failed', err));
        toast.dismiss(id);
      },
    },
  });
  if (onCommit) {
    setTimeout(() => {
      if (!undone) {
        Promise.resolve(onCommit()).catch(err => console.error('Commit failed', err));
      }
    }, duration);
  }
  return id;
}
