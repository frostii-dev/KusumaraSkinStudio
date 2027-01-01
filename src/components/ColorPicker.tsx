import React, { useEffect, useRef, useState } from 'react';
import { Check, ClipboardPaste, Copy, Pipette, Plus, X } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipLabel, TooltipTrigger } from './ui/tooltip';
import { Input } from './ui/input';
import { hexToRgba, hsvToRgb, isValidHex, rgbToHex, rgbToHsv } from '../engine/colorUtils';
import { parseClipboardHex } from '../engine/floatingPanel';
import { useToolStore } from '../stores/toolStore';
import { useEditorStore } from '../stores/editorStore';
import type { WorkspacePaneId } from '../types/skin';
import { cn } from '../lib/utils';

export const ColorPicker: React.FC<{ pane?: WorkspacePaneId }> = ({ pane }) => {
  const activePane = useEditorStore((s) => s.activePane);
  const targetPane = pane ?? activePane;
  const primaryColor = useToolStore((s) => s.primaryColor);
  const activeTool = useToolStore((s) =>
    targetPane === '3d' ? s.activeTool3d : s.activeTool2d,
  );
  const recentColors = useToolStore((s) => s.recentColors);
  const customPalette = useToolStore((s) => s.customPalette);
  const setPrimaryColor = useToolStore((s) => s.setPrimaryColor);
  const setToolForPane = useToolStore((s) => s.setToolForPane);
  const setInteractionMode = useEditorStore((s) => s.setInteractionMode);
  const addPaletteColor = useToolStore((s) => s.addPaletteColor);
  const removePaletteColor = useToolStore((s) => s.removePaletteColor);
  const showToast = useEditorStore((s) => s.showToast);

  const rgba = hexToRgba(primaryColor);
  const [hsv, setHsv] = useState(() => rgbToHsv(rgba.r, rgba.g, rgba.b));
  const [hexInput, setHexInput] = useState(primaryColor.toUpperCase());
  const [copied, setCopied] = useState(false);

  const svBoxRef = useRef<HTMLDivElement>(null);
  const draggingSvRef = useRef(false);

  // Sync external color updates (e.g. eyedropper, swap, swatch click)
  useEffect(() => {
    setHexInput(primaryColor.toUpperCase());
    const nextRgba = hexToRgba(primaryColor);
    const nextHsv = rgbToHsv(nextRgba.r, nextRgba.g, nextRgba.b);
    setHsv((prev) => ({
      // Keep current hue when color is desaturated/black so the slider doesn't jump
      h: nextHsv.s < 0.01 || nextHsv.v < 0.01 ? prev.h : nextHsv.h,
      s: nextHsv.s,
      v: nextHsv.v,
    }));
  }, [primaryColor]);

  const applyHsv = (h: number, s: number, v: number) => {
    setHsv({ h, s, v });
    const rgb = hsvToRgb(h, s, v);
    const hex = rgbToHex(rgb.r, rgb.g, rgb.b);
    setPrimaryColor(hex);
  };

  const updateSvFromPointer = (clientX: number, clientY: number) => {
    const el = svBoxRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const s = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const v = Math.max(0, Math.min(1, 1 - (clientY - rect.top) / rect.height));
    applyHsv(hsv.h, s, v);
  };

  const handleSvPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingSvRef.current = true;
    updateSvFromPointer(e.clientX, e.clientY);
  };

  const handleSvPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingSvRef.current) return;
    updateSvFromPointer(e.clientX, e.clientY);
  };

  const handleSvPointerUp = () => {
    draggingSvRef.current = false;
  };

  const handleHexChange = (val: string) => {
    const upper = val.toUpperCase();
    setHexInput(upper);
    if (isValidHex(upper)) {
      const normalized = upper.startsWith('#') ? upper : `#${upper}`;
      const c = hexToRgba(normalized);
      setPrimaryColor(rgbToHex(c.r, c.g, c.b), false);
    }
  };

  const handleRgbChange = (channel: 'r' | 'g' | 'b', raw: string) => {
    const num = parseInt(raw, 10);
    if (Number.isNaN(num)) return;
    const clamped = Math.max(0, Math.min(255, num));
    const next = { ...rgba, [channel]: clamped };
    setPrimaryColor(rgbToHex(next.r, next.g, next.b), false);
  };

  const handleCopyHex = async () => {
    const upper = primaryColor.toUpperCase();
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
      setPrimaryColor(parsed, true);
      showToast(`Applied ${parsed.toUpperCase()}`, 'success');
    } catch {
      showToast('Paste unavailable — type HEX directly in the input', 'neutral');
    }
  };

  const pureHueHex = (() => {
    const rgb = hsvToRgb(hsv.h, 1, 1);
    return rgbToHex(rgb.r, rgb.g, rgb.b);
  })();

  return (
    <div className="space-y-2.5">
      {/* Current Foreground Color Preview + Quick Actions (Eyedropper, Copy, Paste) */}
      <div className="flex items-center justify-between gap-2 rounded-none border border-[#2b303a] bg-[#121417] p-1.5">
        <div className="flex items-center gap-2 min-w-0">
          <div
            aria-label={`Current foreground color ${primaryColor.toUpperCase()}`}
            className="h-6 w-6 shrink-0 rounded-none border border-[#e8ecf2]/70 shadow-sm"
            style={{ backgroundColor: primaryColor }}
          />
          <span className="truncate font-[var(--font-mono)] text-[11px] font-medium tabular-nums text-[#e8ecf2]">
            {primaryColor.toUpperCase()}
          </span>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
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
        </div>
      </div>

      {/* 2D Saturation / Value Picker */}
      <div
        ref={svBoxRef}
        role="slider"
        tabIndex={0}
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
          className="pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-none border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.85)]"
          style={{
            left: `${hsv.s * 100}%`,
            top: `${(1 - hsv.v) * 100}%`,
          }}
        />
      </div>

      {/* Hue Slider */}
      <input
        type="range"
        min={0}
        max={359}
        value={Math.round(hsv.h)}
        onChange={(e) => applyHsv(Number(e.target.value), hsv.s, hsv.v)}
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
            type="text"
            size="sm"
            value={hexInput}
            onChange={(e) => handleHexChange(e.target.value)}
            onBlur={() => setHexInput(primaryColor.toUpperCase())}
            maxLength={7}
            aria-label="Hex color value"
            className="px-1.5 font-[var(--font-mono)] tabular-nums"
          />
        </label>
        {(['r', 'g', 'b'] as const).map((ch) => (
          <label key={ch} className="flex flex-col gap-0.5">
            <span className="text-[10px] font-medium text-[#7b8594]">{ch.toUpperCase()}</span>
            <Input
              type="number"
              size="sm"
              min={0}
              max={255}
              value={rgba[ch]}
              onChange={(e) => handleRgbChange(ch, e.target.value)}
              aria-label={`${ch.toUpperCase()} color channel`}
              className="px-1 font-[var(--font-mono)] tabular-nums"
            />
          </label>
        ))}
      </div>

      {/* Recently Used Colors */}
      {recentColors.length > 0 && (
        <div className="space-y-1">
          <div className="text-[10px] font-medium text-[#8f98a6]">Recent</div>
          <div className="grid grid-cols-8 gap-1">
            {recentColors.map((hex) => (
              <Tooltip key={hex}>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => setPrimaryColor(hex)}
                    aria-label={`Use recent color ${hex}`}
                    className="h-5 w-full rounded-none border border-[#2b303a] transition-transform hover:scale-110 hover:border-[#e8ecf2] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]"
                    style={{ backgroundColor: hex }}
                  />
                </TooltipTrigger>
                <TooltipContent side="top">
                  <TooltipLabel label={hex.toUpperCase()} />
                </TooltipContent>
              </Tooltip>
            ))}
          </div>
        </div>
      )}

      {/* Custom Palette */}
      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-medium text-[#8f98a6]">Palette</span>
          <button
            type="button"
            onClick={() => addPaletteColor(primaryColor)}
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
                    onClick={() => setPrimaryColor(hex, true)}
                    aria-label={`Select palette color ${hex}`}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      removePaletteColor(hex);
                    }}
                    className={`h-5 w-full rounded-none border transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16] ${
                      primaryColor.toLowerCase() === hex.toLowerCase()
                        ? 'border-[#e8ecf2] ring-1 ring-[#84cc16]'
                        : 'border-[#2b303a]'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                </TooltipTrigger>
                <TooltipContent side="top">
                  <TooltipLabel label={hex.toUpperCase()} description="Right-click to remove" />
                </TooltipContent>
              </Tooltip>
              <button
                type="button"
                onClick={() => removePaletteColor(hex)}
                aria-label={`Remove ${hex} from palette`}
                className="absolute -right-1 -top-1 hidden h-3 w-3 items-center justify-center rounded-none bg-[#121417] text-[#e8ecf2] border border-[#3a414e] hover:border-[#ef4444] hover:text-[#fca5a5] group-hover:flex"
              >
                <X className="h-2 w-2" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
