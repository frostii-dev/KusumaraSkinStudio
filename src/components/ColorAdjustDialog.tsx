import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw, Sliders } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Button } from './ui/button';
import { Slider } from './ui/slider';
import { Tooltip, TooltipContent, TooltipLabel, TooltipTrigger } from './ui/tooltip';
import {
  applyColorAdjustToBuffer,
  DEFAULT_COLOR_ADJUST,
  isIdentityColorAdjust,
  type ColorAdjustParams,
} from '../engine/colorAdjust';
import { cloneBuffer } from '../engine/SkinTexture';
import { layerBuffers, useSkinStore } from '../stores/skinStore';
import { useEditorStore } from '../stores/editorStore';

interface ColorAdjustDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface SliderSpec {
  key: keyof ColorAdjustParams;
  label: string;
  min: number;
  max: number;
  suffix: string;
  gradient: string;
}

const SLIDERS: ReadonlyArray<SliderSpec> = [
  {
    key: 'hue',
    label: 'Hue',
    min: -180,
    max: 180,
    suffix: '°',
    gradient:
      'linear-gradient(90deg, #ff3b30, #ffcc00, #34c759, #00c7be, #007aff, #af52de, #ff3b30)',
  },
  {
    key: 'saturation',
    label: 'Saturation',
    min: -100,
    max: 100,
    suffix: '',
    gradient: 'linear-gradient(90deg, #64748b, #a3e635)',
  },
  {
    key: 'brightness',
    label: 'Brightness',
    min: -100,
    max: 100,
    suffix: '',
    gradient: 'linear-gradient(90deg, #111827, #6b7280, #f8fafc)',
  },
  {
    key: 'contrast',
    label: 'Contrast',
    min: -100,
    max: 100,
    suffix: '',
    gradient: 'linear-gradient(90deg, #52525b, #e4e4e7)',
  },
];

export const ColorAdjustDialog: React.FC<ColorAdjustDialogProps> = ({
  open,
  onOpenChange,
}) => {
  const [params, setParams] = useState<ColorAdjustParams>({ ...DEFAULT_COLOR_ADJUST });
  const targetLayerIdRef = useRef<string | null>(null);
  const originalBufferRef = useRef<Uint8ClampedArray | null>(null);
  const targetLayerNameRef = useRef<string>('Layer');
  const committedRef = useRef<boolean>(false);

  const selectedLayerId = useSkinStore((s) => s.selectedLayerId);
  const layers = useSkinStore((s) => s.layers);
  const showToast = useEditorStore((s) => s.showToast);

  const selectedLayer = layers.find((l) => l.id === selectedLayerId);

  // Capture exact pristine snapshot when opening; revert cleanly on close without Apply
  useEffect(() => {
    if (!open) {
      if (targetLayerIdRef.current && originalBufferRef.current && !committedRef.current) {
        useSkinStore
          .getState()
          .previewLayerBuffer(targetLayerIdRef.current, cloneBuffer(originalBufferRef.current));
      }
      targetLayerIdRef.current = null;
      originalBufferRef.current = null;
      committedRef.current = false;
      return;
    }

    const skinState = useSkinStore.getState();
    const layer = skinState.layers.find((l) => l.id === skinState.selectedLayerId);
    const buf = layer ? layerBuffers.get(layer.id) : null;
    if (!layer || !buf) {
      onOpenChange(false);
      return;
    }

    targetLayerIdRef.current = layer.id;
    targetLayerNameRef.current = layer.name;
    originalBufferRef.current = cloneBuffer(buf);
    committedRef.current = false;
    setParams({ ...DEFAULT_COLOR_ADJUST });
  }, [open, onOpenChange]);

  const applyLivePreview = (next: ColorAdjustParams) => {
    setParams(next);
    const layerId = targetLayerIdRef.current;
    const orig = originalBufferRef.current;
    if (!layerId || !orig) return;
    const adjusted = applyColorAdjustToBuffer(orig, next);
    useSkinStore.getState().previewLayerBuffer(layerId, adjusted);
  };

  const handleReset = () => {
    applyLivePreview({ ...DEFAULT_COLOR_ADJUST });
  };

  const handleCancel = () => {
    onOpenChange(false);
  };

  const handleApply = () => {
    const layerId = targetLayerIdRef.current;
    const orig = originalBufferRef.current;
    if (!layerId || !orig) {
      onOpenChange(false);
      return;
    }

    const nextBuffer = applyColorAdjustToBuffer(orig, params);
    const changed = useSkinStore
      .getState()
      .commitLayerBufferDiff(
        `Adjust Colors (${targetLayerNameRef.current})`,
        layerId,
        orig,
        nextBuffer,
      );
    committedRef.current = true;
    onOpenChange(false);
    if (changed) {
      showToast(`Adjusted colors on "${targetLayerNameRef.current}"`, 'success');
    }
  };

  const isIdentity = isIdentityColorAdjust(params);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="color-adjust-dialog"
        className="max-w-sm"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-[#a3e635]" />
            <span>Color Adjustments</span>
          </DialogTitle>
          <DialogDescription>
            Live preview on{' '}
            <span className="font-medium text-[#e8ecf2]">
              {selectedLayer?.name ?? targetLayerNameRef.current}
            </span>
            . Changes apply as a single undoable step.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          {SLIDERS.map((spec) => {
            const val = params[spec.key];
            const displayVal = val > 0 ? `+${val}${spec.suffix}` : `${val}${spec.suffix}`;
            return (
              <div key={spec.key} className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-[#d5dce6]">{spec.label}</span>
                  <div className="flex items-center gap-1.5">
                    <span
                      data-testid={`color-adjust-value-${spec.key}`}
                      className="min-w-[44px] text-right font-[var(--font-mono)] text-[11px] tabular-nums text-[#a3e635]"
                    >
                      {displayVal}
                    </span>
                    {val !== 0 && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button
                            type="button"
                            onClick={() => applyLivePreview({ ...params, [spec.key]: 0 })}
                            aria-label={`Reset ${spec.label}`}
                            className="flex h-4 w-4 items-center justify-center rounded-none border border-transparent text-[#7c8796] transition-colors hover:border-[#2f3642] hover:bg-[#242931] hover:text-[#e8ecf2] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]"
                          >
                            <RotateCcw className="h-2.5 w-2.5" />
                          </button>
                        </TooltipTrigger>
                        <TooltipContent side="top">
                          <TooltipLabel label={`Reset ${spec.label}`} />
                        </TooltipContent>
                      </Tooltip>
                    )}
                  </div>
                </div>
                <div
                  className="h-1 w-full rounded-none opacity-80"
                  style={{ background: spec.gradient }}
                  aria-hidden="true"
                />
                <Slider
                  aria-label={`${spec.label} adjustment`}
                  data-testid={`color-adjust-slider-${spec.key}`}
                  min={spec.min}
                  max={spec.max}
                  step={1}
                  value={[val]}
                  onValueChange={([nextVal]) =>
                    applyLivePreview({ ...params, [spec.key]: nextVal })
                  }
                />
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between pt-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={handleReset}
            disabled={isIdentity}
            data-testid="color-adjust-reset-btn"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset</span>
          </Button>

          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={handleCancel}
              data-testid="color-adjust-cancel-btn"
            >
              Cancel
            </Button>
            <Button
              variant="default"
              size="sm"
              onClick={handleApply}
              disabled={isIdentity}
              data-testid="color-adjust-apply-btn"
            >
              Apply
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
