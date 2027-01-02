import React, { useMemo, useRef, useState } from 'react';
import {
  Contrast,
  Eye,
  EyeOff,
  FlipHorizontal,
  Paintbrush,
  Power,
  RotateCcw,
  Square,
  Trash2,
} from 'lucide-react';
import { CustomSelect } from './ui/select';
import { Slider } from './ui/slider';
import { Switch } from './ui/switch';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { SegmentedButton, SegmentedGroup } from './ui/segmented';
import { buildCurvesLUT, getDefaultCurvesPoints } from '../engine/curves';
import { createDefaultToneParams } from '../engine/toneAdjust';
import {
  createDefaultCurvesParams,
  createDefaultHsvParams,
  createDefaultRecolorParams,
  layerMasks,
  useSkinStore,
} from '../stores/skinStore';
import { useEditorStore } from '../stores/editorStore';
import { useToolStore } from '../stores/toolStore';
import { openContextMenuFromEvent } from '../stores/contextMenuStore';
import { buildCurveEditorContextMenu } from '../engine/contextMenuBuilders';
import type {
  AdjustmentType,
  CurvesParams,
  CurvesPoint,
  HsvParams,
  RecolorParams,
  SkinLayer,
  ToneParams,
} from '../types/skin';
import { cn } from '../lib/utils';

const ADJUSTMENT_TYPE_OPTIONS: Array<{ value: AdjustmentType; label: string }> = [
  { value: 'recolor', label: 'Recolor' },
  { value: 'curves', label: 'RGB Curves' },
  { value: 'hsv', label: 'Hue & Saturation' },
  { value: 'tone', label: 'Tone & Color' },
  { value: 'alpha', label: 'Make Opaque' },
];

type CurveChannel = 'rgb' | 'r' | 'g' | 'b';

const CURVE_CHANNELS: Array<{
  id: CurveChannel;
  label: string;
  stroke: string;
}> = [
  { id: 'rgb', label: 'RGB', stroke: '#e8ecf2' },
  { id: 'r', label: 'R', stroke: '#f87171' },
  { id: 'g', label: 'G', stroke: '#84cc16' },
  { id: 'b', label: 'B', stroke: '#60a5fa' },
];

function getPointsKey(
  channel: CurveChannel,
): 'pointsRgb' | 'pointsR' | 'pointsG' | 'pointsB' {
  switch (channel) {
    case 'r':
      return 'pointsR';
    case 'g':
      return 'pointsG';
    case 'b':
      return 'pointsB';
    default:
      return 'pointsRgb';
  }
}

interface ColorRowProps {
  label: string;
  value: string;
  onChange: (hex: string) => void;
  testId?: string;
}

const ColorRow: React.FC<ColorRowProps> = ({ label, value, onChange, testId }) => {
  const safeHex = /^#[0-9a-fA-F]{6}$/.test(value) ? value : '#ef4444';
  const swatchRef = useRef<HTMLSpanElement>(null);
  const rafRef = useRef<number | null>(null);
  const pendingHexRef = useRef<string | null>(null);

  const scheduleColor = (hex: string) => {
    if (swatchRef.current) swatchRef.current.style.backgroundColor = hex;
    pendingHexRef.current = hex;
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const next = pendingHexRef.current;
      if (next) {
        pendingHexRef.current = null;
        onChange(next);
      }
    });
  };

  React.useEffect(
    () => () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    },
    [],
  );

  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-[10px] text-[#98a2b1]">{label}</span>
      <div className="flex items-center gap-1">
        <label className="relative h-5 w-5 shrink-0 cursor-pointer overflow-hidden rounded-none border border-[#3a4250]">
          <span
            ref={swatchRef}
            className="block h-full w-full"
            style={{ backgroundColor: safeHex }}
          />
          <input
            type="color"
            aria-label={label}
            data-testid={testId}
            value={safeHex}
            onChange={(e) => scheduleColor(e.target.value)}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
        </label>
        <Input
          type="text"
          size="xs"
          aria-label={`${label} hex value`}
          value={value}
          onChange={(e) => {
            const v = e.target.value;
            if (/^#[0-9a-fA-F]{0,6}$/.test(v)) onChange(v);
          }}
          className="h-5 w-[68px] px-1.5 font-[var(--font-mono)] text-[10px] uppercase"
        />
      </div>
    </div>
  );
};

interface SliderRowProps {
  label: string;
  value: number;
  display: string;
  min: number;
  max: number;
  step?: number;
  onChange: (val: number) => void;
  testId?: string;
}

const SliderRow: React.FC<SliderRowProps> = ({
  label,
  value,
  display,
  min,
  max,
  step = 1,
  onChange,
  testId,
}) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between text-[10px]">
      <span className="text-[#98a2b1]">{label}</span>
      <span className="font-[var(--font-mono)] tabular-nums text-[#c5ccd7]">
        {display}
      </span>
    </div>
    <Slider
      aria-label={label}
      data-testid={testId}
      min={min}
      max={max}
      step={step}
      value={[value]}
      onValueChange={([v]) => onChange(v)}
    />
  </div>
);

interface CurvesEditorProps {
  curves: CurvesParams;
  onChange: (next: CurvesParams, coalesced?: boolean) => void;
}

const CurvesEditor: React.FC<CurvesEditorProps> = ({ curves, onChange }) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  const channel = curves.channel ?? 'rgb';
  const pointsKey = getPointsKey(channel);
  const activePoints = curves[pointsKey] ?? getDefaultCurvesPoints();
  const activeMeta =
    CURVE_CHANNELS.find((c) => c.id === channel) ?? CURVE_CHANNELS[0];

  const curvePath = useMemo(() => {
    const lut = buildCurvesLUT(activePoints);
    const parts: string[] = [];
    for (let x = 0; x < 256; x += 2) {
      const sx = (x / 255) * 200;
      const sy = 200 - (lut[x] / 255) * 200;
      parts.push(`${x === 0 ? 'M' : 'L'}${sx.toFixed(1)},${sy.toFixed(1)}`);
    }
    const lastSy = 200 - (lut[255] / 255) * 200;
    parts.push(`L200.0,${lastSy.toFixed(1)}`);
    return parts.join(' ');
  }, [activePoints]);

  const toCurveCoords = (clientX: number, clientY: number): CurvesPoint | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const nx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, 1 - (clientY - rect.top) / rect.height));
    return { x: Math.round(nx * 255), y: Math.round(ny * 255) };
  };

  const commitPoints = (pts: CurvesPoint[], coalesced = false) => {
    const sorted = [...pts].sort((a, b) => a.x - b.x);
    onChange(
      {
        ...curves,
        [pointsKey]: sorted,
      },
      coalesced,
    );
  };

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const coords = toCurveCoords(e.clientX, e.clientY);
    if (!coords) return;

    // Check if near an existing control point
    let nearestIdx = -1;
    let nearestDist = 18;
    activePoints.forEach((pt, idx) => {
      const dist = Math.hypot(pt.x - coords.x, pt.y - coords.y);
      if (dist < nearestDist) {
        nearestDist = dist;
        nearestIdx = idx;
      }
    });

    if (nearestIdx >= 0) {
      setDragIndex(nearestIdx);
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    // Add a new control point
    const nextPts = [...activePoints, coords].sort((a, b) => a.x - b.x);
    const addedIdx = nextPts.findIndex((p) => p.x === coords.x && p.y === coords.y);
    commitPoints(nextPts, false);
    if (addedIdx >= 0) {
      setDragIndex(addedIdx);
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragIndex === null) return;
    const coords = toCurveCoords(e.clientX, e.clientY);
    if (!coords) return;

    const next = [...activePoints];
    const isFirst = dragIndex === 0;
    const isLast = dragIndex === next.length - 1;
    const minX = isFirst ? 0 : Math.min(254, next[dragIndex - 1].x + 1);
    const maxX = isLast ? 255 : Math.max(1, next[dragIndex + 1].x - 1);
    const clampedX = Math.max(minX, Math.min(maxX, coords.x));
    next[dragIndex] = { x: clampedX, y: coords.y };
    commitPoints(next, true);
  };

  const handleSvgPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragIndex !== null) {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      setDragIndex(null);
    }
  };

  const deletePoint = (idx: number) => {
    if (idx <= 0 || idx >= activePoints.length - 1) return;
    const next = activePoints.filter((_, i) => i !== idx);
    commitPoints(next, false);
  };

  return (
    <div className="space-y-2">
      <SegmentedGroup className="grid grid-cols-4 gap-0.5 p-0.5">
        {CURVE_CHANNELS.map((ch) => (
          <SegmentedButton
            key={ch.id}
            size="sm"
            selected={channel === ch.id}
            onClick={() => onChange({ ...curves, channel: ch.id }, false)}
            aria-pressed={channel === ch.id}
            className="h-5 text-[9px] font-semibold tracking-wider"
          >
            {ch.label}
          </SegmentedButton>
        ))}
      </SegmentedGroup>

      <div className="relative flex justify-center rounded-none border border-[#2f3642] bg-[#101216] p-1">
        <svg
          ref={svgRef}
          viewBox="0 0 200 200"
          data-testid="curves-editor-svg"
          role="img"
          aria-label={`${activeMeta.label} tone curve editor`}
          className="aspect-square w-full max-w-[168px] cursor-crosshair select-none touch-none"
          onPointerDown={handleSvgPointerDown}
          onPointerMove={handleSvgPointerMove}
          onPointerUp={handleSvgPointerUp}
          onPointerCancel={handleSvgPointerUp}
          onContextMenu={(e) => {
            openContextMenuFromEvent(e, 'curve-editor', () =>
              buildCurveEditorContextMenu({
                channel,
                channelLabel: activeMeta.label,
                canRemovePoint: false,
                onResetChannel: () => commitPoints(getDefaultCurvesPoints(), false),
                onResetAll: () => onChange(createDefaultCurvesParams(), false),
              }),
            );
          }}
        >
          {/* Quarter grid */}
          {[50, 100, 150].map((v) => (
            <React.Fragment key={v}>
              <line
                x1={v}
                y1={0}
                x2={v}
                y2={200}
                stroke="#232832"
                strokeWidth={1}
              />
              <line
                x1={0}
                y1={v}
                x2={200}
                y2={v}
                stroke="#232832"
                strokeWidth={1}
              />
            </React.Fragment>
          ))}
          {/* Diagonal identity reference */}
          <line
            x1={0}
            y1={200}
            x2={200}
            y2={0}
            stroke="#363e4d"
            strokeWidth={1}
            strokeDasharray="3 3"
          />
          {/* Spline path */}
          <path
            d={curvePath}
            fill="none"
            stroke={activeMeta.stroke}
            strokeWidth={2}
          />
          {/* Control points */}
          {activePoints.map((pt, idx) => {
            const cx = (pt.x / 255) * 200;
            const cy = 200 - (pt.y / 255) * 200;
            const isActive = dragIndex === idx;
            return (
              <rect
                key={`${idx}-${pt.x}-${pt.y}`}
                x={cx - 4}
                y={cy - 4}
                width={8}
                height={8}
                fill={isActive ? '#a3e635' : '#16191e'}
                stroke={isActive ? '#bef264' : activeMeta.stroke}
                strokeWidth={1.5}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  deletePoint(idx);
                }}
                onContextMenu={(e) => {
                  const canRemovePoint = idx > 0 && idx < activePoints.length - 1;
                  openContextMenuFromEvent(e, 'curve-point', () =>
                    buildCurveEditorContextMenu({
                      channel,
                      channelLabel: activeMeta.label,
                      canRemovePoint,
                      onRemovePoint: () => deletePoint(idx),
                      onResetChannel: () => commitPoints(getDefaultCurvesPoints(), false),
                      onResetAll: () => onChange(createDefaultCurvesParams(), false),
                    }),
                  );
                }}
              />
            );
          })}
        </svg>
      </div>

      <div className="flex items-center justify-between gap-1 text-[9px] text-[#7c8796]">
        <span>Click to add · Right-click for options</span>
      </div>

      <div className="grid grid-cols-2 gap-1">
        <Button
          variant="secondary"
          size="xs"
          onClick={() => commitPoints(getDefaultCurvesPoints(), false)}
          className="h-6 text-[10px]"
        >
          <RotateCcw className="h-3 w-3" />
          Reset {activeMeta.label}
        </Button>
        <Button
          variant="secondary"
          size="xs"
          onClick={() => onChange(createDefaultCurvesParams(), false)}
          className="h-6 text-[10px]"
        >
          Reset All
        </Button>
      </div>
    </div>
  );
};

interface AdjustmentSettingsPanelProps {
  layer: SkinLayer;
}

export const AdjustmentSettingsPanel: React.FC<AdjustmentSettingsPanelProps> = ({
  layer,
}) => {
  const activeMaskLayerId = useSkinStore((s) => s.activeMaskLayerId);
  const updateAdjustmentParams = useSkinStore((s) => s.updateAdjustmentParams);
  const addLayerMask = useSkinStore((s) => s.addLayerMask);
  const deleteLayerMask = useSkinStore((s) => s.deleteLayerMask);
  const toggleMaskEditing = useSkinStore((s) => s.toggleMaskEditing);
  const exitMaskEditing = useSkinStore((s) => s.exitMaskEditing);
  const toggleMaskEnabled = useSkinStore((s) => s.toggleMaskEnabled);
  const toggleMaskInvert = useSkinStore((s) => s.toggleMaskInvert);
  const toggleMaskVisible = useSkinStore((s) => s.toggleMaskVisible);
  const resetLayerMask = useSkinStore((s) => s.resetLayerMask);
  const selection = useToolStore((s) => s.selection);
  const showToast = useEditorStore((s) => s.showToast);

  const adjustmentType: AdjustmentType = layer.adjustmentType ?? 'recolor';
  const recolor: RecolorParams = layer.recolor ?? createDefaultRecolorParams();
  const curves: CurvesParams = layer.curves ?? createDefaultCurvesParams();
  const hsv: HsvParams = layer.hsv ?? createDefaultHsvParams();
  const tone: ToneParams = layer.tone ?? createDefaultToneParams();
  const hasMask = layerMasks.has(layer.id);
  const isEditingMask = hasMask && activeMaskLayerId === layer.id;
  const maskEnabled = layer.maskEnabled !== false;
  const isSelectiveRecolor = recolor.selective !== false;

  const patchRecolor = (partial: Partial<RecolorParams>, coalesced = false) => {
    updateAdjustmentParams(layer.id, { recolor: { ...recolor, ...partial } }, coalesced);
  };

  const patchHsv = (partial: Partial<HsvParams>, coalesced = false) => {
    updateAdjustmentParams(layer.id, { hsv: { ...hsv, ...partial } }, coalesced);
  };

  const patchTone = (partial: Partial<ToneParams>, coalesced = false) => {
    updateAdjustmentParams(layer.id, { tone: { ...tone, ...partial } }, coalesced);
  };

  const handleResetMask = (fill: 'white' | 'black') => {
    const res = resetLayerMask(layer.id, fill);
    if (!res.ok) showToast(res.reason || 'Could not update mask', 'error');
  };

  return (
    <div
      data-testid="adjustment-settings-panel"
      className="shrink-0 border-t border-[#262b34] bg-[#13161b] text-[#e8ecf2]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[#222730] px-2.5 py-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <Contrast className="h-3.5 w-3.5 shrink-0 text-[#a3e635]" />
          <span className="truncate text-[10px] font-semibold uppercase tracking-wider text-[#d5dce6]">
            {isEditingMask ? 'Mask Mode' : 'Adjustment'}
          </span>
        </div>
        <span className="shrink-0 rounded-none border border-[#3c4a26] bg-[#1c2418] px-1 py-px font-[var(--font-mono)] text-[8px] font-semibold uppercase tracking-wider text-[#a3e635]">
          Live
        </span>
      </div>

      {/* Active editing mode toggle (only shown when layer has a mask) */}
      {hasMask && (
        <div className="border-b border-[#222730] px-2.5 py-1.5">
          <SegmentedGroup className="grid grid-cols-2 gap-0.5 p-0.5">
            <SegmentedButton
              size="sm"
              selected={!isEditingMask}
              aria-pressed={!isEditingMask}
              onClick={() => exitMaskEditing(layer.id)}
              className="h-5 text-[10px]"
            >
              Adjustment
            </SegmentedButton>
            <SegmentedButton
              size="sm"
              selected={isEditingMask}
              aria-pressed={isEditingMask}
              onClick={() => {
                if (!isEditingMask) toggleMaskEditing(layer.id);
              }}
              className="h-5 text-[10px]"
            >
              Mask
            </SegmentedButton>
          </SegmentedGroup>
        </div>
      )}

      <div className="max-h-[55vh] space-y-2 overflow-y-auto px-2.5 py-2">
        <CustomSelect
          ariaLabel="Adjustment type"
          triggerTestId="adjustment-type-select"
          size="xs"
          value={adjustmentType}
          onValueChange={(val) =>
            updateAdjustmentParams(layer.id, {
              adjustmentType: val as AdjustmentType,
            })
          }
          options={ADJUSTMENT_TYPE_OPTIONS}
        />

        {adjustmentType === 'recolor' && (
          <div className="space-y-2">
            <ColorRow
              label="Target Color"
              value={recolor.targetColor}
              testId="recolor-target-input"
              onChange={(targetColor) => patchRecolor({ targetColor }, true)}
            />
            <div className="flex items-center justify-between pt-0.5 text-[10px]">
              <span className="text-[#98a2b1]">Limit to Source</span>
              <Switch
                aria-label="Limit recolor to source color range"
                data-testid="recolor-selective-switch"
                checked={isSelectiveRecolor}
                onCheckedChange={(selective) => patchRecolor({ selective }, false)}
              />
            </div>
            {isSelectiveRecolor && (
              <>
                <ColorRow
                  label="Source Color"
                  value={recolor.sourceColor}
                  testId="recolor-source-input"
                  onChange={(sourceColor) => patchRecolor({ sourceColor }, true)}
                />
                <SliderRow
                  label="Tolerance"
                  value={recolor.tolerance}
                  display={`${recolor.tolerance}%`}
                  min={1}
                  max={100}
                  onChange={(tolerance) => patchRecolor({ tolerance }, true)}
                />
              </>
            )}
            <SliderRow
              label="Hue Shift"
              value={recolor.hueShift}
              display={`${recolor.hueShift > 0 ? '+' : ''}${recolor.hueShift}°`}
              min={-180}
              max={180}
              onChange={(hueShift) => patchRecolor({ hueShift }, true)}
            />
            <SliderRow
              label="Saturation"
              value={recolor.saturation}
              display={`${recolor.saturation > 0 ? '+' : ''}${recolor.saturation}`}
              min={-100}
              max={100}
              onChange={(saturation) => patchRecolor({ saturation }, true)}
            />
            <SliderRow
              label="Lightness"
              value={recolor.lightness}
              display={`${recolor.lightness > 0 ? '+' : ''}${recolor.lightness}`}
              min={-100}
              max={100}
              onChange={(lightness) => patchRecolor({ lightness }, true)}
            />
            <SliderRow
              label="Strength"
              value={Math.round(recolor.strength * 100)}
              display={`${Math.round(recolor.strength * 100)}%`}
              min={0}
              max={100}
              onChange={(v) => patchRecolor({ strength: v / 100 }, true)}
            />
            <div className="flex items-center justify-between pt-0.5 text-[10px]">
              <span className="text-[#98a2b1]">Preserve Luminosity</span>
              <Switch
                aria-label="Preserve luminosity"
                data-testid="recolor-preserve-luma-switch"
                checked={recolor.preserveLuminance}
                onCheckedChange={(preserveLuminance) =>
                  patchRecolor({ preserveLuminance }, false)
                }
              />
            </div>
            <Button
              variant="secondary"
              size="xs"
              className="h-6 w-full text-[10px]"
              onClick={() =>
                updateAdjustmentParams(
                  layer.id,
                  { recolor: createDefaultRecolorParams() },
                  false,
                )
              }
            >
              <RotateCcw className="h-3 w-3" />
              Reset Recolor
            </Button>
          </div>
        )}

        {adjustmentType === 'curves' && (
          <CurvesEditor
            curves={curves}
            onChange={(next, coalesced) =>
              updateAdjustmentParams(layer.id, { curves: next }, Boolean(coalesced))
            }
          />
        )}

        {adjustmentType === 'alpha' && (
          <p className="text-[10px] leading-relaxed text-[#98a2b1]" data-testid="alpha-controls">
            Translucent pixels below (alpha 1–254) become fully opaque. RGB is kept, and fully
            transparent pixels stay transparent. Use the layer mask to limit where it applies.
          </p>
        )}

        {adjustmentType === 'tone' && (
          <div className="space-y-2" data-testid="tone-controls">
            <SliderRow
              label="Exposure"
              value={Math.round(tone.exposure * 10)}
              display={`${(tone.exposure > 0 ? '+' : '') + tone.exposure.toFixed(1)} EV`}
              min={-30}
              max={30}
              testId="tone-exposure-slider"
              onChange={(v) => patchTone({ exposure: v / 10 }, true)}
            />
            <SliderRow
              label="Brightness"
              value={tone.brightness}
              display={`${tone.brightness > 0 ? '+' : ''}${tone.brightness}`}
              min={-100}
              max={100}
              testId="tone-brightness-slider"
              onChange={(brightness) => patchTone({ brightness }, true)}
            />
            <SliderRow
              label="Contrast"
              value={tone.contrast}
              display={`${tone.contrast > 0 ? '+' : ''}${tone.contrast}`}
              min={-100}
              max={100}
              testId="tone-contrast-slider"
              onChange={(contrast) => patchTone({ contrast }, true)}
            />
            <SliderRow
              label="Gamma"
              value={Math.round(tone.gamma * 100)}
              display={tone.gamma.toFixed(2)}
              min={10}
              max={300}
              testId="tone-gamma-slider"
              onChange={(v) => patchTone({ gamma: v / 100 }, true)}
            />
            <SliderRow
              label="Temperature"
              value={tone.temperature}
              display={`${tone.temperature > 0 ? '+' : ''}${tone.temperature}`}
              min={-100}
              max={100}
              testId="tone-temperature-slider"
              onChange={(temperature) => patchTone({ temperature }, true)}
            />
            <SliderRow
              label="Tint"
              value={tone.tint}
              display={`${tone.tint > 0 ? '+' : ''}${tone.tint}`}
              min={-100}
              max={100}
              testId="tone-tint-slider"
              onChange={(tint) => patchTone({ tint }, true)}
            />
            <SliderRow
              label="Posterize"
              value={tone.posterize}
              display={tone.posterize === 0 ? 'Off' : `${tone.posterize} levels`}
              min={0}
              max={32}
              testId="tone-posterize-slider"
              onChange={(posterize) => patchTone({ posterize: posterize === 1 ? 2 : posterize }, true)}
            />
            <div className="flex items-center justify-between pt-0.5 text-[10px]">
              <span className="text-[#98a2b1]">Grayscale</span>
              <Switch
                aria-label="Grayscale"
                checked={tone.grayscale}
                onCheckedChange={(grayscale) => patchTone({ grayscale }, false)}
              />
            </div>
            <div className="flex items-center justify-between pt-0.5 text-[10px]">
              <span className="text-[#98a2b1]">Invert</span>
              <Switch
                aria-label="Invert"
                checked={tone.invert}
                onCheckedChange={(invert) => patchTone({ invert }, false)}
              />
            </div>
            <Button
              variant="secondary"
              size="xs"
              className="h-6 w-full text-[10px]"
              onClick={() =>
                updateAdjustmentParams(layer.id, { tone: createDefaultToneParams() }, false)
              }
            >
              <RotateCcw className="h-3 w-3" />
              Reset Tone & Color
            </Button>
          </div>
        )}

        {adjustmentType === 'hsv' && (
          <div className="space-y-2">
            <SliderRow
              label="Hue"
              value={hsv.hue}
              display={`${hsv.hue > 0 ? '+' : ''}${hsv.hue}°`}
              min={-180}
              max={180}
              testId="hsv-hue-slider"
              onChange={(hue) => patchHsv({ hue }, true)}
            />
            <SliderRow
              label="Saturation"
              value={hsv.saturation}
              display={`${hsv.saturation > 0 ? '+' : ''}${hsv.saturation}`}
              min={-100}
              max={100}
              onChange={(saturation) => patchHsv({ saturation }, true)}
            />
            <SliderRow
              label="Vibrance"
              value={hsv.vibrance}
              display={`${hsv.vibrance > 0 ? '+' : ''}${hsv.vibrance}`}
              min={-100}
              max={100}
              onChange={(vibrance) => patchHsv({ vibrance }, true)}
            />
            <SliderRow
              label="Lightness"
              value={hsv.lightness}
              display={`${hsv.lightness > 0 ? '+' : ''}${hsv.lightness}`}
              min={-100}
              max={100}
              onChange={(lightness) => patchHsv({ lightness }, true)}
            />
            <SliderRow
              label="Strength"
              value={Math.round(hsv.strength * 100)}
              display={`${Math.round(hsv.strength * 100)}%`}
              min={0}
              max={100}
              onChange={(v) => patchHsv({ strength: v / 100 }, true)}
            />
            <div className="flex items-center justify-between pt-0.5 text-[10px]">
              <span className="text-[#98a2b1]">Colorize</span>
              <Switch
                aria-label="Colorize"
                checked={hsv.colorize}
                onCheckedChange={(colorize) => patchHsv({ colorize }, false)}
              />
            </div>
            {hsv.colorize && (
              <ColorRow
                label="Tint Color"
                value={hsv.colorizeColor}
                onChange={(colorizeColor) => patchHsv({ colorizeColor }, true)}
              />
            )}
            <Button
              variant="secondary"
              size="xs"
              className="h-6 w-full text-[10px]"
              onClick={() =>
                updateAdjustmentParams(
                  layer.id,
                  { hsv: createDefaultHsvParams() },
                  false,
                )
              }
            >
              <RotateCcw className="h-3 w-3" />
              Reset HSV
            </Button>
          </div>
        )}

        {/* Optional Layer Mask Controls */}
        <div className="space-y-1.5 border-t border-[#222730] pt-2">
          <div className="flex items-center justify-between gap-2 text-[10px]">
            <div className="flex items-center gap-1.5">
              <span className="font-medium text-[#c5ccd7]">Layer Mask</span>
              {hasMask && !maskEnabled && (
                <span className="rounded-none border border-[#7f1d1d] bg-[#2a1414] px-1 text-[8px] uppercase text-[#fca5a5]">
                  Off
                </span>
              )}
              {hasMask && maskEnabled && layer.maskInverted && (
                <span className="rounded-none border border-[#4b5563] px-1 text-[8px] uppercase text-[#a8b2c1]">
                  Inverted
                </span>
              )}
            </div>
            {hasMask && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  data-testid="adjustment-enable-mask-btn"
                  aria-pressed={maskEnabled}
                  onClick={() => toggleMaskEnabled(layer.id)}
                  className={cn(
                    'flex h-5 items-center gap-1 rounded-none border px-1.5 text-[9px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                    maskEnabled
                      ? 'border-[#3c4a26] bg-[#1c2418] text-[#a3e635] hover:border-[#84cc16]'
                      : 'border-[#7f1d1d] bg-[#2a1414] text-[#fca5a5] hover:border-[#ef4444]',
                  )}
                >
                  <Power className="h-2.5 w-2.5" />
                  {maskEnabled ? 'Enabled' : 'Disabled'}
                </button>
                <button
                  type="button"
                  data-testid="adjustment-delete-mask-btn"
                  aria-label={`Delete mask on ${layer.name}`}
                  onClick={() => deleteLayerMask(layer.id)}
                  className="flex h-5 w-5 items-center justify-center rounded-none border border-[#2f3642] text-[#98a2b1] transition-colors hover:border-[#7f1d1d] hover:bg-[#2a1414] hover:text-[#fca5a5] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]"
                >
                  <Trash2 className="h-2.5 w-2.5" />
                </button>
              </div>
            )}
          </div>

          {!hasMask ? (
            <div className="space-y-1">
              <div className="grid grid-cols-2 gap-1">
                <Button
                  variant="secondary"
                  size="xs"
                  data-testid="adjustment-add-white-mask-btn"
                  onClick={() => addLayerMask(layer.id, 'white')}
                  className="h-6 text-[10px]"
                >
                  <Square className="h-2.5 w-2.5 fill-[#e8ecf2] text-[#e8ecf2]" />
                  White Mask
                </Button>
                <Button
                  variant="secondary"
                  size="xs"
                  data-testid="adjustment-add-black-mask-btn"
                  onClick={() => addLayerMask(layer.id, 'black')}
                  className="h-6 text-[10px]"
                >
                  <Square className="h-2.5 w-2.5 fill-[#0b0d10] text-[#7c8796]" />
                  Black Mask
                </Button>
              </div>
              <Button
                variant="secondary"
                size="xs"
                disabled={!selection}
                data-testid="adjustment-add-selection-mask-btn"
                onClick={() => addLayerMask(layer.id, 'selection', selection)}
                className="h-6 w-full text-[10px]"
              >
                Add Mask from Selection
              </Button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-1">
                <Button
                  variant={isEditingMask ? 'default' : 'secondary'}
                  size="xs"
                  data-testid="adjustment-paint-mask-btn"
                  onClick={() => toggleMaskEditing(layer.id)}
                  className={cn('h-6 text-[10px]', isEditingMask && 'font-semibold')}
                >
                  <Paintbrush className="h-3 w-3" />
                  {isEditingMask ? 'Exit Mask' : 'Paint Mask'}
                </Button>
                <Button
                  variant="secondary"
                  size="xs"
                  data-testid="adjustment-toggle-mask-overlay-btn"
                  onClick={() => toggleMaskVisible(layer.id)}
                  className={cn(
                    'h-6 text-[10px]',
                    layer.maskVisible &&
                      'border-[#84cc16]/70 bg-[#1c2418] text-[#bef264]',
                  )}
                >
                  {layer.maskVisible ? (
                    <EyeOff className="h-3 w-3" />
                  ) : (
                    <Eye className="h-3 w-3" />
                  )}
                  {layer.maskVisible ? 'Hide Mask' : 'View Mask'}
                </Button>
              </div>
              <div className="grid grid-cols-3 gap-1">
                <Button
                  variant="secondary"
                  size="xs"
                  data-testid="adjustment-invert-mask-btn"
                  onClick={() => toggleMaskInvert(layer.id)}
                  className="h-6 text-[10px]"
                >
                  <FlipHorizontal className="h-3 w-3" />
                  Invert
                </Button>
                <Button
                  variant="secondary"
                  size="xs"
                  data-testid="adjustment-reveal-mask-btn"
                  onClick={() => handleResetMask('white')}
                  className="h-6 text-[10px]"
                >
                  <Square className="h-2.5 w-2.5 fill-[#e8ecf2] text-[#e8ecf2]" />
                  Clear
                </Button>
                <Button
                  variant="secondary"
                  size="xs"
                  data-testid="adjustment-hide-mask-btn"
                  onClick={() => handleResetMask('black')}
                  className="h-6 text-[10px]"
                >
                  <Square className="h-2.5 w-2.5 fill-[#0b0d10] text-[#7c8796]" />
                  Hide
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
