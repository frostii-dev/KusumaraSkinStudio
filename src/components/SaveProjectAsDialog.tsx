import React, { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Button } from './ui/button';
import { formatKsspFileName } from '../engine/projectFormat';

interface SaveProjectAsDialogProps {
  open: boolean;
  defaultName: string;
  onOpenChange: (open: boolean) => void;
  onConfirmSave: (fileName: string) => void;
}

export const SaveProjectAsDialog: React.FC<SaveProjectAsDialogProps> = ({
  open,
  defaultName,
  onOpenChange,
  onConfirmSave,
}) => {
  const [fileName, setFileName] = useState(defaultName);

  useEffect(() => {
    if (open) {
      setFileName(defaultName || 'Untitled Skin');
    }
  }, [open, defaultName]);

  const previewName = formatKsspFileName(fileName);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onConfirmSave(fileName.trim() || 'Untitled Skin');
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Save className="h-4 w-4 text-[#a3e635]" />
            <span>Save Project As</span>
          </DialogTitle>
          <DialogDescription>
            Save all editable layers, metadata, and editor settings in a lossless{' '}
            <code className="font-[var(--font-mono)] text-[#c5ccd7]">.kssp</code> archive.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3.5 pt-1">
          <label className="flex flex-col gap-1 text-[11px] text-[#8f98a6]">
            File Name
            <input
              type="text"
              autoFocus
              value={fileName}
              onChange={(e) => setFileName(e.target.value)}
              aria-label="Project file name"
              className="h-8 rounded-md border border-[#2b303a] bg-[#121417] px-2.5 text-xs text-[#e8ecf2] focus:border-[#84cc16] focus:outline-none"
            />
            <span className="font-[var(--font-mono)] text-[10px] text-[#6d7787]">
              Output: {previewName}
            </span>
          </label>

          <div className="flex justify-end gap-2 border-t border-[#2b303a] pt-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="default" size="sm">
              Save .kssp
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};
