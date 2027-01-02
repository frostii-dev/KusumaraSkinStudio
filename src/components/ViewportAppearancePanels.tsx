import React, { useState } from 'react';
import { RotateCcw, SlidersHorizontal } from 'lucide-react';
import { ColorPicker } from './ColorPicker';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { Slider } from './ui/slider';
import { Switch } from './ui/switch';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';
import { SegmentedButton, SegmentedGroup } from './ui/segmented';
import {
  BACKGROUND_PRESETS_2D,
  CHECKER_SIZE_OPTIONS,
  type CheckerSize,
} from '../engine/viewportAppearance';
import { useViewportAppearanceStore } from '../stores/viewportAppearanceStore';
import { cn } from '../lib/utils';

/*
 * Viewport appearance controls. 2D and 3D have separate state and separate reset buttons.
 * These change how the viewport is drawn only. They never touch skin pixels or exports.
 */

const LABEL = 'text-[10px] text-[#8f98a6]';
const ROW = 'flex items-center justify-between gap-2';
const SECTION = 'space-y-1.5 border-t border-[#262b34] pt-2.5';
const HEADING = 'text-[11px] font-medium text-[#8f98a6]';

const ResetButton: React.FC<{ onReset: () => void; label: string }> = ({ onReset, label }) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <button
        type="button"
        onClick={onReset}
        aria-label={label}
        className="flex h-5 items-center gap-1 rounded-none border border-[#2b303a] bg-[#121417] px-1.5 text-[10px] text-[#98a2b1] transition-colors hover:border-[#3e4654] hover:text-[#e8ecf2] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]"
      >
        <RotateCcw className="h-2.5 w-2.5" />
        <span>Reset</span>
      </button>
    </TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>
);

/** Colour swatch that opens the app's ColorPicker. Commits on change; no store writes while dragging. */
const ColorField: React.FC<{
  label: string;
  value: string;
  onChange: (hex: string) => void;
}> = ({ label, value, onChange }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className={ROW}>
      <span className={LABEL}>{label}</span>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={`${label} ${value.toUpperCase()}`}
            aria-expanded={open}
            className="flex h-6 items-center gap-1.5 rounded-none border border-[#2b303a] bg-[#121417] px-1.5 font-[var(--font-mono)] text-[10px] uppercase tabular-nums text-[#c5ccd7] hover:border-[#3e4654] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]"
          >
            <span
              className="h-2.5 w-2.5 border border-[#e8ecf2]/85"
              style={{ backgroundColor: value }}
              aria-hidden="true"
            />
            {value.toUpperCase()}
          </button>
        </PopoverTrigger>
        <PopoverContent side="left" align="start" sideOffset={8} collisionPadding={8} className="w-[244px] max-w-[calc(100vw-24px)] p-2.5">
          <div className="mb-2 border-b border-[#262b34] pb-1.5 text-[11px] font-semibold text-[#e8ecf2]">{label}</div>
          <ColorPicker value={value} onCommit={(hex) => onChange(hex)} />
        </PopoverContent>
      </Popover>
    </div>
  );
};

const SliderRow: React.FC<{
  label: string;
  valueText: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (v: number) => void;
}> = ({ label, valueText, min, max, step, value, onChange }) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between text-[10px]">
      <span className="text-[#8f98a6]">{label}</span>
      <span className="font-[var(--font-mono)] tabular-nums text-[#c5ccd7]">{valueText}</span>
    </div>
    <Slider
      value={[value]}
      min={min}
      max={max}
      step={step}
      aria-label={label}
      onValueChange={([v]) => onChange(v)}
    />
  </div>
);

/** 2D editor appearance: background, transparency checkerboard, pixel grid, background grid. */
const Appearance2dContent: React.FC = () => {
  const a = useViewportAppearanceStore((s) => s.appearance2d);
  const setBackground2d = useViewportAppearanceStore((s) => s.setBackground2d);
  const setChecker2d = useViewportAppearanceStore((s) => s.setChecker2d);
  const setGrid2d = useViewportAppearanceStore((s) => s.setGrid2d);
  const setBackgroundGrid2d = useViewportAppearanceStore((s) => s.setBackgroundGrid2d);
  const reset = useViewportAppearanceStore((s) => s.resetAppearance2d);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between border-b border-[#262b34] pb-1.5">
        <span className="text-[11px] font-semibold text-[#e8ecf2]">2D Appearance</span>
        <ResetButton onReset={reset} label="Reset 2D appearance to default" />
      </div>

      <div className="space-y-1.5">
        <span className={HEADING}>Background</span>
        <p className="text-[10px] leading-snug text-[#7b8594]">Sets the backdrop and the checkerboard tiles.</p>
        <div className="grid grid-cols-3 gap-1">
          {BACKGROUND_PRESETS_2D.map((p) => (
            <Tooltip key={p.id}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => setBackground2d(p.hex, p.light)}
                  aria-pressed={a.background === p.hex}
                  aria-label={`2D background ${p.label}`}
                  className={cn(
                    'flex items-center gap-1.5 rounded-none border px-1.5 py-1 text-[10px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                    a.background === p.hex
                      ? 'border-[#84cc16]/80 bg-[#1c2418] text-[#bef264] shadow-[inset_0_-2px_0_0_#84cc16]'
                      : 'border-[#2b303a] bg-[#14171c] text-[#98a2b1] hover:border-[#3e4654] hover:text-[#e8ecf2]',
                  )}
                >
                  <span className="h-2.5 w-2.5 shrink-0 border border-[#e8ecf2]/60" style={{ backgroundColor: p.hex }} aria-hidden="true" />
                  {p.label}
                </button>
              </TooltipTrigger>
              <TooltipContent>Solid background {p.hex.toUpperCase()}</TooltipContent>
            </Tooltip>
          ))}
        </div>
        <ColorField label="Custom" value={a.background} onChange={setBackground2d} />
      </div>

      <div className={SECTION}>
        <div className={ROW}>
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="text-[11px] text-[#c5ccd7]">Transparency checkerboard</span>
            </TooltipTrigger>
            <TooltipContent>Show a checkerboard behind transparent pixels. Off shows the solid background.</TooltipContent>
          </Tooltip>
          <Switch
            checked={a.checker.enabled}
            onCheckedChange={(on) => setChecker2d({ enabled: on })}
            aria-label="Transparency checkerboard"
          />
        </div>
        {a.checker.enabled && (
          <>
            <div className={ROW}>
              <span className={cn(LABEL, "whitespace-nowrap")}>Tile size</span>
              <SegmentedGroup role="radiogroup" aria-label="Checkerboard tile size">
                {CHECKER_SIZE_OPTIONS.map((size: CheckerSize) => (
                  <SegmentedButton
                    key={size}
                    role="radio"
                    aria-checked={a.checker.size === size}
                    selected={a.checker.size === size}
                    onClick={() => setChecker2d({ size })}
                    title={size === 0 ? 'Automatic: follows zoom' : `${size} px tiles`}
                  >
                    {size === 0 ? 'Auto' : size}
                  </SegmentedButton>
                ))}
              </SegmentedGroup>
            </div>
            <ColorField label="Light tile" value={a.checker.light} onChange={(hex) => setChecker2d({ light: hex })} />
            <ColorField label="Dark tile" value={a.checker.dark} onChange={(hex) => setChecker2d({ dark: hex })} />
            <SliderRow
              label="Checker contrast"
              valueText={`${Math.round(a.checker.contrast * 100)}%`}
              min={0}
              max={100}
              step={5}
              value={Math.round(a.checker.contrast * 100)}
              onChange={(v) => setChecker2d({ contrast: v / 100 })}
            />
          </>
        )}
      </div>

      <div className={SECTION}>
        <span className={HEADING}>Pixel grid</span>
        <p className="text-[10px] leading-snug text-[#7b8594]">
          Toggle the grid with the grid button in the toolbar. Lines sit on exact texel boundaries.
        </p>
        <ColorField label="Grid colour" value={a.grid.color} onChange={(hex) => setGrid2d({ color: hex })} />
        <SliderRow
          label="Grid opacity"
          valueText={`${Math.round(a.grid.opacity * 100)}%`}
          min={0}
          max={100}
          step={1}
          value={Math.round(a.grid.opacity * 100)}
          onChange={(v) => setGrid2d({ opacity: v / 100 })}
        />
        <div className={ROW}>
          <span className={LABEL}>Line thickness</span>
          <SegmentedGroup role="radiogroup" aria-label="Grid line thickness">
            {([1, 2, 3] as const).map((t) => (
              <SegmentedButton
                key={t}
                role="radio"
                aria-checked={a.grid.thickness === t}
                selected={a.grid.thickness === t}
                onClick={() => setGrid2d({ thickness: t })}
              >
                {t}px
              </SegmentedButton>
            ))}
          </SegmentedGroup>
        </div>
        <div className={ROW}>
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="text-[11px] text-[#c5ccd7]">Auto zoom visibility</span>
            </TooltipTrigger>
            <TooltipContent>Show the grid from 4x zoom (when texels are readable). Off shows it from 2x.</TooltipContent>
          </Tooltip>
          <Switch
            checked={a.grid.autoZoom}
            onCheckedChange={(on) => setGrid2d({ autoZoom: on })}
            aria-label="Auto zoom grid visibility"
          />
        </div>
      </div>

      <div className={SECTION}>
        <div className={ROW}>
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="text-[11px] text-[#c5ccd7]">Background grid</span>
            </TooltipTrigger>
            <TooltipContent>Faint lines every 8 texels, drawn under the texture. Not part of the skin.</TooltipContent>
          </Tooltip>
          <Switch
            checked={a.backgroundGrid}
            onCheckedChange={setBackgroundGrid2d}
            aria-label="Background grid"
          />
        </div>
      </div>
    </div>
  );
};

/** Compact 2D appearance button for the 2D editor toolbar. */
export const Appearance2dPopover: React.FC = () => {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label="2D appearance"
              aria-expanded={open}
              className={cn(
                'flex h-6 w-6 items-center justify-center rounded-none border transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                open
                  ? 'border-[#84cc16]/80 bg-[#1c2418] text-[#bef264] shadow-[inset_0_-2px_0_0_#84cc16]'
                  : 'border-[#2b303a] bg-[#121417] text-[#8f98a6] hover:border-[#3e4654] hover:bg-[#1a1e24] hover:text-[#e8ecf2]',
              )}
            >
              <SlidersHorizontal className="h-3 w-3" />
            </button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>2D background, checkerboard and grid</TooltipContent>
      </Tooltip>
      <PopoverContent
        side="top"
        align="end"
        sideOffset={8}
        collisionPadding={8}
        className="max-h-[70vh] w-[276px] max-w-[calc(100vw-24px)] overflow-y-auto p-3"
      >
        <Appearance2dContent />
      </PopoverContent>
    </Popover>
  );
};

/** 3D pixel-grid appearance. Rendered inside the 3D View settings popover. */
export const Grid3dSettings: React.FC<{ gridOn: boolean }> = ({ gridOn }) => {
  const g = useViewportAppearanceStore((s) => s.grid3d);
  const setGrid3d = useViewportAppearanceStore((s) => s.setGrid3d);
  const resetGrid3d = useViewportAppearanceStore((s) => s.resetGrid3d);
  if (!gridOn) return null;
  return (
    <div className="mt-2 space-y-2 border-t border-[#262b34] pt-2.5">
      <div className="flex items-center justify-between">
        <span className={HEADING}>3D grid style</span>
        <ResetButton onReset={resetGrid3d} label="Reset 3D grid style to default" />
      </div>
      <div className={ROW}>
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="text-[10px] text-[#8f98a6]">Colour</span>
          </TooltipTrigger>
          <TooltipContent>Adaptive picks light or dark lines per texel. Custom uses one colour.</TooltipContent>
        </Tooltip>
        <SegmentedGroup role="radiogroup" aria-label="3D grid colour mode">
          <SegmentedButton
            role="radio"
            aria-checked={g.color === null}
            selected={g.color === null}
            onClick={() => setGrid3d({ color: null })}
          >
            Adaptive
          </SegmentedButton>
          <SegmentedButton
            role="radio"
            aria-checked={g.color !== null}
            selected={g.color !== null}
            onClick={() => setGrid3d({ color: g.color ?? '#ffffff' })}
          >
            Custom
          </SegmentedButton>
        </SegmentedGroup>
      </div>
      {g.color !== null && (
        <ColorField label="Line colour" value={g.color} onChange={(hex) => setGrid3d({ color: hex })} />
      )}
      <SliderRow
        label="Line thickness"
        valueText={`${g.thickness.toFixed(1)} px`}
        min={0.5}
        max={3}
        step={0.5}
        value={g.thickness}
        onChange={(v) => setGrid3d({ thickness: v })}
      />
      <div className={ROW}>
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="text-[10px] text-[#8f98a6]">Fade when far away</span>
          </TooltipTrigger>
          <TooltipContent>Fades the grid out when texels shrink to a pixel or two, to avoid moire.</TooltipContent>
        </Tooltip>
        <Switch
          checked={g.autoFade}
          onCheckedChange={(on) => setGrid3d({ autoFade: on })}
          aria-label="Fade 3D grid when far away"
        />
      </div>
    </div>
  );
};
