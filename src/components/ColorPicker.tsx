import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ClipboardPaste, Copy, Pipette, Plus, X } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipLabel, TooltipTrigger } from './ui/tooltip';
import { Input } from './ui/input';
import { hexToRgba, hsvToRgb, isValidHex, rgbToHex, rgbToHsv } from '../engine/colorUtils';
import { colorPreviewBus } from '../engine/colorPreviewBus';
import { parseClipboardHex } from '../engine/floatingPanel';
import { useToolStore } from '../stores/toolStore';
import { useEditorStore } from '../stores/editorStore';
import { openContextMenuFromEvent } from '../stores/contextMenuStore';
import { buildColorSwatchContextMenu } from '../engine/contextMenuBuilders';
import type { WorkspacePaneId } from '../types/skin';
import { cn } from '../lib/utils';

const RecentColorsGrid = React.memo<{
  recentColors: string[];
  onSelect: (hex: string) => void;
  onSwatchContextMenu: (e: React.MouseEvent<HTMLButtonElement>, hex: string) => void;
}>(({ recentColors, onSelect, onSwatchContextMenu }) => {
  if (recentColors.length === 0) return null;
  return (
    <div className="space-y-1">
      <div className="text-[10px] font-medium text-[#8f98a6]">Recent</div>
      <div className="grid grid-cols-8 gap-1">
        {recentColors.map((hex) => (
          <Tooltip key={hex}>
            <TooltipTrigger asChild>
              <button
                type="button"
                data-recent-swatch={hex}
                onClick={() => onSelect(hex)}
                onContextMenu={(e) => onSwatchContextMenu(e, hex)}
                aria-label={`Use recent color ${hex}`}
                className="h-5 w-full rounded-none border border-[#2b303a] transition-transform hover:scale-110 hover:border-[#e8ecf2] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]"
                style={{ backgroundColor: hex }}
              />
            </TooltipTrigger>
            <TooltipContent side="top">
              <TooltipLabel label={hex.toUpperCase()} description="Right-click for options" />
            </TooltipContent>
          </Tooltip>
        ))}
      </div>
    </div>
  );
});
RecentColorsGrid.displayName = 'RecentColorsGrid';

const CustomPaletteGrid = React.memo<{
  customPalette: string[];
  activeHex: string;
  onSelect: (hex: string) => void;
  onRemove: (hex: string) => void;
  onAddCurrent: () => void;
  onSwatchContextMenu: (e: React.MouseEvent<HTMLButtonElement>, hex: string) => void;
}>(({ customPalette, activeHex, onSelect, onRemove, onAddCurrent, onSwatchContextMenu }) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between">
      <span className="text-[10px] font-medium text-[#8f98a6]">Palette</span>
      <button
        type="button"
        onClick={onAddCurrent}
        aria-label="Add current color to palette"
        className="flex h-5 items-center gap-1 rounded-none border border-transparent px-1.5 text-[10px] font-medium text-[#98a2b1] hover:border-[#2b303a] hover:bg-[#242931] hover:text-[#a3e635] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]"
      >
        <Plus className="h-3 w-3" />
        <span>Add</span>
      </button>
    </div>
    <div className="grid grid-cols-8 gap-1">
      {customPalette.map((hex) => (
        <div key={hex} className="group relative">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                data-palette-swatch={hex}
                onClick={() => onSelect(hex)}
                aria-label={`Select palette color ${hex}`}
                onContextMenu={(e) => onSwatchContextMenu(e, hex)}
                className={`h-5 w-full rounded-none border transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16] ${
                  activeHex.toLowerCase() === hex.toLowerCase()
                    ? 'border-[#e8ecf2] ring-1 ring-[#84cc16]'
                    : 'border-[#2b303a]'
                }`}
                style={{ backgroundColor: hex }}
              />
            </TooltipTrigger>
            <TooltipContent side="top">
              <TooltipLabel label={hex.toUpperCase()} description="Right-click for options" />
            </TooltipContent>
          </Tooltip>
          <button
            type="button"
            onClick={() => onRemove(hex)}
            aria-label={`Remove ${hex} from palette`}
            className="absolute -right-1 -top-1 hidden h-3 w-3 items-center justify-center rounded-none border border-[#3a414e] bg-[#121417] text-[#e8ecf2] hover:border-[#ef4444] hover:text-[#fca5a5] group-hover:flex"
          >
            <X className="h-2 w-2" />
          </button>
        </div>
      ))}
    </div>
  </div>
));
CustomPaletteGrid.displayName = 'CustomPaletteGrid';

export interface ColorPickerProps {
  /** Shared foreground picker pane (uncontrolled mode only). */
  pane?: WorkspacePaneId;
  /**
   * Controlled mode (e.g. Custom Background). When `value` is provided the picker edits
   * that color instead of the shared foreground color, and foreground-only tools
   * (eyedropper, paste, recent, palette) are hidden.
   */
  value?: string;
  /** Receives rAF-throttled transient colors during drags (controlled mode). */
  onPreview?: (hex: string) => void;
  /** Receives the committed color (controlled mode). */
  onCommit?: (hex: string) => void;
}

export const ColorPicker: React.FC<ColorPickerProps> = ({ pane, value, onPreview, onCommit }) => {
  const activePane = useEditorStore((s) => s.activePane);
  const targetPane = pane ?? activePane;
  const storePrimaryColor = useToolStore((s) => s.primaryColor);
  const controlled = value !== undefined;
  const primaryColor = controlled ? value : storePrimaryColor;
  const activeTool = useToolStore((s) =>
    targetPane === '3d' ? s.activeTool3d : s.activeTool2d,
  );
  const recentColors = useToolStore((s) => s.recentColors);
  const customPalette = useToolStore((s) => s.customPalette);
  const setPrimaryColor = useToolStore((s) => s.setPrimaryColor);
  const setSecondaryColor = useToolStore((s) => s.setSecondaryColor);
  const swapColors = useToolStore((s) => s.swapColors);
  const setToolForPane = useToolStore((s) => s.setToolForPane);
  const setInteractionMode = useEditorStore((s) => s.setInteractionMode);
  const addPaletteColor = useToolStore((s) => s.addPaletteColor);
  const removePaletteColor = useToolStore((s) => s.removePaletteColor);
  const showToast = useEditorStore((s) => s.showToast);

  const initialRgba = hexToRgba(primaryColor);
  const [hsv, setHsv] = useState(() => rgbToHsv(initialRgba.r, initialRgba.g, initialRgba.b));
  const [hexInput, setHexInput] = useState(primaryColor.toUpperCase());
  const [copied, setCopied] = useState(false);

  // Latest props/state readable from stable callbacks and rAF without re-creating them
  const controlledRef = useRef(controlled);
  controlledRef.current = controlled;
  const onPreviewRef = useRef(onPreview);
  onPreviewRef.current = onPreview;
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;
  const primaryRef = useRef(primaryColor);
  primaryRef.current = primaryColor;

  // Refs for zero-re-render 60fps imperative drag updates
  const svBoxRef = useRef<HTMLDivElement>(null);
  const svThumbRef = useRef<HTMLDivElement>(null);
  const previewSwatchRef = useRef<HTMLDivElement>(null);
  const previewHexTextRef = useRef<HTMLSpanElement>(null);
  const hueInputRef = useRef<HTMLInputElement>(null);
  const hexInputRef = useRef<HTMLInputElement>(null);
  const rInputRef = useRef<HTMLInputElement>(null);
  const gInputRef = useRef<HTMLInputElement>(null);
  const bInputRef = useRef<HTMLInputElement>(null);

  const hsvRef = useRef(hsv);
  const liveHexRef = useRef(primaryColor.toLowerCase());
  const svRectRef = useRef<DOMRect | null>(null);
  const draggingSvRef = useRef(false);
  const draggingHueRef = useRef(false);
  const rafIdRef = useRef<number | null>(null);
  const pendingHsvRef = useRef<{ h: number; s: number; v: number } | null>(null);

  const paintDomFromHsv = useCallback((h: number, s: number, v: number) => {
    const rgb = hsvToRgb(h, s, v);
    const hex = rgbToHex(rgb.r, rgb.g, rgb.b);
    const pureHue = hsvToRgb(h, 1, 1);
    const pureHueHex = rgbToHex(pureHue.r, pureHue.g, pureHue.b);

    hsvRef.current = { h, s, v };
    liveHexRef.current = hex;

    if (svBoxRef.current) {
      svBoxRef.current.style.backgroundColor = pureHueHex;
    }
    if (svThumbRef.current) {
      svThumbRef.current.style.left = `${s * 100}%`;
      svThumbRef.current.style.top = `${(1 - v) * 100}%`;
    }
    if (previewSwatchRef.current) {
      previewSwatchRef.current.style.backgroundColor = hex;
      previewSwatchRef.current.setAttribute(
        'aria-label',
        `${controlledRef.current ? 'Current color' : 'Current foreground color'} ${hex.toUpperCase()}`,
      );
    }
    if (previewHexTextRef.current) {
      previewHexTextRef.current.textContent = hex.toUpperCase();
    }
    if (hexInputRef.current && document.activeElement !== hexInputRef.current) {
      hexInputRef.current.value = hex.toUpperCase();
    }
    if (rInputRef.current && document.activeElement !== rInputRef.current) {
      rInputRef.current.value = String(rgb.r);
    }
    if (gInputRef.current && document.activeElement !== gInputRef.current) {
      gInputRef.current.value = String(rgb.g);
    }
    if (bInputRef.current && document.activeElement !== bInputRef.current) {
      bInputRef.current.value = String(rgb.b);
    }
    if (hueInputRef.current && !draggingHueRef.current) {
      hueInputRef.current.value = String(Math.round(h));
    }

    // Broadcast transient color. Controlled pickers publish to their own channel; the shared
    // foreground picker feeds swatches & 2D/3D brush cursor overlays (zero React re-renders).
    if (controlledRef.current) {
      onPreviewRef.current?.(hex);
    } else {
      colorPreviewBus.emit(hex);
    }
  }, []);

  const scheduleTransientHsv = useCallback(
    (h: number, s: number, v: number) => {
      pendingHsvRef.current = { h, s, v };
      if (rafIdRef.current !== null) return;
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = null;
        const next = pendingHsvRef.current;
        if (!next) return;
        pendingHsvRef.current = null;
        paintDomFromHsv(next.h, next.s, next.v);
      });
    },
    [paintDomFromHsv],
  );

  const applyColor = useCallback(
    (hex: string, recordRecent: boolean) => {
      if (controlledRef.current) {
        onCommitRef.current?.(hex);
      } else {
        setPrimaryColor(hex, recordRecent);
      }
    },
    [setPrimaryColor],
  );

  const commitLiveColor = useCallback(
    (recordRecent = true) => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      if (pendingHsvRef.current) {
        const next = pendingHsvRef.current;
        pendingHsvRef.current = null;
        paintDomFromHsv(next.h, next.s, next.v);
      }
      const finalHex = liveHexRef.current;
      setHsv(hsvRef.current);
      setHexInput(finalHex.toUpperCase());
      if (controlledRef.current) {
        if (finalHex !== primaryRef.current.toLowerCase()) applyColor(finalHex, recordRecent);
        return;
      }
      colorPreviewBus.clear();
      if (finalHex !== useToolStore.getState().primaryColor.toLowerCase()) {
        setPrimaryColor(finalHex, recordRecent);
      }
    },
    [paintDomFromHsv, setPrimaryColor, applyColor],
  );

  // Sync external color updates (eyedropper, swap, swatch click, presets)
  useEffect(() => {
    if (draggingSvRef.current || draggingHueRef.current) return;
    const normalized = primaryColor.toLowerCase();
    // Our own commit already synced local state; re-deriving HSV from 8-bit RGB here would
    // lose hue at low brightness/saturation and snap the hue slider.
    if (normalized === liveHexRef.current) return;
    liveHexRef.current = normalized;
    const nextRgba = hexToRgba(normalized);
    const nextHsv = rgbToHsv(nextRgba.r, nextRgba.g, nextRgba.b);
    const mergedHsv = {
      h: nextHsv.s < 0.01 || nextHsv.v < 0.01 ? hsvRef.current.h : nextHsv.h,
      s: nextHsv.s,
      v: nextHsv.v,
    };
    hsvRef.current = mergedHsv;
    setHsv(mergedHsv);
    setHexInput(normalized.toUpperCase());
    if (previewSwatchRef.current) {
      previewSwatchRef.current.style.backgroundColor = normalized;
    }
    if (previewHexTextRef.current) {
      previewHexTextRef.current.textContent = normalized.toUpperCase();
    }
    if (svBoxRef.current) {
      const pure = hsvToRgb(mergedHsv.h, 1, 1);
      svBoxRef.current.style.backgroundColor = rgbToHex(pure.r, pure.g, pure.b);
    }
    if (svThumbRef.current) {
      svThumbRef.current.style.left = `${mergedHsv.s * 100}%`;
      svThumbRef.current.style.top = `${(1 - mergedHsv.v) * 100}%`;
    }
    if (hueInputRef.current) {
      hueInputRef.current.value = String(Math.round(mergedHsv.h));
    }
    if (hexInputRef.current && document.activeElement !== hexInputRef.current) {
      hexInputRef.current.value = normalized.toUpperCase();
    }
    if (rInputRef.current && document.activeElement !== rInputRef.current) {
      rInputRef.current.value = String(nextRgba.r);
    }
    if (gInputRef.current && document.activeElement !== gInputRef.current) {
      gInputRef.current.value = String(nextRgba.g);
    }
    if (bInputRef.current && document.activeElement !== bInputRef.current) {
      bInputRef.current.value = String(nextRgba.b);
    }
  }, [primaryColor]);

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      colorPreviewBus.clear();
    };
  }, []);

  const updateSvFromPointer = (clientX: number, clientY: number) => {
    const rect = svRectRef.current ?? svBoxRef.current?.getBoundingClientRect() ?? null;
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    const s = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const v = Math.max(0, Math.min(1, 1 - (clientY - rect.top) / rect.height));
    scheduleTransientHsv(hsvRef.current.h, s, v);
  };

  const handleSvPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    svRectRef.current = e.currentTarget.getBoundingClientRect();
    draggingSvRef.current = true;
    updateSvFromPointer(e.clientX, e.clientY);
  };

  const handleSvPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingSvRef.current) return;
    updateSvFromPointer(e.clientX, e.clientY);
  };

  const handleSvPointerUp = () => {
    if (!draggingSvRef.current) return;
    draggingSvRef.current = false;
    svRectRef.current = null;
    commitLiveColor(true);
  };

  const handleHuePointerDown = () => {
    draggingHueRef.current = true;
  };

  const handleHueChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const h = Number(e.target.value);
    if (draggingHueRef.current) {
      scheduleTransientHsv(h, hsvRef.current.s, hsvRef.current.v);
    } else {
      // Keyboard arrow stepping commits directly
      paintDomFromHsv(h, hsvRef.current.s, hsvRef.current.v);
      commitLiveColor(false);
    }
  };

  const handleHuePointerUp = () => {
    if (!draggingHueRef.current) return;
    draggingHueRef.current = false;
    commitLiveColor(true);
  };

  const handleHexChange = (val: string) => {
    const upper = val.toUpperCase();
    setHexInput(upper);
    if (isValidHex(upper)) {
      const normalized = upper.startsWith('#') ? upper : `#${upper}`;
      const c = hexToRgba(normalized);
      applyColor(rgbToHex(c.r, c.g, c.b), false);
    }
  };

  const handleRgbChange = (channel: 'r' | 'g' | 'b', raw: string) => {
    const num = parseInt(raw, 10);
    if (Number.isNaN(num)) return;
    const clamped = Math.max(0, Math.min(255, num));
    const current = hexToRgba(liveHexRef.current);
    const next = { ...current, [channel]: clamped };
    applyColor(rgbToHex(next.r, next.g, next.b), false);
  };

  const handleCopyHex = async () => {
    const upper = liveHexRef.current.toUpperCase();
    try {
      await navigator.clipboard.writeText(upper);
      setCopied(true);
      showToast(`Copied ${upper}`, 'success');
      window.setTimeout(() => setCopied(false), 1200);
    } catch {
      showToast(`HEX: ${upper}`, 'neutral');
    }
  };

  const handlePasteHex = async () => {
    try {
      const text = await navigator.clipboard.readText();
      const parsed = parseClipboardHex(text);
      if (!parsed) {
        showToast('Clipboard does not contain a valid HEX color', 'error');
        return;
      }
      applyColor(parsed, true);
      showToast(`Applied ${parsed.toUpperCase()}`, 'success');
    } catch {
      showToast('Paste unavailable — type HEX directly in the input', 'neutral');
    }
  };

  const handleSelectSwatch = useCallback(
    (hex: string) => {
      colorPreviewBus.clear();
      setPrimaryColor(hex, true);
    },
    [setPrimaryColor],
  );

  const handleAddCurrent = useCallback(() => {
    addPaletteColor(liveHexRef.current);
  }, [addPaletteColor]);

  const handleRemovePalette = useCallback(
    (hex: string) => {
      removePaletteColor(hex);
    },
    [removePaletteColor],
  );

  const openColorMenu = useCallback(
    (
      e: React.MouseEvent<HTMLElement>,
      source: 'palette' | 'recent' | 'foreground',
      hex: string,
    ) => {
      openContextMenuFromEvent(e, 'color-swatch', () =>
        buildColorSwatchContextMenu({
          source,
          hex,
          primaryHex: liveHexRef.current,
          onUseForeground: () => handleSelectSwatch(hex),
          onUseBackground: () => {
            setSecondaryColor(hex);
            showToast(`Background set to ${hex.toUpperCase()}`, 'neutral');
          },
          onCopyHex: async () => {
            const upper = hex.toUpperCase();
            try {
              await navigator.clipboard.writeText(upper);
              showToast(`Copied ${upper}`, 'success');
            } catch {
              showToast(`HEX: ${upper}`, 'neutral');
            }
          },
          onPasteHex: source === 'foreground' ? handlePasteHex : undefined,
          onAddCurrentToPalette: () => addPaletteColor(liveHexRef.current),
          onAddThisToPalette: source === 'recent' ? () => addPaletteColor(hex) : undefined,
          onRemoveFromPalette:
            source === 'palette' ? () => handleRemovePalette(hex) : undefined,
          onSwapColors: swapColors,
          onResetDefaultColor: () => {
            colorPreviewBus.clear();
            setPrimaryColor('#84cc16', true);
          },
        }),
      );
    },
    [
      addPaletteColor,
      handlePasteHex,
      handleRemovePalette,
      handleSelectSwatch,
      setPrimaryColor,
      setSecondaryColor,
      showToast,
      swapColors,
    ],
  );

  const rgba = hexToRgba(primaryColor);
  const pureHueRgb = hsvToRgb(hsv.h, 1, 1);
  const pureHueHex = rgbToHex(pureHueRgb.r, pureHueRgb.g, pureHueRgb.b);

  return (
    <div className="space-y-2.5">
      {/* Current Foreground Color Preview + Quick Actions */}
      <div className="flex items-center justify-between gap-2 rounded-none border border-[#2b303a] bg-[#121417] p-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <div
            ref={previewSwatchRef}
            data-testid="color-picker-swatch"
            aria-label={`${controlled ? 'Current color' : 'Current foreground color'} ${primaryColor.toUpperCase()}`}
            onContextMenu={(e) => openColorMenu(e, 'foreground', liveHexRef.current)}
            className="h-6 w-6 shrink-0 rounded-none border border-[#e8ecf2]/70 shadow-sm"
            style={{ backgroundColor: primaryColor }}
          />
          <span
            ref={previewHexTextRef}
            data-testid="color-picker-hex-readout"
            className="truncate font-[var(--font-mono)] text-[11px] font-medium tabular-nums text-[#e8ecf2]"
          >
            {primaryColor.toUpperCase()}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          {!controlled && (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => {
                    setToolForPane(targetPane, 'eyedropper');
                    if (targetPane === '3d') setInteractionMode('paint');
                  }}
                  aria-label="Eyedropper tool (I)"
                  aria-pressed={activeTool === 'eyedropper'}
                  className={cn(
                    'flex h-6 w-6 items-center justify-center rounded-none border transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                    activeTool === 'eyedropper'
                      ? 'border-[#84cc16]/75 bg-[#1c2418] text-[#bef264] shadow-[inset_0_-2px_0_0_#84cc16]'
                      : 'border-transparent text-[#8f98a6] hover:border-[#2b303a] hover:bg-[#242931] hover:text-[#e8ecf2]',
                  )}
                >
                  <Pipette className="h-3.5 w-3.5" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="top">
                <TooltipLabel label="Eyedropper" shortcut="I" />
              </TooltipContent>
            </Tooltip>
          )}
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={handleCopyHex}
                aria-label="Copy HEX color"
                className="flex h-6 w-6 items-center justify-center rounded-none border border-transparent text-[#8f98a6] transition-colors hover:border-[#2b303a] hover:bg-[#242931] hover:text-[#e8ecf2] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-[#a3e635]" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </button>
            </TooltipTrigger>
            <TooltipContent side="top">
              <TooltipLabel label={copied ? 'Copied!' : 'Copy HEX Value'} />
            </TooltipContent>
          </Tooltip>
          {!controlled && (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={handlePasteHex}
                  aria-label="Paste HEX color"
                  className="flex h-6 w-6 items-center justify-center rounded-none border border-transparent text-[#8f98a6] transition-colors hover:border-[#2b303a] hover:bg-[#242931] hover:text-[#e8ecf2] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]"
                >
                  <ClipboardPaste className="h-3.5 w-3.5" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="top">
                <TooltipLabel label="Paste HEX Value" />
              </TooltipContent>
            </Tooltip>
          )}
        </div>
      </div>

      {/* 2D Saturation / Value Picker */}
      <div
        ref={svBoxRef}
        role="slider"
        tabIndex={0}
        data-testid="color-picker-sv-box"
        aria-label="Color saturation and brightness picker"
        aria-valuetext={`${Math.round(hsv.s * 100)}% saturation, ${Math.round(hsv.v * 100)}% brightness`}
        onPointerDown={handleSvPointerDown}
        onPointerMove={handleSvPointerMove}
        onPointerUp={handleSvPointerUp}
        onPointerCancel={handleSvPointerUp}
        className="relative h-24 w-full cursor-crosshair overflow-hidden rounded-none border border-[#2b303a] select-none touch-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#84cc16]"
        style={{
          backgroundColor: pureHueHex,
          backgroundImage:
            'linear-gradient(to top, #000, rgba(0,0,0,0)), linear-gradient(to right, #fff, rgba(255,255,255,0))',
        }}
      >
        <div
          ref={svThumbRef}
          className="pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-none border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.85)]"
          style={{
            left: `${hsv.s * 100}%`,
            top: `${(1 - hsv.v) * 100}%`,
          }}
        />
      </div>

      {/* Hue Slider */}
      <input
        ref={hueInputRef}
        type="range"
        min={0}
        max={359}
        defaultValue={Math.round(hsv.h)}
        data-testid="color-picker-hue-slider"
        onPointerDown={handleHuePointerDown}
        onChange={handleHueChange}
        onPointerUp={handleHuePointerUp}
        onPointerCancel={handleHuePointerUp}
        onBlur={handleHuePointerUp}
        aria-label="Hue"
        className="h-3 w-full cursor-pointer appearance-none rounded-none border border-[#2b303a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#84cc16]"
        style={{
          background:
            'linear-gradient(to right, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)',
        }}
      />

      {/* HEX & RGB Inputs */}
      <div className="grid grid-cols-[1.5fr_1fr_1fr_1fr] gap-1.5">
        <label className="flex flex-col gap-0.5">
          <span className="text-[10px] font-medium text-[#7b8594]">Hex</span>
          <Input
            ref={hexInputRef}
            type="text"
            size="sm"
            defaultValue={hexInput}
            onChange={(e) => handleHexChange(e.target.value)}
            onBlur={() => {
              if (hexInputRef.current) {
                hexInputRef.current.value = liveHexRef.current.toUpperCase();
              }
            }}
            maxLength={7}
            aria-label="Hex color value"
            className="px-1.5 font-[var(--font-mono)] tabular-nums"
          />
        </label>
        {(['r', 'g', 'b'] as const).map((ch) => (
          <label key={ch} className="flex flex-col gap-0.5">
            <span className="text-[10px] font-medium text-[#7b8594]">{ch.toUpperCase()}</span>
            <Input
              ref={ch === 'r' ? rInputRef : ch === 'g' ? gInputRef : bInputRef}
              type="number"
              size="sm"
              min={0}
              max={255}
              defaultValue={rgba[ch]}
              onChange={(e) => handleRgbChange(ch, e.target.value)}
              aria-label={`${ch.toUpperCase()} color channel`}
              className="px-1 font-[var(--font-mono)] tabular-nums"
            />
          </label>
        ))}
      </div>

      {!controlled && (
        <>
          <RecentColorsGrid
            recentColors={recentColors}
            onSelect={handleSelectSwatch}
            onSwatchContextMenu={(e, hex) => openColorMenu(e, 'recent', hex)}
          />

          <CustomPaletteGrid
            customPalette={customPalette}
            activeHex={primaryColor}
            onSelect={handleSelectSwatch}
            onRemove={handleRemovePalette}
            onAddCurrent={handleAddCurrent}
            onSwatchContextMenu={(e, hex) => openColorMenu(e, 'palette', hex)}
          />
        </>
      )}
    </div>
  );
};
