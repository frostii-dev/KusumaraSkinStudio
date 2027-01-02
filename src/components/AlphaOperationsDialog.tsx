import React, { useEffect, useState } from 'react';
import { AlertTriangle, Contrast } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Button } from './ui/button';
import { SegmentedButton, SegmentedGroup } from './ui/segmented';
import { Tooltip, TooltipContent, TooltipLabel, TooltipTrigger } from './ui/tooltip';
import {
  applyAlphaOperation,
  getAlphaOperationBlockReason,
  previewAlphaOperationCount,
  type AlphaScope,
} from '../engine/alphaWorkflow';
import { ALPHA_OPERATION_LABELS, type AlphaOperation } from '../engine/alphaRule';
import { useSkinStore, getActivePaintTarget } from '../stores/skinStore';
import { useToolStore } from '../stores/toolStore';
import { useEditorStore } from '../stores/editorStore';
import { cn } from '../lib/utils';

interface AlphaOperationsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface OperationInfo {
  id: AlphaOperation;
  description: string;
  tooltip: string;
  destructiveWarning?: string;
}

const OPERATIONS: OperationInfo[] = [
  {
    id: 'make-opaque',
    description: 'Alpha 1–254 becomes 255. RGB is kept. Transparent pixels stay hidden.',
    tooltip: 'Partially transparent pixels become fully opaque. Fully transparent pixels are not changed.',
  },
  {
    id: 'remove-translucency',
    description: 'Alpha 1–254 becomes 0 (fully transparent). Opaque pixels are not changed.',
    tooltip: 'Partially transparent pixels become fully transparent. Opaque and transparent pixels are not changed.',
  },
  {
    id: 'remove-all-transparency',
    description: 'Every pixel below 255, including fully transparent ones, becomes opaque.',
    tooltip:
      'Makes all non-opaque pixels opaque. Invisible pixels become visible, so use this only when you want the whole area filled.',
    destructiveWarning:
      'Fully transparent pixels become visible. Their stored colour (often black) will appear.',
  },
];

const SCOPES: Array<{ id: AlphaScope; label: string; tooltip: string }> = [
  { id: 'layer', label: 'Entire layer', tooltip: 'Apply to every pixel of the active raster layer.' },
  {
    id: 'selection',
    label: 'Selection',
    tooltip: 'Apply only to pixels inside the current selection.',
  },
  {
    id: 'all-visible',
    label: 'All visible',
    tooltip: 'Apply to every visible, unlocked raster layer as one undo step. Layer masks are respected.',
  },
];

/**
 * Alpha Operations: Make Opaque, Remove Translucency, and Remove All Transparency on raster
 * pixels. Each operation is one undoable step. Make Opaque can also be added as a
 * non-destructive Alpha adjustment layer.
 */
export const AlphaOperationsDialog: React.FC<AlphaOperationsDialogProps> = ({ open, onOpenChange }) => {
  const selection = useToolStore((s) => s.selection);
  const layerName = useSkinStore(
    (s) => s.layers.find((l) => l.id === s.selectedLayerId)?.name ?? 'No layer',
  );
  const [operation, setOperation] = useState<AlphaOperation>('make-opaque');
  const [scope, setScope] = useState<AlphaScope>('layer');
  const [count, setCount] = useState(0);
  const [reason, setReason] = useState<string | null>(null);

  // Recount whenever the dialog opens or an input changes. Nothing is applied until Apply.
  useEffect(() => {
    if (!open) return;
    const blocked = getAlphaOperationBlockReason(scope);
    setReason(blocked);
    setCount(blocked ? 0 : previewAlphaOperationCount(operation, scope));
  }, [open, operation, scope, selection, layerName]);

  const info = OPERATIONS.find((o) => o.id === operation) ?? OPERATIONS[0];
  const canApply = !reason && count > 0;
  const selectionAvailable = Boolean(selection);

  const handleApply = () => {
    const res = applyAlphaOperation(operation, scope);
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

  const targetAvailable = Boolean(getActivePaintTarget()) || scope === 'all-visible';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="alpha-operations-dialog" className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Contrast className="h-4 w-4 text-[#a3e635]" />
            <span>Alpha Operations</span>
          </DialogTitle>
          <DialogDescription>
            Alpha-only changes. RGB is kept. Target:{' '}
            <span className="font-medium text-[#e8ecf2]">{layerName}</span>
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-1">
          {/* Operation choice */}
          <div className="space-y-1.5">
            <span className="text-[11px] font-medium text-[#d5dce6]">Operation</span>
            <div className="grid grid-cols-1 gap-1.5" role="radiogroup" aria-label="Alpha operation">
              {OPERATIONS.map((op) => {
                const active = op.id === operation;
                return (
                  <Tooltip key={op.id}>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={active}
                        data-testid={`alpha-op-${op.id}`}
                        onClick={() => setOperation(op.id)}
                        className={cn(
                          'flex w-full flex-col items-start gap-0.5 rounded-none border px-2.5 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                          active
                            ? 'border-[#84cc16]/70 bg-[#1c2418] shadow-[inset_2px_0_0_0_#84cc16]'
                            : 'border-[#2b303a] bg-[#14171c] hover:border-[#3e4654]',
                        )}
                      >
                        <span
                          className={cn(
                            'text-[11px] font-semibold',
                            active ? 'text-[#bef264]' : 'text-[#c5ccd7]',
                          )}
                        >
                          {ALPHA_OPERATION_LABELS[op.id]}
                        </span>
                        <span className="text-[10px] leading-snug text-[#8f98a6]">
                          {op.description}
                        </span>
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="left">
                      <TooltipLabel label={ALPHA_OPERATION_LABELS[op.id]} description={op.tooltip} />
                    </TooltipContent>
                  </Tooltip>
                );
              })}
            </div>
            {info.destructiveWarning && (
              <div
                role="alert"
                data-testid="alpha-destructive-warning"
                className="flex items-start gap-1.5 rounded-none border border-[#7f1d1d] bg-[#2a1214] px-2 py-1.5 text-[10px] leading-snug text-[#fca5a5]"
              >
                <AlertTriangle className="mt-px h-3 w-3 shrink-0" aria-hidden="true" />
                <span>{info.destructiveWarning}</span>
              </div>
            )}
          </div>

          {/* Scope */}
          <div className="space-y-1.5">
            <span className="text-[11px] font-medium text-[#d5dce6]">Apply to</span>
            <SegmentedGroup aria-label="Alpha operation scope">
              {SCOPES.map((s) => {
                const disabled = s.id === 'selection' && !selectionAvailable;
                return (
                  <Tooltip key={s.id}>
                    <TooltipTrigger asChild>
                      <span className="block">
                        <SegmentedButton
                          data-testid={`alpha-scope-${s.id}`}
                          selected={scope === s.id}
                          disabled={disabled}
                          onClick={() => setScope(s.id)}
                        >
                          {s.label}
                        </SegmentedButton>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="top">
                      <TooltipLabel
                        label={s.label}
                        description={disabled ? 'Make a selection first' : s.tooltip}
                      />
                    </TooltipContent>
                  </Tooltip>
                );
              })}
            </SegmentedGroup>
          </div>

          {/* Preview */}
          <div
            data-testid="alpha-count"
            className="rounded-none border border-[#2b303a] bg-[#121417] px-2.5 py-2 text-[11px] text-[#c5ccd7]"
          >
            {reason ? (
              <span className="text-[#fca5a5]">{reason}</span>
            ) : count > 0 ? (
              <span>
                <span className="font-[var(--font-mono)] tabular-nums text-[#a3e635]">{count}</span>{' '}
                pixel{count === 1 ? '' : 's'} will change
              </span>
            ) : (
              <span>No pixels would change in this scope</span>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-1.5 pt-1">
          <Button
            data-testid="alpha-apply-btn"
            variant="default"
            size="sm"
            disabled={!canApply}
            onClick={handleApply}
          >
            Apply {ALPHA_OPERATION_LABELS[operation]} (undoable)
          </Button>
          {operation === 'make-opaque' && (
            <Button
              data-testid="make-opaque-alpha-layer-btn"
              variant="secondary"
              size="sm"
              disabled={!targetAvailable || (scope === 'selection' && !selectionAvailable)}
              onClick={handleAddAlphaLayer}
            >
              Add Alpha Layer (non-destructive)
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};
