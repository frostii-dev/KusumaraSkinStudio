import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Crosshair,
  FlipHorizontal2,
  FolderPlus,
  PencilLine,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { Slider } from './ui/slider';
import { Switch } from './ui/switch';
import { Tooltip, TooltipContent, TooltipLabel, TooltipTrigger } from './ui/tooltip';
import { useToolStore } from '../stores/toolStore';
import { TOOL_CAPABILITIES } from '../engine/brushPresets';
import { BUILTIN_TEXTURE_PATTERNS } from '../engine/advancedBrushes';
import { getEffectiveOrientationMode } from '../engine/brushOrientation';
import { isToolSupportedIn3D } from '../engine/workspaceTools';
import type {
  BlendBrushMode,
  BrushOrientationMode,
  CloneOrientationMode,
  DitherPatternId,
  ShadingDirection,
  ShadingMode,
  TexturePatternId,
  ToolId,
  WorkspacePaneId,
} from '../types/skin';
import { cn } from '../lib/utils';

const BLEND_MODES: Array<{ id: BlendBrushMode; label: string }> = [
  { id: 'normal', label: 'Normal' },
  { id: 'smooth', label: 'Smooth' },
  { id: 'colorMix', label: 'Color Mix' },
  { id: 'softenEdges', label: 'Soften' },
];

const SHADING_MODES: Array<{ id: ShadingMode; label: string }> = [
  { id: 'dodge', label: 'Dodge' },
  { id: 'burn', label: 'Burn' },
  { id: 'highlight', label: 'Highlight' },
  { id: 'shadow', label: 'Shadow' },
  { id: 'midtone', label: 'Midtone' },
];

const SHADING_DIRS: Array<{ id: ShadingDirection; label: string }> = [
  { id: 'none', label: 'Off' },
  { id: 'top', label: 'Top' },
  { id: 'bottom', label: 'Bottom' },
  { id: 'left', label: 'Left' },
  { id: 'right', label: 'Right' },
  { id: 'custom', label: 'Angle' },
];

const CLONE_ORIENTATIONS: Array<{ id: CloneOrientationMode; label: string }> = [
  { id: 'fixed', label: 'Fixed' },
  { id: 'rotate90', label: '90°' },
  { id: 'rotate180', label: '180°' },
  { id: 'rotate270', label: '270°' },
  { id: 'flipH', label: 'Flip H' },
  { id: 'flipV', label: 'Flip V' },
  { id: 'followSurface', label: 'Surface' },
  { id: 'manual', label: 'Manual' },
];

const DITHER_PATTERNS: Array<{ id: DitherPatternId; label: string }> = [
  { id: 'checkerboard', label: 'Checker' },
  { id: 'density25', label: '25%' },
  { id: 'density50', label: '50%' },
  { id: 'density75', label: '75%' },
  { id: 'custom', label: 'Custom' },
];

const TEXTURE_PATTERNS: Array<{ id: TexturePatternId; label: string }> = [
  { id: 'bricks', label: 'Bricks' },
  { id: 'weave', label: 'Weave' },
  { id: 'scales', label: 'Scales' },
  { id: 'bark', label: 'Bark' },
  { id: 'dots', label: 'Dots' },
  { id: 'custom', label: 'Custom' },
];

const ORIENTATION_MODES: Array<{ id: BrushOrientationMode; label: string }> = [
  { id: 'fixed', label: 'Fixed' },
  { id: 'horizontal', label: 'Horizontal' },
  { id: 'vertical', label: 'Vertical' },
  { id: 'followStroke', label: 'Follow Stroke' },
  { id: 'followSurface', label: 'Follow Surface' },
  { id: 'manual', label: 'Manual' },
];

const PillButton: React.FC<{
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  ariaLabel?: string;
}> = ({ active, onClick, children, ariaLabel }) => (
  <button
    type="button"
    onClick={onClick}
    aria-label={ariaLabel}
    aria-pressed={active}
    className={cn(
      'rounded-[4px] border px-2 py-1 text-[10px] font-medium transition-colors whitespace-nowrap',
      active
        ? 'border-[#84cc16]/60 bg-[#84cc16]/16 text-[#a3e635]'
        : 'border-[#2b303a] bg-[#14171c] text-[#98a2b1] hover:border-[#3a414e] hover:text-[#e8ecf2]',
    )}
  >
    {children}
  </button>
);

export const BrushSettingsPanel: React.FC<{
  pane: WorkspacePaneId;
  tool: ToolId;
}> = ({ pane, tool }) => {
  const [presetMode, setPresetMode] = useState<'idle' | 'save' | 'rename'>('idle');
  const [presetNameInput, setPresetNameInput] = useState('');

  const settings = useToolStore((s) => s.settingsByTool[tool]);
  const mirror = useToolStore((s) => s.mirror);
  const selection = useToolStore((s) => s.selection);
  const cloneSource = useToolStore((s) => s.cloneSource);
  const clonePickingPane = useToolStore((s) => s.clonePickingPane);
  const brushPresets = useToolStore((s) => s.brushPresets);
  const activePresetId = useToolStore((s) => s.activePresetIdByPane[pane]);

  const setBrushSize = useToolStore((s) => s.setBrushSize);
  const setBrushOpacity = useToolStore((s) => s.setBrushOpacity);
  const setBrushHardness = useToolStore((s) => s.setBrushHardness);
  const setBrushStrength = useToolStore((s) => s.setBrushStrength);
  const setBrushSpacing = useToolStore((s) => s.setBrushSpacing);
  const setBrushRotation = useToolStore((s) => s.setBrushRotation);
  const setBucketTolerance = useToolStore((s) => s.setBucketTolerance);
  const setRectFilled = useToolStore((s) => s.setRectFilled);
  const toggleMirror = useToolStore((s) => s.toggleMirror);
  const setMirrorHorizontal = useToolStore((s) => s.setMirrorHorizontal);
  const setMirrorVertical = useToolStore((s) => s.setMirrorVertical);
  const setBrushOrientation = useToolStore((s) => s.setBrushOrientation);
  const setOrientationOverride = useToolStore((s) => s.setOrientationOverride);
  const setBlendMode = useToolStore((s) => s.setBlendMode);
  const setShadingMode = useToolStore((s) => s.setShadingMode);
  const setShadingIntensity = useToolStore((s) => s.setShadingIntensity);
  const setShadingDirection = useToolStore((s) => s.setShadingDirection);
  const setShadingAngle = useToolStore((s) => s.setShadingAngle);
  const setClonePickingPane = useToolStore((s) => s.setClonePickingPane);
  const setCloneOrientation = useToolStore((s) => s.setCloneOrientation);
  const setCloneManualRotation = useToolStore((s) => s.setCloneManualRotation);
  const setDitherPattern = useToolStore((s) => s.setDitherPattern);
  const toggleDitherMatrixCell = useToolStore((s) => s.toggleDitherMatrixCell);
  const setTexturePattern = useToolStore((s) => s.setTexturePattern);
  const setTextureScale = useToolStore((s) => s.setTextureScale);
  const toggleTextureMatrixCell = useToolStore((s) => s.toggleTextureMatrixCell);
  const setSelection = useToolStore((s) => s.setSelection);
  const setSelectionShape = useToolStore((s) => s.setSelectionShape);
  const setSelectionCombine = useToolStore((s) => s.setSelectionCombine);
  const setReplaceTolerance = useToolStore((s) => s.setReplaceTolerance);
  const setReplaceBodyPartOnly = useToolStore((s) => s.setReplaceBodyPartOnly);
  const setGradientType = useToolStore((s) => s.setGradientType);
  const setGradientColorMode = useToolStore((s) => s.setGradientColorMode);
  const setGradientStops = useToolStore((s) => s.setGradientStops);
  const setNoiseIntensity = useToolStore((s) => s.setNoiseIntensity);
  const setNoiseDensity = useToolStore((s) => s.setNoiseDensity);
  const setNoisePreserveColor = useToolStore((s) => s.setNoisePreserveColor);
  const saveBrushPreset = useToolStore((s) => s.saveBrushPreset);
  const applyBrushPreset = useToolStore((s) => s.applyBrushPreset);
  const renameBrushPreset = useToolStore((s) => s.renameBrushPreset);
  const duplicateBrushPreset = useToolStore((s) => s.duplicateBrushPreset);
  const deleteBrushPreset = useToolStore((s) => s.deleteBrushPreset);
  const restoreDefaultToolSettings = useToolStore((s) => s.restoreDefaultToolSettings);

  const cap = TOOL_CAPABILITIES[tool];
  const effectiveOrientation = getEffectiveOrientationMode(tool, settings);
  const hasPerBrushOverride = Boolean(settings.orientationOverrides[tool]);
  const panePresets = useMemo(
    () =>
      brushPresets.filter((p) => (pane === '3d' ? isToolSupportedIn3D(p.tool) : true)),
    [brushPresets, pane],
  );
  const activePreset = useMemo(
    () => panePresets.find((p) => p.id === activePresetId) ?? null,
    [panePresets, activePresetId],
  );

  const texturePreviewGrid = useMemo(() => {
    if (settings.texturePattern === 'custom') {
      return { size: 5, weights: settings.textureCustomMatrix };
    }
    return BUILTIN_TEXTURE_PATTERNS[settings.texturePattern];
  }, [settings.texturePattern, settings.textureCustomMatrix]);

  const clonePickingActive = clonePickingPane === pane;
  const showMirrorControl =
    tool !== 'eyedropper' && tool !== 'select' && tool !== 'move';

  const commitPresetForm = () => {
    const trimmed = presetNameInput.trim();
    if (!trimmed) {
      setPresetMode('idle');
      return;
    }
    if (presetMode === 'save') {
      saveBrushPreset(trimmed, tool, pane);
    } else if (presetMode === 'rename' && activePreset) {
      renameBrushPreset(activePreset.id, trimmed);
    }
    setPresetMode('idle');
    setPresetNameInput('');
  };

  return (
    <div className="space-y-2.5" data-brush-settings-panel={pane}>
      <p className="text-[10px] leading-snug text-[#7b8594]">{cap.description}</p>

      {/* Common Size */}
      {cap.hasSize && (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-[#8f98a6]">Brush Size</span>
            <span className="font-[var(--font-mono)] tabular-nums text-[#e8ecf2]">
              {settings.brushSize}px
            </span>
          </div>
          <Slider
            value={[settings.brushSize]}
            min={1}
            max={8}
            step={1}
            aria-label={`${pane.toUpperCase()} brush size`}
            onValueChange={([v]) => setBrushSize(tool, v)}
          />
        </div>
      )}

      {/* Opacity */}
      {cap.hasOpacity && (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-[#8f98a6]">Opacity</span>
            <span className="font-[var(--font-mono)] tabular-nums text-[#e8ecf2]">
              {Math.round(settings.brushOpacity * 100)}%
            </span>
          </div>
          <Slider
            value={[Math.round(settings.brushOpacity * 100)]}
            min={5}
            max={100}
            step={5}
            aria-label={`${pane.toUpperCase()} brush opacity`}
            onValueChange={([v]) => setBrushOpacity(tool, v / 100)}
          />
        </div>
      )}

      {/* Strength (Blend / Smudge) */}
      {cap.hasStrength && (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-[#8f98a6]">Strength</span>
            <span className="font-[var(--font-mono)] tabular-nums text-[#e8ecf2]">
              {Math.round(settings.brushStrength * 100)}%
            </span>
          </div>
          <Slider
            value={[Math.round(settings.brushStrength * 100)]}
            min={5}
            max={100}
            step={5}
            aria-label={`${pane.toUpperCase()} brush strength`}
            onValueChange={([v]) => setBrushStrength(tool, v / 100)}
          />
        </div>
      )}

      {/* Hardness (Clone) */}
      {cap.hasHardness && (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-[#8f98a6]">Hardness</span>
            <span className="font-[var(--font-mono)] tabular-nums text-[#e8ecf2]">
              {Math.round(settings.brushHardness * 100)}%
            </span>
          </div>
          <Slider
            value={[Math.round(settings.brushHardness * 100)]}
            min={10}
            max={100}
            step={5}
            aria-label={`${pane.toUpperCase()} brush hardness`}
            onValueChange={([v]) => setBrushHardness(tool, v / 100)}
          />
        </div>
      )}

      {/* Blend Brush Modes */}
      {cap.hasBlendMode && (
        <div className="space-y-1.5">
          <span className="block text-[11px] text-[#8f98a6]">Blend Mode</span>
          <div className="grid grid-cols-2 gap-1" role="group" aria-label="Blend mode">
            {BLEND_MODES.map((m) => (
              <PillButton
                key={m.id}
                active={settings.blendMode === m.id}
                onClick={() => setBlendMode(m.id)}
              >
                {m.label}
              </PillButton>
            ))}
          </div>
        </div>
      )}

      {/* Shading Brush */}
      {cap.hasShading && (
        <div className="space-y-2.5">
          <div className="space-y-1.5">
            <span className="block text-[11px] text-[#8f98a6]">Shading Mode</span>
            <div className="flex flex-wrap gap-1" role="group" aria-label="Shading mode">
              {SHADING_MODES.map((m) => (
                <PillButton
                  key={m.id}
                  active={settings.shadingMode === m.id}
                  onClick={() => setShadingMode(m.id)}
                >
                  {m.label}
                </PillButton>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#8f98a6]">Intensity</span>
              <span className="font-[var(--font-mono)] tabular-nums text-[#e8ecf2]">
                {Math.round(settings.shadingIntensity * 100)}%
              </span>
            </div>
            <Slider
              value={[Math.round(settings.shadingIntensity * 100)]}
              min={5}
              max={100}
              step={5}
              aria-label="Shading intensity"
              onValueChange={([v]) => setShadingIntensity(v / 100)}
            />
          </div>

          <div className="space-y-1.5">
            <span className="block text-[11px] text-[#8f98a6]">Light Direction</span>
            <div className="grid grid-cols-3 gap-1" role="group" aria-label="Shading direction">
              {SHADING_DIRS.map((d) => (
                <PillButton
                  key={d.id}
                  active={settings.shadingDirection === d.id}
                  onClick={() => setShadingDirection(d.id)}
                >
                  {d.label}
                </PillButton>
              ))}
            </div>
            {settings.shadingDirection === 'custom' && (
              <div className="space-y-1 pt-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#8f98a6]">Light Angle</span>
                  <span className="font-[var(--font-mono)] tabular-nums text-[#e8ecf2]">
                    {Math.round(settings.shadingAngle)}°
                  </span>
                </div>
                <Slider
                  value={[Math.round(settings.shadingAngle)]}
                  min={0}
                  max={360}
                  step={5}
                  aria-label="Shading angle"
                  onValueChange={([v]) => setShadingAngle(v)}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Clone Brush */}
      {cap.hasClone && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setClonePickingPane(clonePickingActive ? null : pane)}
              aria-pressed={clonePickingActive}
              aria-label="Pick clone source"
              className={cn(
                'flex flex-1 items-center justify-center gap-1.5 rounded-[4px] border px-2 py-1.5 text-[11px] font-medium transition-colors',
                clonePickingActive
                  ? 'border-[#38bdf8] bg-[#38bdf8]/20 text-[#7dd3fc]'
                  : 'border-[#2b303a] bg-[#14171c] text-[#e8ecf2] hover:border-[#3a414e]',
              )}
            >
              <Crosshair className="h-3.5 w-3.5" />
              <span>
                {clonePickingActive
                  ? `Click ${pane.toUpperCase()} Surface…`
                  : 'Pick Source (Alt+Click)'}
              </span>
            </button>
          </div>

          <div className="rounded-[4px] border border-[#2b303a] bg-[#121417] px-2 py-1 text-[10px] text-[#98a2b1]">
            {cloneSource ? (
              <span className="font-[var(--font-mono)] text-[#7dd3fc]">
                Source: ({cloneSource.x}, {cloneSource.y}) ·{' '}
                {cloneSource.layer === 'base' ? 'Inner' : 'Outer'}
                {cloneSource.part ? ` · ${cloneSource.part}` : ''}
              </span>
            ) : (
              <span>No source picked yet. Hold Alt+Click on skin.</span>
            )}
          </div>

          <div className="space-y-1.5">
            <span className="block text-[11px] text-[#8f98a6]">Clone Orientation</span>
            <div className="grid grid-cols-4 gap-1" role="group" aria-label="Clone orientation">
              {CLONE_ORIENTATIONS.map((c) => (
                <PillButton
                  key={c.id}
                  active={settings.cloneOrientation === c.id}
                  onClick={() => setCloneOrientation(c.id)}
                >
                  {c.label}
                </PillButton>
              ))}
            </div>
          </div>

          {settings.cloneOrientation === 'manual' && (
            <div className="space-y-1">
              <span className="block text-[11px] text-[#8f98a6]">Manual Rotation Step</span>
              <div className="grid grid-cols-4 gap-1">
                {([0, 90, 180, 270] as const).map((deg) => (
                  <PillButton
                    key={deg}
                    active={settings.cloneManualRotation === deg}
                    onClick={() => setCloneManualRotation(deg)}
                  >
                    {deg}°
                  </PillButton>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Dithering Brush */}
      {cap.hasDither && (
        <div className="space-y-2">
          <span className="block text-[11px] text-[#8f98a6]">Dither Pattern (FG / BG)</span>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Dither pattern">
            {DITHER_PATTERNS.map((p) => (
              <PillButton
                key={p.id}
                active={settings.ditherPattern === p.id}
                onClick={() => setDitherPattern(p.id)}
              >
                {p.label}
              </PillButton>
            ))}
          </div>

          {settings.ditherPattern === 'custom' && (
            <div className="space-y-1 pt-1">
              <span className="block text-[10px] text-[#7b8594]">4×4 Pattern Matrix (click cells)</span>
              <div className="grid w-24 grid-cols-4 gap-0.5 rounded-[4px] border border-[#2b303a] bg-[#121417] p-1">
                {settings.ditherCustomMatrix.slice(0, 16).map((cell, idx) => (
                  <button
                    key={idx}
                    type="button"
                    aria-label={`Dither cell ${idx + 1}`}
                    onClick={() => toggleDitherMatrixCell(idx)}
                    className={cn(
                      'h-4 w-4 rounded-[2px] border border-[#2b303a]',
                      cell ? 'bg-[#a3e635]' : 'bg-[#1e242b]',
                    )}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Texture Brush */}
      {cap.hasTexture && (
        <div className="space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex-1 space-y-1.5">
              <span className="block text-[11px] text-[#8f98a6]">Pattern Preset</span>
              <div className="grid grid-cols-3 gap-1" role="group" aria-label="Texture pattern">
                {TEXTURE_PATTERNS.map((t) => (
                  <PillButton
                    key={t.id}
                    active={settings.texturePattern === t.id}
                    onClick={() => setTexturePattern(t.id)}
                  >
                    {t.label}
                  </PillButton>
                ))}
              </div>
            </div>

            <div
              aria-label="Texture pattern preview"
              className="grid shrink-0 gap-px rounded-[4px] border border-[#2b303a] bg-[#121417] p-1"
              style={{
                gridTemplateColumns: `repeat(${texturePreviewGrid.size}, 6px)`,
              }}
            >
              {texturePreviewGrid.weights
                .slice(0, texturePreviewGrid.size * texturePreviewGrid.size)
                .map((w, i) => (
                  <span
                    key={i}
                    className="h-1.5 w-1.5 rounded-[1px]"
                    style={{
                      backgroundColor:
                        w > 0.05 ? `rgba(163, 230, 53, ${Math.max(0.25, w)})` : 'rgba(255,255,255,0.04)',
                    }}
                  />
                ))}
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#8f98a6]">Pattern Scale</span>
              <span className="font-[var(--font-mono)] tabular-nums text-[#e8ecf2]">
                {settings.textureScale}×
              </span>
            </div>
            <Slider
              value={[settings.textureScale]}
              min={1}
              max={3}
              step={1}
              aria-label="Texture scale"
              onValueChange={([v]) => setTextureScale(v)}
            />
          </div>

          {cap.hasSpacing && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[#8f98a6]">Spacing</span>
                <span className="font-[var(--font-mono)] tabular-nums text-[#e8ecf2]">
                  {settings.brushSpacing}px
                </span>
              </div>
              <Slider
                value={[settings.brushSpacing]}
                min={1}
                max={8}
                step={1}
                aria-label="Brush spacing"
                onValueChange={([v]) => setBrushSpacing(tool, v)}
              />
            </div>
          )}

          {cap.hasRotation && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[#8f98a6]">Pattern Rotation</span>
                <span className="font-[var(--font-mono)] tabular-nums text-[#e8ecf2]">
                  {Math.round(settings.brushRotation)}°
                </span>
              </div>
              <Slider
                value={[Math.round(settings.brushRotation)]}
                min={0}
                max={360}
                step={15}
                aria-label="Brush rotation"
                onValueChange={([v]) => setBrushRotation(tool, v)}
              />
            </div>
          )}

          {settings.texturePattern === 'custom' && (
            <div className="space-y-1">
              <span className="block text-[10px] text-[#7b8594]">5×5 Stamp Matrix</span>
              <div className="grid w-28 grid-cols-5 gap-0.5 rounded-[4px] border border-[#2b303a] bg-[#121417] p-1">
                {settings.textureCustomMatrix.slice(0, 25).map((cell, idx) => (
                  <button
                    key={idx}
                    type="button"
                    aria-label={`Texture cell ${idx + 1}`}
                    onClick={() => toggleTextureMatrixCell(idx)}
                    className={cn(
                      'h-4 w-4 rounded-[2px] border border-[#2b303a]',
                      cell ? 'bg-[#a3e635]' : 'bg-[#1e242b]',
                    )}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Selection & Selection Fill */}
      {cap.hasSelection && (
        <div className="space-y-2.5">
          <div className="space-y-1">
            <span className="block text-[11px] text-[#8f98a6]">Selection Shape</span>
            <div className="grid grid-cols-2 gap-1" role="group" aria-label="Selection shape">
              <PillButton
                active={settings.selectionShape === 'rect'}
                onClick={() => setSelectionShape('rect')}
              >
                Rectangle
              </PillButton>
              <PillButton
                active={settings.selectionShape === 'freehand'}
                onClick={() => setSelectionShape('freehand')}
              >
                Freehand
              </PillButton>
            </div>
          </div>

          <div className="space-y-1">
            <span className="block text-[11px] text-[#8f98a6]">Selection Mode</span>
            <div className="grid grid-cols-3 gap-1" role="group" aria-label="Selection mode">
              <PillButton
                active={settings.selectionCombine === 'replace'}
                onClick={() => setSelectionCombine('replace')}
              >
                Replace
              </PillButton>
              <PillButton
                active={settings.selectionCombine === 'add'}
                onClick={() => setSelectionCombine('add')}
              >
                Add
              </PillButton>
              <PillButton
                active={settings.selectionCombine === 'subtract'}
                onClick={() => setSelectionCombine('subtract')}
              >
                Subtract
              </PillButton>
            </div>
          </div>

          {selection && (
            <div className="flex items-center justify-between rounded-[4px] border border-[#2b303a] bg-[#121417] px-2 py-1">
              <span className="font-[var(--font-mono)] text-[10px] tabular-nums text-[#c5ccd7]">
                {selection.x},{selection.y} · {selection.w}×{selection.h}
              </span>
              <button
                type="button"
                onClick={() => setSelection(null)}
                className="text-[10px] font-medium text-[#a3e635] hover:underline"
              >
                Clear
              </button>
            </div>
          )}
        </div>
      )}

      {tool === 'selectFill' && (
        <div className="rounded-[4px] border border-[#2b303a] bg-[#121417] px-2 py-1.5 text-[10px] text-[#98a2b1]">
          {selection ? (
            <div className="flex items-center justify-between">
              <span className="text-[#a3e635]">
                Mask active ({selection.w}×{selection.h})
              </span>
              <button
                type="button"
                onClick={() => setSelection(null)}
                className="text-[#c5ccd7] hover:underline"
              >
                Clear
              </button>
            </div>
          ) : (
            <span>No active selection. Use Rectangular or Freehand Selection first.</span>
          )}
        </div>
      )}

      {/* Replace Color */}
      {cap.hasReplaceColor && (
        <div className="space-y-2.5">
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#8f98a6]">Color Tolerance</span>
              <span className="font-[var(--font-mono)] tabular-nums text-[#e8ecf2]">
                {settings.replaceTolerance}%
              </span>
            </div>
            <Slider
              value={[settings.replaceTolerance]}
              min={0}
              max={100}
              step={1}
              aria-label="Replace color tolerance"
              onValueChange={([v]) => setReplaceTolerance(v)}
            />
          </div>

          <div className="flex items-center justify-between text-[11px]">
            <span className="text-[#8f98a6]">Limit to Stroke Part</span>
            <Switch
              checked={settings.replaceBodyPartOnly}
              onCheckedChange={setReplaceBodyPartOnly}
              aria-label="Limit color replacement to body part"
            />
          </div>
        </div>
      )}

      {/* Gradient */}
      {cap.hasGradient && (
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-1" role="group" aria-label="Gradient type">
            <PillButton
              active={settings.gradientType === 'linear'}
              onClick={() => setGradientType('linear')}
            >
              Linear
            </PillButton>
            <PillButton
              active={settings.gradientType === 'radial'}
              onClick={() => setGradientType('radial')}
            >
              Radial
            </PillButton>
          </div>

          <div className="grid grid-cols-2 gap-1" role="group" aria-label="Gradient color mode">
            <PillButton
              active={settings.gradientColorMode === 'fgToBg'}
              onClick={() => setGradientColorMode('fgToBg')}
            >
              Multi-Stop
            </PillButton>
            <PillButton
              active={settings.gradientColorMode === 'fgToTransparent'}
              onClick={() => setGradientColorMode('fgToTransparent')}
            >
              FG → Clear
            </PillButton>
          </div>

          {settings.gradientColorMode === 'fgToBg' && (
            <div className="space-y-1.5 rounded-[4px] border border-[#2b303a] bg-[#121417] p-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-medium text-[#8f98a6]">Gradient Stops</span>
                <button
                  type="button"
                  onClick={() => {
                    if (settings.gradientStops.length >= 5) return;
                    setGradientStops([
                      ...settings.gradientStops,
                      { offset: 0.5, color: '#38bdf8' },
                    ]);
                  }}
                  aria-label="Add gradient stop"
                  className="flex items-center gap-0.5 text-[10px] text-[#a3e635] hover:underline"
                >
                  <Plus className="h-3 w-3" /> Add
                </button>
              </div>
              {settings.gradientStops.map((stop, idx) => (
                <div key={idx} className="flex items-center gap-1.5">
                  <input
                    type="color"
                    aria-label={`Gradient stop ${idx + 1} color`}
                    value={stop.color}
                    onChange={(e) => {
                      const next = settings.gradientStops.map((s, i) =>
                        i === idx ? { ...s, color: e.target.value } : s,
                      );
                      setGradientStops(next);
                    }}
                    className="h-5 w-6 shrink-0 cursor-pointer rounded-[3px] border border-[#2b303a] bg-transparent p-0"
                  />
                  <Slider
                    value={[Math.round(stop.offset * 100)]}
                    min={0}
                    max={100}
                    step={5}
                    aria-label={`Gradient stop ${idx + 1} position`}
                    onValueChange={([v]) => {
                      const next = settings.gradientStops.map((s, i) =>
                        i === idx ? { ...s, offset: v / 100 } : s,
                      );
                      setGradientStops(next);
                    }}
                  />
                  {settings.gradientStops.length > 2 && (
                    <button
                      type="button"
                      aria-label={`Remove stop ${idx + 1}`}
                      onClick={() =>
                        setGradientStops(settings.gradientStops.filter((_, i) => i !== idx))
                      }
                      className="text-[#7b8594] hover:text-[#fca5a5]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Noise */}
      {cap.hasNoise && (
        <div className="space-y-2.5">
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#8f98a6]">Noise Intensity</span>
              <span className="font-[var(--font-mono)] tabular-nums text-[#e8ecf2]">
                {Math.round(settings.noiseIntensity * 100)}%
              </span>
            </div>
            <Slider
              value={[Math.round(settings.noiseIntensity * 100)]}
              min={5}
              max={100}
              step={5}
              aria-label="Noise intensity"
              onValueChange={([v]) => setNoiseIntensity(v / 100)}
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#8f98a6]">Noise Density</span>
              <span className="font-[var(--font-mono)] tabular-nums text-[#e8ecf2]">
                {Math.round(settings.noiseDensity * 100)}%
              </span>
            </div>
            <Slider
              value={[Math.round(settings.noiseDensity * 100)]}
              min={10}
              max={100}
              step={5}
              aria-label="Noise density"
              onValueChange={([v]) => setNoiseDensity(v / 100)}
            />
          </div>

          <div className="flex items-center justify-between text-[11px]">
            <span className="text-[#8f98a6]">Preserve Existing Color</span>
            <Switch
              checked={settings.noisePreserveColor}
              onCheckedChange={setNoisePreserveColor}
              aria-label="Preserve existing pixel colors during noise"
            />
          </div>
        </div>
      )}

      {/* Bucket Fill Tolerance */}
      {cap.hasBucket && (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-[#8f98a6]">Tolerance</span>
            <span className="font-[var(--font-mono)] tabular-nums text-[#e8ecf2]">
              {settings.bucketTolerance}%
            </span>
          </div>
          <Slider
            value={[settings.bucketTolerance]}
            min={0}
            max={100}
            step={1}
            aria-label="Bucket fill tolerance"
            onValueChange={([v]) => setBucketTolerance(v)}
          />
        </div>
      )}

      {/* Rectangle Fill */}
      {cap.hasRectFill && (
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-[#8f98a6]">Fill Rectangle</span>
          <Switch
            checked={settings.rectFilled}
            onCheckedChange={setRectFilled}
            aria-label="Fill rectangle"
          />
        </div>
      )}

      {/* Shared Mirror Symmetry */}
      {showMirrorControl && (
        <div className="flex items-center justify-between gap-2 border-t border-[#2b303a] pt-2">
          <button
            type="button"
            onClick={toggleMirror}
            aria-pressed={mirror.enabled}
            aria-label="Toggle mirror painting (S)"
            className={cn(
              'flex h-6 items-center gap-1.5 rounded-[4px] border px-2 text-[10px] font-medium transition-colors',
              mirror.enabled
                ? 'border-[#84cc16]/60 bg-[#84cc16]/16 text-[#a3e635]'
                : 'border-[#2b303a] bg-[#14171c] text-[#98a2b1] hover:text-[#e8ecf2]',
            )}
          >
            <FlipHorizontal2 className="h-3 w-3" />
            <span>Mirror: {mirror.enabled ? 'On' : 'Off'}</span>
          </button>

          {mirror.enabled && (
            <div className="flex items-center gap-1">
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => setMirrorHorizontal(!mirror.horizontal)}
                    aria-pressed={mirror.horizontal}
                    aria-label="Horizontal symmetry (left to right)"
                    className={cn(
                      'h-6 w-6 rounded-[4px] border text-[10px] font-semibold',
                      mirror.horizontal
                        ? 'border-[#84cc16]/60 bg-[#84cc16]/16 text-[#a3e635]'
                        : 'border-[#2b303a] bg-[#121417] text-[#687382]',
                    )}
                  >
                    H
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top">
                  <TooltipLabel label="Horizontal Symmetry" description="Mirror left ↔ right" />
                </TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => setMirrorVertical(!mirror.vertical)}
                    aria-pressed={mirror.vertical}
                    aria-label="Vertical symmetry (top to bottom)"
                    className={cn(
                      'h-6 w-6 rounded-[4px] border text-[10px] font-semibold',
                      mirror.vertical
                        ? 'border-[#84cc16]/60 bg-[#84cc16]/16 text-[#a3e635]'
                        : 'border-[#2b303a] bg-[#121417] text-[#687382]',
                    )}
                  >
                    V
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top">
                  <TooltipLabel label="Vertical Symmetry" description="Mirror top ↕ bottom" />
                </TooltipContent>
              </Tooltip>
            </div>
          )}
        </div>
      )}

      {/* Shared Brush Orientation System */}
      {cap.hasOrientation && (
        <div className="space-y-1.5 border-t border-[#2b303a] pt-2.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-[#8f98a6]">Brush Orientation</span>
            <button
              type="button"
              onClick={() =>
                setOrientationOverride(
                  tool,
                  hasPerBrushOverride ? null : effectiveOrientation,
                )
              }
              aria-pressed={hasPerBrushOverride}
              className="text-[10px] font-medium text-[#a3e635] hover:underline"
            >
              {hasPerBrushOverride ? 'Custom (Clear)' : 'Brush Mode'}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1" role="group" aria-label="Brush orientation">
            {ORIENTATION_MODES.map((o) => (
              <PillButton
                key={o.id}
                active={effectiveOrientation === o.id}
                onClick={() =>
                  hasPerBrushOverride
                    ? setOrientationOverride(tool, o.id)
                    : setBrushOrientation(tool, o.id)
                }
              >
                {o.label}
              </PillButton>
            ))}
          </div>
        </div>
      )}

      {/* Brush Presets Management */}
      <div className="space-y-1.5 border-t border-[#2b303a] pt-2.5" data-brush-presets={pane}>
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#7b8594]">
            Brush Presets
          </span>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => restoreDefaultToolSettings(tool, pane)}
                aria-label={`Restore default ${cap.label} settings`}
                className="flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[10px] text-[#8f98a6] hover:bg-[#242931] hover:text-[#e8ecf2]"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset</span>
              </button>
            </TooltipTrigger>
            <TooltipContent side="top">
              <TooltipLabel label="Restore default settings for this tool" />
            </TooltipContent>
          </Tooltip>
        </div>

        {panePresets.length > 0 && (
          <select
            aria-label={`Select ${pane.toUpperCase()} custom brush preset`}
            value={activePresetId ?? ''}
            onChange={(e) => {
              if (e.target.value) applyBrushPreset(e.target.value, pane);
            }}
            className="h-7 w-full rounded-[4px] border border-[#2b303a] bg-[#121417] px-2 text-[11px] text-[#e8ecf2] focus:border-[#84cc16] focus:outline-none"
          >
            <option value="">Custom settings…</option>
            {panePresets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({TOOL_CAPABILITIES[p.tool]?.label ?? p.tool})
              </option>
            ))}
          </select>
        )}

        {presetMode !== 'idle' ? (
          <div className="flex items-center gap-1">
            <input
              type="text"
              autoFocus
              aria-label="Brush preset name"
              placeholder={presetMode === 'save' ? 'Preset name…' : 'New preset name…'}
              value={presetNameInput}
              onChange={(e) => setPresetNameInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitPresetForm();
                if (e.key === 'Escape') {
                  setPresetMode('idle');
                  setPresetNameInput('');
                }
              }}
              className="h-7 min-w-0 flex-1 rounded-[4px] border border-[#3a414e] bg-[#121417] px-2 text-[11px] text-[#e8ecf2] focus:border-[#84cc16] focus:outline-none"
            />
            <button
              type="button"
              onClick={commitPresetForm}
              aria-label="Confirm preset name"
              className="flex h-7 w-7 items-center justify-center rounded-[4px] bg-[#84cc16] text-[#0f1606] hover:bg-[#a3e635]"
            >
              <Check className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setPresetMode('idle');
                setPresetNameInput('');
              }}
              aria-label="Cancel preset edit"
              className="flex h-7 w-7 items-center justify-center rounded-[4px] border border-[#2b303a] bg-[#21252c] text-[#98a2b1] hover:text-[#e8ecf2]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setPresetNameInput(`${cap.label} Preset`);
                setPresetMode('save');
              }}
              aria-label={`Save ${pane.toUpperCase()} brush preset`}
              className="flex flex-1 items-center justify-center gap-1 rounded-[4px] border border-[#2b303a] bg-[#21252c] px-2 py-1 text-[10px] font-medium text-[#e8ecf2] hover:border-[#3a414e] hover:bg-[#2a2f38]"
            >
              <FolderPlus className="h-3 w-3 text-[#a3e635]" />
              <span>Save Preset</span>
            </button>

            {activePreset && (
              <>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => {
                        setPresetNameInput(activePreset.name);
                        setPresetMode('rename');
                      }}
                      aria-label="Rename brush preset"
                      className="flex h-6 w-6 items-center justify-center rounded-[4px] border border-[#2b303a] bg-[#21252c] text-[#98a2b1] hover:text-[#e8ecf2]"
                    >
                      <PencilLine className="h-3 w-3" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="top">
                    <TooltipLabel label="Rename Preset" />
                  </TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => duplicateBrushPreset(activePreset.id, pane)}
                      aria-label="Duplicate brush preset"
                      className="flex h-6 w-6 items-center justify-center rounded-[4px] border border-[#2b303a] bg-[#21252c] text-[#98a2b1] hover:text-[#e8ecf2]"
                    >
                      <Copy className="h-3 w-3" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="top">
                    <TooltipLabel label="Duplicate Preset" />
                  </TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => deleteBrushPreset(activePreset.id)}
                      aria-label="Delete brush preset"
                      className="flex h-6 w-6 items-center justify-center rounded-[4px] border border-[#2b303a] bg-[#21252c] text-[#98a2b1] hover:text-[#fca5a5]"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="top">
                    <TooltipLabel label="Delete Preset" />
                  </TooltipContent>
                </Tooltip>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
