import React, { useEffect, useRef, useState } from 'react';
import { Axis3d, Grid3x3 } from 'lucide-react';
import { ColorPicker } from './ColorPicker';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { Slider } from './ui/slider';
import { Switch } from './ui/switch';
import { Tooltip, TooltipContent, TooltipLabel, TooltipTrigger } from './ui/tooltip';
import { SegmentedButton, SegmentedGroup } from './ui/segmented';
import { useEditorStore } from '../stores/editorStore';
import { backgroundPreviewBus } from '../engine/backgroundPreviewBus';
import type {
  BackgroundPreset,
  CameraViewPreset,
  LightingPreset,
} from '../types/skin';
import { cn } from '../lib/utils';
import { Grid3dSettings } from './ViewportAppearancePanels';

const LIGHTING_MODES: Array<{ id: LightingPreset; label: string; title: string }> = [
  {
    id: 'flat',
    label: 'Flat',
    title: 'Uniform illumination with exact texture colors (default)',
  },
  {
    id: 'soft',
    label: 'Soft',
    title: 'Gentle ambient fill with minimal directional shading',
  },
  {
    id: 'directional',
    label: 'Directional',
    title: 'Key and rim lighting with form shading',
  },
];

const BG_OPTIONS: Array<{ id: BackgroundPreset; label: string; swatch: string }> = [
  { id: 'graphite', label: 'Dark', swatch: '#121417' },
  { id: 'studio', label: 'Slate', swatch: '#23272f' },
  { id: 'sky', label: 'Sky', swatch: '#8bb8e8' },
  { id: 'checker', label: 'Alpha', swatch: 'checker' },
  { id: 'custom', label: 'Custom', swatch: 'custom' },
];

const CAMERA_VIEWS: Array<{ id: CameraViewPreset; label: string }> = [
  { id: 'front', label: 'Front' },
  { id: 'back', label: 'Back' },
  { id: 'left', label: 'Left' },
  { id: 'right', label: 'Right' },
  { id: 'top', label: 'Top' },
  { id: 'bottom', label: 'Bottom' },
];

/**
 * App-styled Custom Background color control. Dragging previews through
 * `backgroundPreviewBus` (scene-only, no store writes); the store is updated once on commit.
 */
const CustomBackgroundColorControl: React.FC<{ color: string }> = ({ color }) => {
  const updateViewport = useEditorStore((s) => s.updateViewport);
  const [open, setOpen] = useState(false);
  const swatchRef = useRef<HTMLSpanElement>(null);
  const hexRef = useRef<HTMLSpanElement>(null);

  // Keep the trigger readout live during a drag without re-rendering this component
  useEffect(() => {
    return backgroundPreviewBus.subscribe((hex) => {
      const shown = hex ?? useEditorStore.getState().viewport.customBackground;
      if (swatchRef.current) swatchRef.current.style.backgroundColor = shown;
      if (hexRef.current) hexRef.current.textContent = shown.toUpperCase();
    });
  }, []);

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) backgroundPreviewBus.clear();
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-testid="custom-background-color-trigger"
          aria-label={`Custom background color ${color.toUpperCase()}`}
          aria-expanded={open}
          className={cn(
            'flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-none border px-1.5 font-[var(--font-mono)] text-[10px] uppercase tabular-nums text-[#c5ccd7] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
            open
              ? 'border-[#84cc16]/80 bg-[#1c2418] shadow-[inset_0_-2px_0_0_#84cc16]'
              : 'border-[#2b303a] bg-[#121417] hover:border-[#3e4654] hover:bg-[#1a1e24]',
          )}
        >
          <span
            ref={swatchRef}
            className="h-2.5 w-2.5 shrink-0 rounded-none border border-[#e8ecf2]/85 shadow-sm"
            style={{ backgroundColor: color }}
            aria-hidden="true"
          />
          <span ref={hexRef}>{color.toUpperCase()}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="end"
        sideOffset={8}
        collisionPadding={8}
        data-color-picker-popover="background"
        className="w-[244px] max-w-[calc(100vw-24px)] p-2.5"
      >
        <div className="mb-2 flex items-center justify-between border-b border-[#262b34] pb-1.5">
          <span className="text-[11px] font-semibold text-[#e8ecf2]">Custom Background</span>
          <span className="font-[var(--font-mono)] text-[10px] uppercase tabular-nums text-[#7b8594]">
            BG
          </span>
        </div>
        <ColorPicker
          value={color}
          onPreview={(hex) => backgroundPreviewBus.emit(hex)}
          onCommit={(hex) => {
            updateViewport({ customBackground: hex });
            backgroundPreviewBus.clear();
          }}
        />
      </PopoverContent>
    </Popover>
  );
};

export const ViewSettingsPanel: React.FC = () => {
  const lighting = useEditorStore((s) => s.lighting);
  const viewport = useEditorStore((s) => s.viewport);
  const setLightingPreset = useEditorStore((s) => s.setLightingPreset);
  const updateViewport = useEditorStore((s) => s.updateViewport);
  const setBackgroundPreset = useEditorStore((s) => s.setBackgroundPreset);
  const requestCameraView = useEditorStore((s) => s.requestCameraView);

  return (
    <div className="space-y-3">
      {/* Lighting Mode */}
      <div className="space-y-1.5">
        <span className="text-[11px] font-medium text-[#8f98a6]">Lighting</span>
        <SegmentedGroup
          role="group"
          aria-label="Lighting mode"
          className="grid grid-cols-3"
        >
          {LIGHTING_MODES.map((mode) => (
            <Tooltip key={mode.id}>
              <TooltipTrigger asChild>
                <SegmentedButton
                  size="sm"
                  selected={lighting.preset === mode.id}
                  onClick={() => setLightingPreset(mode.id)}
                  aria-pressed={lighting.preset === mode.id}
                >
                  {mode.label}
                </SegmentedButton>
              </TooltipTrigger>
              <TooltipContent side="top">
                <TooltipLabel label={`${mode.label} Lighting`} description={mode.title} />
              </TooltipContent>
            </Tooltip>
          ))}
        </SegmentedGroup>
      </div>

      {/* 3D Pixel Grid */}
      <div className="space-y-2 border-t border-[#262b34] pt-2.5">
        <div className="flex items-center justify-between text-[11px]">
          <span className="flex items-center gap-1.5 text-[#c5ccd7]">
            <Grid3x3 className="h-3.5 w-3.5 text-[#8f98a6]" />
            <span>Pixel Grid</span>
          </span>
          <Switch
            checked={viewport.showPixelGrid3d}
            onCheckedChange={(checked) => updateViewport({ showPixelGrid3d: checked })}
            aria-label="Pixel Grid"
          />
        </div>
        {viewport.showPixelGrid3d && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px]">
              <span className="text-[#8f98a6]">Line Opacity</span>
              <span className="font-[var(--font-mono)] tabular-nums text-[#c5ccd7]">
                {Math.round(viewport.pixelGridOpacity3d * 100)}%
              </span>
            </div>
            <Slider
              value={[Math.round(viewport.pixelGridOpacity3d * 100)]}
              min={10}
              max={100}
              step={5}
              aria-label="Pixel grid opacity"
              onValueChange={([v]) => updateViewport({ pixelGridOpacity3d: v / 100 })}
            />
          </div>
        )}
        <Grid3dSettings gridOn={viewport.showPixelGrid3d} />
      </div>

      {/* Background */}
      <div className="space-y-1.5 border-t border-[#262b34] pt-2.5">
        <span className="text-[11px] font-medium text-[#8f98a6]">Background</span>
        <div className="grid grid-cols-5 gap-1">
          {BG_OPTIONS.map((bg) => (
            <Tooltip key={bg.id}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => setBackgroundPreset(bg.id)}
                  aria-pressed={viewport.backgroundPreset === bg.id}
                  className={cn(
                    'flex flex-col items-center gap-1 rounded-none border p-1 text-[9px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                    viewport.backgroundPreset === bg.id
                      ? 'border-[#84cc16]/80 bg-[#1c2418] text-[#bef264] font-semibold shadow-[inset_0_-2px_0_0_#84cc16]'
                      : 'border-[#2b303a] bg-[#14171c] text-[#98a2b1] font-medium hover:border-[#3e4654] hover:text-[#e8ecf2]',
                  )}
                >
                  <span
                    className={cn(
                      'h-3 w-full rounded-none border border-[#3a414e]',
                      bg.swatch === 'checker' && 'checkerboard-dark',
                    )}
                    style={
                      bg.swatch === 'checker'
                        ? undefined
                        : {
                            backgroundColor:
                              bg.swatch === 'custom'
                                ? viewport.customBackground
                                : bg.swatch,
                          }
                    }
                  />
                  <span>{bg.label}</span>
                </button>
              </TooltipTrigger>
              <TooltipContent side="top">
                <TooltipLabel label={`${bg.label} Background`} />
              </TooltipContent>
            </Tooltip>
          ))}
        </div>
        {viewport.backgroundPreset === 'custom' && (
          <div className="flex items-center justify-between pt-1 text-[11px]">
            <span className="text-[#8f98a6]">Custom Color</span>
            <CustomBackgroundColorControl color={viewport.customBackground} />
          </div>
        )}
      </div>

      {/* Viewport Guides */}
      <div className="space-y-2 pt-0.5">
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => updateViewport({ showGrid: !viewport.showGrid })}
            aria-pressed={viewport.showGrid}
            className={cn(
              'flex h-7 items-center justify-center gap-1.5 rounded-none border text-[10px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
              viewport.showGrid
                ? 'border-[#84cc16]/75 bg-[#1c2418] text-[#bef264] font-semibold shadow-[inset_0_-2px_0_0_#84cc16]'
                : 'border-[#2b303a] bg-[#14171c] text-[#8f98a6] font-medium hover:border-[#3e4654] hover:text-[#e8ecf2]',
            )}
          >
            <Grid3x3 className="h-3 w-3" />
            <span>Floor Grid</span>
          </button>
          <button
            type="button"
            onClick={() => updateViewport({ showAxes: !viewport.showAxes })}
            aria-pressed={viewport.showAxes}
            className={cn(
              'flex h-7 items-center justify-center gap-1.5 rounded-none border text-[10px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
              viewport.showAxes
                ? 'border-[#84cc16]/75 bg-[#1c2418] text-[#bef264] font-semibold shadow-[inset_0_-2px_0_0_#84cc16]'
                : 'border-[#2b303a] bg-[#14171c] text-[#8f98a6] font-medium hover:border-[#3e4654] hover:text-[#e8ecf2]',
            )}
          >
            <Axis3d className="h-3 w-3" />
            <span>Axes</span>
          </button>
        </div>
      </div>

      {/* Camera Views */}
      <div className="space-y-1.5 pt-0.5">
        <span className="text-[11px] font-medium text-[#8f98a6]">Camera</span>
        <div className="grid grid-cols-3 gap-1" role="group" aria-label="Camera views">
          {CAMERA_VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => requestCameraView(v.id)}
              className="h-6 rounded-none border border-[#2b303a] bg-[#14171c] text-[10px] font-medium text-[#98a2b1] transition-colors hover:border-[#3e4654] hover:bg-[#1e232b] hover:text-[#e8ecf2] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]"
            >
              {v.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
