import React from 'react';
import { AlertTriangle } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Button } from './ui/button';

interface UnsavedChangesDialogProps {
  open: boolean;
  actionLabel: string;
  projectName: string;
  onCancel: () => void;
  onDiscard: () => void;
  onSaveAndContinue: () => void;
}

export const UnsavedChangesDialog: React.FC<UnsavedChangesDialogProps> = ({
  open,
  actionLabel,
  projectName,
  onCancel,
  onDiscard,
  onSaveAndContinue,
}) => {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onCancel()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[#fde68a]">
            <AlertTriangle className="h-4 w-4 text-[#f59e0b]" />
            <span>Unsaved Changes</span>
          </DialogTitle>
          <DialogDescription>
            <strong className="text-[#e8ecf2]">&ldquo;{projectName || 'Untitled Skin'}&rdquo;</strong>{' '}
            has unsaved changes. Save a{' '}
            <code className="font-[var(--font-mono)] text-[#c5ccd7]">.kssp</code> project before you{' '}
            {actionLabel}?
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap justify-end gap-2 border-t border-[#2b303a] pt-3">
          <Button type="button" variant="secondary" size="sm" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onDiscard}
            className="text-[#fca5a5] hover:bg-[#2b1a1a] hover:text-[#fecaca]"
          >
            Discard Changes
          </Button>
          <Button type="button" variant="default" size="sm" onClick={onSaveAndContinue}>
            Save .kssp
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
