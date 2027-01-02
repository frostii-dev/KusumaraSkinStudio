import React, { useEffect, useState } from 'react';
import { Contrast } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Button } from './ui/button';
import { SegmentedButton, SegmentedGroup } from './ui/segmented';
import {
  applyMakeOpaqueToActiveLayer,
  getMakeOpaqueBlockReason,
  previewMakeOpaqueCount,
  type MakeOpaqueScope,
} from '../engine/alphaWorkflow';
import { useSkinStore, getActivePaintTarget } from '../stores/skinStore';
import { useToolStore } from '../stores/toolStore';
import { useEditorStore } from '../stores/editorStore';

interface MakeOpaqueDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Make Opaque: converts translucent pixels (alpha 1–254) to fully opaque while keeping RGB.
 * Fully transparent pixels are never changed. "Apply" edits the layer pixels as one undo step;
 * "Add Alpha Layer" builds the same rule as a non-destructive adjustment layer.
 */
export const MakeOpaqueDialog: React.FC<MakeOpaqueDialogProps> = ({ open, onOpenChange }) => {
  const selection = useToolStore((s) => s.selection);
  const layerName = useSkinStore(
    (s) => s.layers.find((l) => l.id === s.selectedLayerId)?.name ?? 'No layer',
  );
  const [scope, setScope] = useState<MakeOpaqueScope>('layer');
  const [count, setCount] = useState(0);
  const [reason, setReason] = useState<string | null>(null);

  // Recompute the affected-pixel count whenever the dialog opens or its inputs change
  useEffect(() => {
    if (!open) return;
    const blocked = getMakeOpaqueBlockReason(scope);
    setReason(blocked);
    setCount(blocked ? 0 : previewMakeOpaqueCount(scope));
  }, [open, scope, selection, layerName]);

  const canApply = !reason && count > 0;
  const selectionAvailable = Boolean(selection);

  const handleApply = () => {
    const res = applyMakeOpaqueToActiveLayer(scope);
    if (!res.ok) {
      useEditorStore.getState().showToast(res.reason || 'Could not apply', 'error');
      return;
    }
    onOpenChange(false);
  };

  const handleAddAlphaLayer = () => {
    const skin = useSkinStore.getState();
    const id = skin.createAdjustmentLayer('alpha', 'Make Opaque');
    if (scope === 'selection' && selection) {
      skin.addLayerMask(id, 'selection', selection);
    }
    useEditorStore.getState().showToast('Added Make Opaque adjustment layer', 'success');
    onOpenChange(false);
  };

  const targetAvailable = Boolean(getActivePaintTarget());

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="make-opaque-dialog" className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Contrast className="h-4 w-4 text-[#a3e635]" />
            <span>Make Opaque</span>
          </DialogTitle>
          <DialogDescription>
            Translucent pixels (alpha 1–254) on{' '}
            <span className="font-medium text-[#e8ecf2]">{layerName}</span> become fully opaque.
            RGB is kept, and fully transparent pixels stay transparent.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-1">
          <div className="space-y-1.5">
            <span className="text-[11px] font-medium text-[#d5dce6]">Apply to</span>
            <SegmentedGroup aria-label="Make opaque scope">
              <SegmentedButton
                data-testid="make-opaque-scope-layer"
                selected={scope === 'layer'}
                onClick={() => setScope('layer')}
              >
                Entire layer
              </SegmentedButton>
              <SegmentedButton
                data-testid="make-opaque-scope-selection"
                selected={scope === 'selection'}
                disabled={!selectionAvailable}
                onClick={() => setScope('selection')}
              >
                Selection only
              </SegmentedButton>
            </SegmentedGroup>
          </div>

          <div
            data-testid="make-opaque-count"
            className="rounded-none border border-[#2b303a] bg-[#121417] px-2.5 py-2 text-[11px] text-[#c5ccd7]"
          >
            {reason ? (
              <span className="text-[#fca5a5]">{reason}</span>
            ) : count > 0 ? (
              <span>
                <span className="font-[var(--font-mono)] tabular-nums text-[#a3e635]">{count}</span>{' '}
                translucent pixel{count === 1 ? '' : 's'} will become opaque
              </span>
            ) : (
              <span>No translucent pixels in this scope</span>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-1.5 pt-1">
          <Button
            data-testid="make-opaque-apply-btn"
            variant="default"
            size="sm"
            disabled={!canApply}
            onClick={handleApply}
          >
            Apply to Layer (undoable)
          </Button>
          <Button
            data-testid="make-opaque-alpha-layer-btn"
            variant="secondary"
            size="sm"
            disabled={!targetAvailable || (scope === 'selection' && !selectionAvailable)}
            onClick={handleAddAlphaLayer}
          >
            Add Alpha Layer (non-destructive)
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
