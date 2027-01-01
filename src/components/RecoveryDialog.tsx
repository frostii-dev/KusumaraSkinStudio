import React from 'react';
import { History, Layers } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Button } from './ui/button';
import {
  formatByteSize,
  formatRelativeTime,
  type StoredProjectRecord,
} from '../engine/projectStorage';

interface RecoveryDialogProps {
  snapshot: StoredProjectRecord | null;
  onRestore: (snapshot: StoredProjectRecord) => void;
  onDiscard: () => void;
}

export const RecoveryDialog: React.FC<RecoveryDialogProps> = ({
  snapshot,
  onRestore,
  onDiscard,
}) => {
  return (
    <Dialog
      open={snapshot !== null}
      onOpenChange={(open) => {
        if (!open) onDiscard();
      }}
    >
      <DialogContent data-testid="recovery-dialog" className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <History className="h-4 w-4 text-[#a3e635]" />
            <span>Recover Unsaved Session?</span>
          </DialogTitle>
          <DialogDescription>
            An autosaved draft from a previous session was found in your browser.
          </DialogDescription>
        </DialogHeader>

        {snapshot && (
          <div className="flex items-center gap-3 rounded-none border border-[#2b303a] bg-[#13161b] p-2.5">
            <div className="checkerboard-dark flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-none border border-[#2b303a]">
              {snapshot.thumbnailDataUrl ? (
                <img
                  src={snapshot.thumbnailDataUrl}
                  alt={snapshot.name}
                  className="h-full w-full object-contain [image-rendering:pixelated]"
                />
              ) : (
                <Layers className="h-4 w-4 text-[#5b6474]" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold text-[#e8ecf2]">
                {snapshot.name}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 font-[var(--font-mono)] text-[10px] text-[#8f98a6]">
                <span>{snapshot.model === 'slim' ? 'Slim' : 'Classic'}</span>
                <span>·</span>
                <span>
                  {snapshot.layerCount} {snapshot.layerCount === 1 ? 'layer' : 'layers'}
                </span>
                <span>·</span>
                <span>{formatByteSize(snapshot.byteSize)}</span>
              </div>
              <div className="mt-0.5 text-[10px] text-[#7c8796]">
                Saved {formatRelativeTime(snapshot.updatedAt)}
              </div>
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={onDiscard}
            data-testid="recovery-discard-btn"
          >
            Start Fresh
          </Button>
          <Button
            variant="default"
            size="sm"
            onClick={() => snapshot && onRestore(snapshot)}
            data-testid="recovery-restore-btn"
          >
            Restore Session
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
