import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Crosshair,
  FlipHorizontal2,
  FlipVertical2,
  FolderPlus,
  PencilLine,
  Plus,
  RotateCcw,
  Scissors,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from './ui/button';
import { DRAW_CONSTRAINT_LABELS, type DrawConstraintMode } from '../engine/drawConstraint';
import { Input } from './ui/input';
import { CustomSelect } from './ui/select';
import { Slider } from './ui/slider';
import { Switch } from './ui/switch';
import { Tooltip, TooltipContent, TooltipLabel, TooltipTrigger } from './ui/tooltip';
import { useToolStore } from '../stores/toolStore';
import { getCompositeBuffer, useSkinStore } from '../stores/skinStore';
import { useEditorStore } from '../stores/editorStore';
import { openContextMenuFromEvent } from '../stores/contextMenuStore';
import { TOOL_CAPABILITIES } from '../engine/brushPresets';
import { BUILTIN_TEXTURE_PATTERNS } from '../engine/advancedBrushes';
import { captureSelectionAsTextureStamp } from '../engine/skinDesignBrushes';
import { enterSelectionTransform } from '../engine/selectionWorkflow';
import { getEffectiveOrientationMode } from '../engine/brushOrientation';
import { isToolSupportedIn3D } from '../engine/workspaceTools';
import { buildBrushPresetContextMenu } from '../engine/contextMenuBuilders';
import { shouldAllowNativeContextMenu } from '../engine/contextMenuRegistry';
import type {
  BlendBrushMode,
  BrushOrientationMode,
  CloneOrientationMode,
  ClusterShapeId,
  DitherPatternId,
  EdgeHighlightDirection,
  EdgeHighlightMode,
  OutlinePlacement,
  ShadingDirection,
  ShadingMode,
  TexturePatternId,
  ToolId,
  WorkspacePaneId,
} from '../types/skin';
import { cn } from '../lib/utils';
import {
  CHECKER_PRESET_IDS,
  CHECKER_PRESETS,
  isCheckerPattern,
  type CheckerPatternId,
} from '../engine/checkerPatterns';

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
  { id: 'stripes', label: 'Stripes' },
  { id: 'checkerboard', label: 'Checker' },
  { id: 'dots', label: 'Dots' },
  { id: 'crosses', label: 'Crosses' },
  { id: 'diamond', label: 'Diamond' },
  { id: 'bricks', label: 'Bricks' },
  { id: 'weave', label: 'Weave' },
  { id: 'scales', label: 'Scales' },
  { id: 'bark', label: 'Bark' },
  { id: 'custom', label: 'Custom' },
];

const OUTLINE_PLACEMENTS: Array<{ id: OutlinePlacement; label: string }> = [
  { id: 'inside', label: 'Inside' },
  { id: 'outside', label: 'Outside' },
  { id: 'centered', label: 'Centered' },
];

const CLUSTER_SHAPES: Array<{ id: ClusterShapeId; label: string }> = [
  { id: 'diagonal', label: 'Diagonal' },
  { id: 'stepped', label: 'Stepped' },
  { id: 'diamond', label: 'Diamond' },
  { id: 'cross', label: 'Cross' },
  { id: 'square', label: 'Square' },
  { id: 'custom', label: 'Custom' },
];

const EDGE_MODES: Array<{ id: EdgeHighlightMode; label: string }> = [
  { id: 'inner', label: 'Inner Edge' },
  { id: 'outer', label: 'Outer Rim' },
];

const EDGE_DIRS: Array<{ id: EdgeHighlightDirection; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'topLeft', label: 'Top-Left' },
  { id: 'top', label: 'Top' },
  { id: 'topRight', label: 'Top-Right' },
  { id: 'left', label: 'Left' },
  { id: 'right', label: 'Right' },
  { id: 'bottom', label: 'Bottom' },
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
  <Button
    type="button"
    variant={active ? 'chipActive' : 'chip'}
    size="xs"
    onClick={onClick}
    aria-label={ariaLabel}
    aria-pressed={active}
    className="h-auto py-1 text-[10px]"
  >
    {children}
  </Button>
);

const DRAW_CONSTRAINT_OPTIONS: Array<{
  id: DrawConstraintMode;
  label: string;
  description: string;
}> = [
  {
    id: 'unrestricted',
    label: 'Off',
    description: 'Draw anywhere on the texture, including unused areas.',
  },
  {
    id: 'skin-regions',
    label: 'Skin Regions',
    description:
      'Only pixels inside the recognized Minecraft UV regions can change. Classic and slim layouts are handled automatically.',
  },
  {
    id: 'uv-region',
    label: 'Current UV Part',
    description:
      'Only the body part chosen in the UV part selector can change. Select a part to enable this mode.',
  },
];

/** Constrain Drawing to Skin Area: writes are blocked at the pixel-write stage. */
const DrawConstraintControl: React.FC<{
  mode: DrawConstraintMode;
  onChange: (mode: DrawConstraintMode) => void;
  hasActivePart: boolean;
}> = ({ mode, onChange, hasActivePart }) => {
  const active = DRAW_CONSTRAINT_OPTIONS.find((o) => o.id === mode) ?? DRAW_CONSTRAINT_OPTIONS[0];
  return (
    <div className="space-y-1" data-testid="draw-constraint-control">
      <div className="flex items-center justify-between text-[11px]">
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="cursor-help text-[#8f98a6]">Constrain to Skin Area</span>
          </TooltipTrigger>
          <TooltipContent side="top">
            <TooltipLabel label="Constrain Drawing to Skin Area" description={active.description} />
          </TooltipContent>
        </Tooltip>
        <span
          data-testid="draw-constraint-active"
          className={
            mode === 'unrestricted'
              ? 'text-[10px] text-[#7b8594]'
              : 'text-[10px] font-semibold text-[#bef264]'
          }
        >
          {DRAW_CONSTRAINT_LABELS[mode]}
          {mode === 'uv-region' && !hasActivePart ? ' (no part selected)' : ''}
        </span>
      </div>
      <div className="grid grid-cols-3 gap-1" role="group" aria-label="Constrain drawing to skin area">
        {DRAW_CONSTRAINT_OPTIONS.map((opt) => {
          const disabled = opt.id === 'uv-region' && !hasActivePart;
          return (
            <Tooltip key={opt.id}>
              <TooltipTrigger asChild>
                <span className="block">
                  <PillButton
                    active={mode === opt.id}
                    onClick={() => {
                      if (!disabled) onChange(opt.id);
                    }}
                    ariaLabel={`Constrain drawing: ${opt.label}`}
                  >
                    {opt.label}
                  </PillButton>
                </span>
              </TooltipTrigger>
              <TooltipContent side="top">
                <TooltipLabel
                  label={opt.label}
                  description={disabled ? 'Select a UV part first' : opt.description}
                />
              </TooltipContent>
            </Tooltip>
          );
        })}
      </div>
    </div>
  );
};

export const BrushSettingsPanel: React.FC<{
  pane: WorkspacePaneId;
  tool: ToolId;
}> = ({ pane, tool }) => {
  const [presetMode, setPresetMode] = useState<'idle' | 'save' | 'rename'>('idle');
  const [presetNameInput, setPresetNameInput] = useState('');

  const settings = useToolStore((s) => s.settingsByTool[tool]);
  const mirror = useToolStore((s) => s.mirror);
  const selection = useToolStore((s) => s.selection);
  const drawConstraint = useToolStore((s) => s.drawConstraint);
  const setDrawConstraint = useToolStore((s) => s.setDrawConstraint);
  const activeBodyPart = useEditorStore((s) => s.activeBodyPart);
  const cloneSource = useToolStore((s) => s.cloneSource);
  const clonePickingPane = useToolStore((s) => s.clonePickingPane);
  const brushPresets = useToolStore((s) => s.brushPresets);
  const activePresetId = useToolStore((s) => s.activePresetIdByPane[pane]);
  const format = useSkinStore((s) => s.format);
  const showToast = useEditorStore((s) => s.showToast);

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
  const setTextureFlipH = useToolStore((s) => s.setTextureFlipH);
  const setTextureFlipV = useToolStore((s) => s.setTextureFlipV);
  const toggleTextureMatrixCell = useToolStore((s) => s.toggleTextureMatrixCell);
  const setTextureCustomStamp = useToolStore((s) => s.setTextureCustomStamp);
  const setOutlineUseFg = useToolStore((s) => s.setOutlineUseFg);
  const setOutlineColor = useToolStore((s) => s.setOutlineColor);
  const setOutlineThickness = useToolStore((s) => s.setOutlineThickness);
  const setOutlinePlacement = useToolStore((s) => s.setOutlinePlacement);
  const setOutlineAlphaThreshold = useToolStore((s) => s.setOutlineAlphaThreshold);
  const setClusterShape = useToolStore((s) => s.setClusterShape);
  const setClusterSize = useToolStore((s) => s.setClusterSize);
  const toggleClusterMatrixCell = useToolStore((s) => s.toggleClusterMatrixCell);
  const setEdgeHighlightMode = useToolStore((s) => s.setEdgeHighlightMode);
  const setEdgeHighlightDirection = useToolStore((s) => s.setEdgeHighlightDirection);
  const setEdgeHighlightIntensity = useToolStore((s) => s.setEdgeHighlightIntensity);
  const setEdgeHighlightThreshold = useToolStore((s) => s.setEdgeHighlightThreshold);
  const setScatterDensity = useToolStore((s) => s.setScatterDensity);
  const setScatterSpacing = useToolStore((s) => s.setScatterSpacing);
  const setScatterFragmentSize = useToolStore((s) => s.setScatterFragmentSize);
  const setScatterRandomness = useToolStore((s) => s.setScatterRandomness);
  const setScatterColorVariation = useToolStore((s) => s.setScatterColorVariation);
  const randomizeScatterSeed = useToolStore((s) => s.randomizeScatterSeed);
  const addPaletteRemapRule = useToolStore((s) => s.addPaletteRemapRule);
  const updatePaletteRemapRule = useToolStore((s) => s.updatePaletteRemapRule);
  const removePaletteRemapRule = useToolStore((s) => s.removePaletteRemapRule);
  const setPaletteRemapTolerance = useToolStore((s) => s.setPaletteRemapTolerance);
  const setPaletteRemapPreserveLuminance = useToolStore(
    (s) => s.setPaletteRemapPreserveLuminance,
  );
  const setSelection = useToolStore((s) => s.setSelection);
  const setSelectionShape = useToolStore((s) => s.setSelectionShape);
  const setSelectionCombine = useToolStore((s) => s.setSelectionCombine);
  const setReplaceTolerance = useToolStore((s) => s.setReplaceTolerance);
  const setWandTolerance = useToolStore((s) => s.setWandTolerance);
  const setWandContiguous = useToolStore((s) => s.setWandContiguous);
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
    if (isCheckerPattern(settings.texturePattern)) {
      const preset = CHECKER_PRESETS[settings.texturePattern];
      return { size: preset.size, weights: Array.from(preset.tile) };
    }
    return BUILTIN_TEXTURE_PATTERNS[settings.texturePattern];
  }, [settings.texturePattern, settings.textureCustomMatrix]);

  const handleCaptureSelectionStamp = () => {
    if (!selection) {
      showToast('Create a selection first to capture a custom stamp', 'neutral');
      return;
    }
    const stamp = captureSelectionAsTextureStamp(getCompositeBuffer(), selection, format);
    if (!stamp) {
      showToast('Selected region has no opaque pixels to capture', 'neutral');
      return;
    }
    setTextureCustomStamp(stamp);
    showToast(`Captured ${stamp.width}×${stamp.height} pattern stamp`, 'success');
  };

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

      {/* Drawing constraint: limit pixel writes to skin UV regions */}
      {(cap.hasOpacity || cap.hasSize) && (
        <DrawConstraintControl
          mode={drawConstraint}
          onChange={setDrawConstraint}
          hasActivePart={Boolean(activeBodyPart)}
        />
      )}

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
                'flex flex-1 items-center justify-center gap-1.5 rounded-none border px-2 py-1.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                clonePickingActive
                  ? 'border-[#38bdf8] bg-[#38bdf8]/20 text-[#7dd3fc] font-semibold shadow-[inset_0_-2px_0_0_#38bdf8]'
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

          <div className="rounded-none border border-[#2b303a] bg-[#121417] px-2 py-1 text-[10px] text-[#98a2b1]">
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
              <div className="grid w-24 grid-cols-4 gap-0.5 rounded-none border border-[#2b303a] bg-[#121417] p-1">
                {settings.ditherCustomMatrix.slice(0, 16).map((cell, idx) => (
                  <button
                    key={idx}
                    type="button"
                    aria-label={`Dither cell ${idx + 1}`}
                    aria-pressed={Boolean(cell)}
                    onClick={() => toggleDitherMatrixCell(idx)}
                    className={cn(
                      'h-4 w-4 rounded-none border transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                      cell ? 'border-[#bef264] bg-[#a3e635]' : 'border-[#2b303a] bg-[#1e242b] hover:border-[#495365]',
                    )}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Pattern Stamp Brush */}
      {cap.hasTexture && (
        <div className="space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex-1 space-y-1.5">
              <span className="block text-[11px] text-[#8f98a6]">Checkerboard</span>
              <div className="grid grid-cols-3 gap-1" role="group" aria-label="Checkerboard presets">
                {CHECKER_PRESET_IDS.map((id: CheckerPatternId) => {
                  const preset = CHECKER_PRESETS[id];
                  const selected = settings.texturePattern === id;
                  const cell = 32 / preset.size;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={selected}
                      aria-label={`${preset.label} pattern`}
                      title={`${preset.label}: ${preset.size}×${preset.size} pixel tile`}
                      onClick={() => setTexturePattern(id)}
                      className={cn(
                        'flex flex-col items-center gap-1 rounded-none border p-1 text-[10px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                        selected
                          ? 'border-[#84cc16]/80 bg-[#1c2418] text-[#bef264] font-semibold shadow-[inset_0_-2px_0_0_#84cc16]'
                          : 'border-[#2b303a] bg-[#14171c] text-[#98a2b1] font-medium hover:border-[#3e4654] hover:text-[#e8ecf2]',
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className="grid border border-[#2b303a] bg-[#0f1216]"
                        style={{
                          gridTemplateColumns: `repeat(${preset.size}, ${cell}px)`,
                          width: 32,
                          height: 32,
                        }}
                      >
                        {Array.from(preset.tile).map((w, i) => (
                          <span
                            key={i}
                            style={{ backgroundColor: w ? (selected ? '#a3e635' : '#64748b') : 'transparent' }}
                          />
                        ))}
                      </span>
                      <span>{preset.size}×{preset.size}</span>
                    </button>
                  );
                })}
              </div>
              <span className="block text-[11px] text-[#8f98a6]">Pattern Motif</span>
              <div className="grid grid-cols-2 gap-1" role="group" aria-label="Pattern motif">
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

            {settings.texturePattern === 'custom' && settings.textureCustomStamp ? (
              <div
                aria-label="Captured RGBA stamp preview"
                className="grid shrink-0 gap-px rounded-none border border-[#2b303a] bg-[#121417] p-1"
                style={{
                  gridTemplateColumns: `repeat(${Math.min(8, settings.textureCustomStamp.width)}, 5px)`,
                }}
              >
                {Array.from(
                  {
                    length:
                      Math.min(8, settings.textureCustomStamp.width) *
                      Math.min(8, settings.textureCustomStamp.height),
                  },
                  (_, i) => {
                    const cols = Math.min(8, settings.textureCustomStamp!.width);
                    const x = i % cols;
                    const y = Math.floor(i / cols);
                    const idx = (y * settings.textureCustomStamp!.width + x) * 4;
                    const r = settings.textureCustomStamp!.pixels[idx] ?? 0;
                    const g = settings.textureCustomStamp!.pixels[idx + 1] ?? 0;
                    const b = settings.textureCustomStamp!.pixels[idx + 2] ?? 0;
                    const a = (settings.textureCustomStamp!.pixels[idx + 3] ?? 0) / 255;
                    return (
                      <span
                        key={i}
                        className="h-[5px] w-[5px] rounded-none"
                        style={{
                          backgroundColor:
                            a > 0.02
                              ? `rgba(${r}, ${g}, ${b}, ${a.toFixed(2)})`
                              : 'rgba(255,255,255,0.04)',
                        }}
                      />
                    );
                  },
                )}
              </div>
            ) : (
              <div
                aria-label="Texture pattern preview"
                className="grid shrink-0 gap-px rounded-none border border-[#2b303a] bg-[#121417] p-1"
                style={{
                  gridTemplateColumns: `repeat(${texturePreviewGrid.size}, 6px)`,
                }}
              >
                {texturePreviewGrid.weights
                  .slice(0, texturePreviewGrid.size * texturePreviewGrid.size)
                  .map((w, i) => (
                    <span
                      key={i}
                      className="h-1.5 w-1.5 rounded-none"
                      style={{
                        backgroundColor:
                          w > 0.05
                            ? `rgba(163, 230, 53, ${Math.max(0.25, w)})`
                            : 'rgba(255,255,255,0.04)',
                      }}
                    />
                  ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant={settings.textureFlipH ? 'chipActive' : 'chip'}
              size="xs"
              onClick={() => setTextureFlipH(!settings.textureFlipH)}
              aria-pressed={settings.textureFlipH}
              aria-label="Flip pattern horizontally"
              className="flex-1 text-[10px]"
            >
              <FlipHorizontal2 className="h-3 w-3" />
              <span>Flip H</span>
            </Button>
            <Button
              type="button"
              variant={settings.textureFlipV ? 'chipActive' : 'chip'}
              size="xs"
              onClick={() => setTextureFlipV(!settings.textureFlipV)}
              aria-pressed={settings.textureFlipV}
              aria-label="Flip pattern vertically"
              className="flex-1 text-[10px]"
            >
              <FlipVertical2 className="h-3 w-3" />
              <span>Flip V</span>
            </Button>
          </div>

          <div className="flex items-center gap-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="flex flex-1" tabIndex={!selection ? 0 : undefined}>
                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    disabled={!selection}
                    onClick={handleCaptureSelectionStamp}
                    aria-label="Capture custom stamp from selection"
                    className="flex-1 text-[10px]"
                  >
                    <Scissors className="h-3 w-3 text-[#a3e635]" />
                    <span>Capture Selection</span>
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent side="top">
                <TooltipLabel
                  label="Capture Custom Stamp"
                  description={
                    selection
                      ? `Capture ${selection.w}×${selection.h} selection preserving alpha`
                      : 'Select a region first to capture as a custom stamp'
                  }
                />
              </TooltipContent>
            </Tooltip>
            {settings.textureCustomStamp && (
              <Button
                type="button"
                variant="ghost"
                size="iconXs"
                onClick={() => setTextureCustomStamp(null)}
                aria-label="Clear captured custom stamp"
              >
                <X className="h-3 w-3" />
              </Button>
            )}
          </div>

          {!isCheckerPattern(settings.texturePattern) && (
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
          )}

          {settings.texturePattern === 'custom' && !settings.textureCustomStamp && (
            <div className="space-y-1">
              <span className="block text-[10px] text-[#7b8594]">5×5 Stamp Matrix</span>
              <div className="grid w-28 grid-cols-5 gap-0.5 rounded-none border border-[#2b303a] bg-[#121417] p-1">
                {settings.textureCustomMatrix.slice(0, 25).map((cell, idx) => (
                  <button
                    key={idx}
                    type="button"
                    aria-label={`Texture cell ${idx + 1}`}
                    aria-pressed={Boolean(cell)}
                    onClick={() => toggleTextureMatrixCell(idx)}
                    className={cn(
                      'h-4 w-4 rounded-none border transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                      cell
                        ? 'border-[#bef264] bg-[#a3e635]'
                        : 'border-[#2b303a] bg-[#1e242b] hover:border-[#495365]',
                    )}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Outline Brush */}
      {cap.hasOutline && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-[#8f98a6]">Use Foreground Color</span>
            <Switch
              checked={settings.outlineUseFg}
              onCheckedChange={setOutlineUseFg}
              aria-label="Use foreground color for outline"
            />
          </div>

          {!settings.outlineUseFg && (
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-[#8f98a6]">Outline Color</span>
              <div className="flex items-center gap-1.5">
                <span className="font-[var(--font-mono)] text-[10px] text-[#c5ccd7]">
                  {settings.outlineColor.toUpperCase()}
                </span>
                <input
                  type="color"
                  aria-label="Outline color"
                  value={settings.outlineColor}
                  onChange={(e) => setOutlineColor(e.target.value)}
                  className="h-5 w-7 cursor-pointer rounded-none border border-[#2b303a] bg-transparent p-0"
                />
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <span className="block text-[11px] text-[#8f98a6]">Placement</span>
            <div className="grid grid-cols-3 gap-1" role="group" aria-label="Outline placement">
              {OUTLINE_PLACEMENTS.map((p) => (
                <PillButton
                  key={p.id}
                  active={settings.outlinePlacement === p.id}
                  onClick={() => setOutlinePlacement(p.id)}
                >
                  {p.label}
                </PillButton>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-[11px] text-[#8f98a6]">Thickness</span>
            <div className="grid grid-cols-3 gap-1" role="group" aria-label="Outline thickness">
              {[1, 2, 3].map((t) => (
                <PillButton
                  key={t}
                  active={settings.outlineThickness === t}
                  onClick={() => setOutlineThickness(t)}
                >
                  {t}px
                </PillButton>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#8f98a6]">Alpha Threshold</span>
              <span className="font-[var(--font-mono)] tabular-nums text-[#e8ecf2]">
                {settings.outlineAlphaThreshold}
              </span>
            </div>
            <Slider
              value={[settings.outlineAlphaThreshold]}
              min={1}
              max={250}
              step={5}
              aria-label="Outline alpha threshold"
              onValueChange={([v]) => setOutlineAlphaThreshold(v)}
            />
          </div>
        </div>
      )}

      {/* Cluster Brush */}
      {cap.hasCluster && (
        <div className="space-y-2.5">
          <div className="space-y-1.5">
            <span className="block text-[11px] text-[#8f98a6]">Cluster Shape</span>
            <div className="grid grid-cols-3 gap-1" role="group" aria-label="Cluster shape">
              {CLUSTER_SHAPES.map((s) => (
                <PillButton
                  key={s.id}
                  active={settings.clusterShape === s.id}
                  onClick={() => setClusterShape(s.id)}
                >
                  {s.label}
                </PillButton>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#8f98a6]">Cluster Size</span>
              <span className="font-[var(--font-mono)] tabular-nums text-[#e8ecf2]">
                {settings.clusterSize}px
              </span>
            </div>
            <Slider
              value={[settings.clusterSize]}
              min={2}
              max={7}
              step={1}
              aria-label="Cluster size"
              onValueChange={([v]) => setClusterSize(v)}
            />
          </div>

          {settings.clusterShape === 'custom' && (
            <div className="space-y-1">
              <span className="block text-[10px] text-[#7b8594]">5×5 Cluster Matrix</span>
              <div className="grid w-28 grid-cols-5 gap-0.5 rounded-none border border-[#2b303a] bg-[#121417] p-1">
                {settings.clusterCustomMatrix.slice(0, 25).map((cell, idx) => (
                  <button
                    key={idx}
                    type="button"
                    aria-label={`Cluster cell ${idx + 1}`}
                    aria-pressed={Boolean(cell)}
                    onClick={() => toggleClusterMatrixCell(idx)}
                    className={cn(
                      'h-4 w-4 rounded-none border transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                      cell
                        ? 'border-[#bef264] bg-[#a3e635]'
                        : 'border-[#2b303a] bg-[#1e242b] hover:border-[#495365]',
                    )}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Edge Highlight Brush */}
      {cap.hasEdgeHighlight && (
        <div className="space-y-2.5">
          <div className="space-y-1.5">
            <span className="block text-[11px] text-[#8f98a6]">Highlight Mode</span>
            <div className="grid grid-cols-2 gap-1" role="group" aria-label="Edge highlight mode">
              {EDGE_MODES.map((m) => (
                <PillButton
                  key={m.id}
                  active={settings.edgeHighlightMode === m.id}
                  onClick={() => setEdgeHighlightMode(m.id)}
                >
                  {m.label}
                </PillButton>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-[11px] text-[#8f98a6]">Edge Direction</span>
            <div className="flex flex-wrap gap-1" role="group" aria-label="Edge highlight direction">
              {EDGE_DIRS.map((d) => (
                <PillButton
                  key={d.id}
                  active={settings.edgeHighlightDirection === d.id}
                  onClick={() => setEdgeHighlightDirection(d.id)}
                >
                  {d.label}
                </PillButton>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#8f98a6]">Highlight Intensity</span>
              <span className="font-[var(--font-mono)] tabular-nums text-[#e8ecf2]">
                {Math.round(settings.edgeHighlightIntensity * 100)}%
              </span>
            </div>
            <Slider
              value={[Math.round(settings.edgeHighlightIntensity * 100)]}
              min={5}
              max={100}
              step={5}
              aria-label="Edge highlight intensity"
              onValueChange={([v]) => setEdgeHighlightIntensity(v / 100)}
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#8f98a6]">Edge Sensitivity</span>
              <span className="font-[var(--font-mono)] tabular-nums text-[#e8ecf2]">
                {settings.edgeHighlightThreshold}
              </span>
            </div>
            <Slider
              value={[settings.edgeHighlightThreshold]}
              min={10}
              max={200}
              step={5}
              aria-label="Edge sensitivity threshold"
              onValueChange={([v]) => setEdgeHighlightThreshold(v)}
            />
          </div>
        </div>
      )}

      {/* Pixel Scatter Brush */}
      {cap.hasScatter && (
        <div className="space-y-2.5">
          <div className="space-y-1.5">
            <span className="block text-[11px] text-[#8f98a6]">Fragment Size</span>
            <div className="grid grid-cols-3 gap-1" role="group" aria-label="Scatter fragment size">
              {([1, 2, 3] as const).map((fs) => (
                <PillButton
                  key={fs}
                  active={settings.scatterFragmentSize === fs}
                  onClick={() => setScatterFragmentSize(fs)}
                >
                  {fs}px
                </PillButton>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#8f98a6]">Density</span>
              <span className="font-[var(--font-mono)] tabular-nums text-[#e8ecf2]">
                {Math.round(settings.scatterDensity * 100)}%
              </span>
            </div>
            <Slider
              value={[Math.round(settings.scatterDensity * 100)]}
              min={10}
              max={100}
              step={5}
              aria-label="Scatter density"
              onValueChange={([v]) => setScatterDensity(v / 100)}
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#8f98a6]">Scatter Spacing</span>
              <span className="font-[var(--font-mono)] tabular-nums text-[#e8ecf2]">
                {settings.scatterSpacing}px
              </span>
            </div>
            <Slider
              value={[settings.scatterSpacing]}
              min={1}
              max={6}
              step={1}
              aria-label="Scatter spacing"
              onValueChange={([v]) => setScatterSpacing(v)}
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#8f98a6]">Randomness</span>
              <span className="font-[var(--font-mono)] tabular-nums text-[#e8ecf2]">
                {Math.round(settings.scatterRandomness * 100)}%
              </span>
            </div>
            <Slider
              value={[Math.round(settings.scatterRandomness * 100)]}
              min={0}
              max={100}
              step={5}
              aria-label="Scatter randomness"
              onValueChange={([v]) => setScatterRandomness(v / 100)}
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#8f98a6]">Color Variation</span>
              <span className="font-[var(--font-mono)] tabular-nums text-[#e8ecf2]">
                {Math.round(settings.scatterColorVariation * 100)}%
              </span>
            </div>
            <Slider
              value={[Math.round(settings.scatterColorVariation * 100)]}
              min={0}
              max={100}
              step={5}
              aria-label="Scatter color variation"
              onValueChange={([v]) => setScatterColorVariation(v / 100)}
            />
          </div>

          <Button
            type="button"
            variant="secondary"
            size="xs"
            onClick={randomizeScatterSeed}
            aria-label="Randomize scatter seed"
            className="w-full text-[10px]"
          >
            <Shuffle className="h-3 w-3 text-[#a3e635]" />
            <span>New Seed ({settings.scatterSeed % 10000})</span>
          </Button>
        </div>
      )}

      {/* Palette Remap Brush */}
      {cap.hasPaletteRemap && (
        <div className="space-y-2.5">
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#8f98a6]">Color Tolerance</span>
              <span className="font-[var(--font-mono)] tabular-nums text-[#e8ecf2]">
                {settings.paletteRemapTolerance}%
              </span>
            </div>
            <Slider
              value={[settings.paletteRemapTolerance]}
              min={0}
              max={100}
              step={1}
              aria-label="Palette remap tolerance"
              onValueChange={([v]) => setPaletteRemapTolerance(v)}
            />
          </div>

          <div className="flex items-center justify-between text-[11px]">
            <span className="text-[#8f98a6]">Preserve Shading</span>
            <Switch
              checked={settings.paletteRemapPreserveLuminance}
              onCheckedChange={setPaletteRemapPreserveLuminance}
              aria-label="Preserve underlying shading luminance during palette remap"
            />
          </div>

          <div className="space-y-1.5 rounded-none border border-[#2b303a] bg-[#121417] p-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-medium text-[#8f98a6]">
                Source → Target Pairs
              </span>
              <button
                type="button"
                onClick={() =>
                  addPaletteRemapRule(useToolStore.getState().primaryColor, '#a3e635')
                }
                disabled={settings.paletteRemapRules.length >= 8}
                aria-label="Add palette remap pair"
                className="flex items-center gap-0.5 text-[10px] text-[#a3e635] hover:underline disabled:opacity-40"
              >
                <Plus className="h-3 w-3" /> Add Pair
              </button>
            </div>
            <div className="space-y-1">
              {settings.paletteRemapRules.map((rule, idx) => (
                <div
                  key={rule.id}
                  data-remap-rule-idx={idx}
                  className="flex items-center gap-1.5"
                >
                  <button
                    type="button"
                    onClick={() =>
                      updatePaletteRemapRule(rule.id, { enabled: !rule.enabled })
                    }
                    aria-pressed={rule.enabled}
                    aria-label={`Toggle remap rule ${idx + 1}`}
                    className={cn(
                      'flex h-5 w-5 shrink-0 items-center justify-center rounded-none border text-[10px]',
                      rule.enabled
                        ? 'border-[#84cc16] bg-[#1c2418] text-[#bef264]'
                        : 'border-[#2b303a] bg-[#181c22] text-[#646e7d]',
                    )}
                  >
                    {rule.enabled ? <Check className="h-3 w-3" /> : null}
                  </button>
                  <input
                    type="color"
                    aria-label={`Remap rule ${idx + 1} source color`}
                    value={rule.source}
                    onChange={(e) =>
                      updatePaletteRemapRule(rule.id, { source: e.target.value })
                    }
                    className="h-5 w-6 shrink-0 cursor-pointer rounded-none border border-[#2b303a] bg-transparent p-0"
                  />
                  <span className="text-[10px] text-[#7b8594]">→</span>
                  <input
                    type="color"
                    aria-label={`Remap rule ${idx + 1} target color`}
                    value={rule.target}
                    onChange={(e) =>
                      updatePaletteRemapRule(rule.id, { target: e.target.value })
                    }
                    className="h-5 w-6 shrink-0 cursor-pointer rounded-none border border-[#2b303a] bg-transparent p-0"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      updatePaletteRemapRule(rule.id, {
                        target: useToolStore.getState().primaryColor,
                      })
                    }
                    aria-label={`Set rule ${idx + 1} target to foreground color`}
                    className="rounded-none border border-[#2b303a] bg-[#16191e] px-1 py-0.5 text-[9px] text-[#c5ccd7] hover:border-[#3e4654] hover:text-[#e8ecf2]"
                  >
                    FG
                  </button>
                  {settings.paletteRemapRules.length > 1 && (
                    <button
                      type="button"
                      aria-label={`Remove remap rule ${idx + 1}`}
                      onClick={() => removePaletteRemapRule(rule.id)}
                      className="ml-auto text-[#7b8594] hover:text-[#fca5a5]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Shared Spacing & Rotation for Stamp / Cluster brushes (exclude scatter which has scatterSpacing) */}
      {cap.hasSpacing && !cap.hasScatter && (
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
            <span className="text-[#8f98a6]">Rotation</span>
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
              <PillButton
                active={settings.selectionShape === 'ellipse'}
                onClick={() => setSelectionShape('ellipse')}
              >
                Ellipse
              </PillButton>
              <PillButton
                active={settings.selectionShape === 'wand'}
                onClick={() => setSelectionShape('wand')}
              >
                Magic Wand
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

          {settings.selectionShape === 'wand' && (
            <div className="space-y-2.5">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#8f98a6]">Color Tolerance</span>
                  <span className="font-[var(--font-mono)] tabular-nums text-[#e8ecf2]">
                    {settings.wandTolerance}%
                  </span>
                </div>
                <Slider
                  value={[settings.wandTolerance]}
                  min={0}
                  max={100}
                  step={1}
                  aria-label="Magic wand color tolerance"
                  onValueChange={([v]) => setWandTolerance(v)}
                />
              </div>
              <div className="space-y-1">
                <span className="block text-[11px] text-[#8f98a6]">Region</span>
                <div className="grid grid-cols-2 gap-1" role="group" aria-label="Magic wand region">
                  <PillButton
                    active={settings.wandContiguous}
                    onClick={() => setWandContiguous(true)}
                  >
                    Contiguous
                  </PillButton>
                  <PillButton
                    active={!settings.wandContiguous}
                    onClick={() => setWandContiguous(false)}
                  >
                    All matching
                  </PillButton>
                </div>
              </div>
            </div>
          )}

          {selection && (
            <div className="space-y-1.5 rounded-none border border-[#2b303a] bg-[#121417] px-2 py-1.5">
              <div className="flex items-center justify-between">
                <span className="font-[var(--font-mono)] text-[10px] tabular-nums text-[#c5ccd7]">
                  {selection.x},{selection.y} · {selection.w}×{selection.h}
                </span>
                <button
                  type="button"
                  onClick={() => setSelection(null)}
                  className="text-[10px] font-medium text-[#a3e635] hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]"
                >
                  Clear
                </button>
              </div>
              <Button
                type="button"
                variant="chipActive"
                size="xs"
                onClick={() => enterSelectionTransform()}
                className="w-full text-[10px]"
              >
                Transform Pixels (Ctrl+T)
              </Button>
            </div>
          )}
        </div>
      )}

      {tool === 'selectFill' && (
        <div className="rounded-none border border-[#2b303a] bg-[#121417] px-2 py-1.5 text-[10px] text-[#98a2b1]">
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
            <div className="space-y-1.5 rounded-none border border-[#2b303a] bg-[#121417] p-2">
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
                  className="flex items-center gap-0.5 text-[10px] text-[#a3e635] hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]"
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
                    className="h-5 w-6 shrink-0 cursor-pointer rounded-none border border-[#2b303a] bg-transparent p-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]"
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
          <Button
            type="button"
            variant={mirror.enabled ? 'chipActive' : 'chip'}
            size="xs"
            onClick={toggleMirror}
            aria-pressed={mirror.enabled}
            aria-label="Toggle mirror painting (S)"
          >
            <FlipHorizontal2 className="h-3 w-3" />
            <span>Mirror: {mirror.enabled ? 'On' : 'Off'}</span>
          </Button>

          {mirror.enabled && (
            <div className="flex items-center gap-1">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant={mirror.horizontal ? 'chipActive' : 'chip'}
                    size="iconXs"
                    onClick={() => setMirrorHorizontal(!mirror.horizontal)}
                    aria-pressed={mirror.horizontal}
                    aria-label="Horizontal symmetry (left to right)"
                    className="text-[10px] font-semibold"
                  >
                    H
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top">
                  <TooltipLabel label="Horizontal Symmetry" description="Mirror left ↔ right" />
                </TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant={mirror.vertical ? 'chipActive' : 'chip'}
                    size="iconXs"
                    onClick={() => setMirrorVertical(!mirror.vertical)}
                    aria-pressed={mirror.vertical}
                    aria-label="Vertical symmetry (top to bottom)"
                    className="text-[10px] font-semibold"
                  >
                    V
                  </Button>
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
      <div
        className="space-y-1.5 border-t border-[#2b303a] pt-2.5"
        data-brush-presets={pane}
        onContextMenu={(e) => {
          if (shouldAllowNativeContextMenu(e.target)) return;
          openContextMenuFromEvent(e, 'brush-presets', () =>
            buildBrushPresetContextMenu({
              toolLabel: cap.label,
              activePreset,
              onSavePreset: () => {
                setPresetNameInput(`${cap.label} Preset`);
                setPresetMode('save');
              },
              onRenamePreset: activePreset
                ? () => {
                    setPresetNameInput(activePreset.name);
                    setPresetMode('rename');
                  }
                : undefined,
              onDuplicatePreset: activePreset
                ? () => duplicateBrushPreset(activePreset.id, pane)
                : undefined,
              onDeletePreset: activePreset
                ? () => deleteBrushPreset(activePreset.id)
                : undefined,
              onResetToolSettings: () => restoreDefaultToolSettings(tool, pane),
            }),
          );
        }}
      >
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#7b8594]">
            Brush Presets
          </span>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => restoreDefaultToolSettings(tool, pane)}
                aria-label={`Restore default ${cap.label} settings`}
                className="h-5 gap-1 px-1.5 text-[10px]"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top">
              <TooltipLabel label="Restore default settings for this tool" />
            </TooltipContent>
          </Tooltip>
        </div>

        {panePresets.length > 0 && (
          <CustomSelect
            ariaLabel={`Select ${pane.toUpperCase()} custom brush preset`}
            triggerTestId={`brush-preset-select-${pane}`}
            size="sm"
            value={activePresetId ?? ''}
            placeholder="Custom settings…"
            onValueChange={(val) => {
              if (val) applyBrushPreset(val, pane);
            }}
            options={panePresets.map((p) => ({
              value: p.id,
              label: `${p.name} (${TOOL_CAPABILITIES[p.tool]?.label ?? p.tool})`,
            }))}
          />
        )}

        {presetMode !== 'idle' ? (
          <div className="flex items-center gap-1">
            <Input
              type="text"
              size="sm"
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
              className="min-w-0 flex-1 border-[#3a414e]"
            />
            <Button
              type="button"
              variant="default"
              size="iconSm"
              onClick={commitPresetForm}
              aria-label="Confirm preset name"
            >
              <Check className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="iconSm"
              onClick={() => {
                setPresetMode('idle');
                setPresetNameInput('');
              }}
              aria-label="Cancel preset edit"
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          </div>
        ) : (
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="secondary"
              size="xs"
              onClick={() => {
                setPresetNameInput(`${cap.label} Preset`);
                setPresetMode('save');
              }}
              aria-label={`Save ${pane.toUpperCase()} brush preset`}
              className="flex-1 text-[10px]"
            >
              <FolderPlus className="h-3 w-3 text-[#a3e635]" />
              <span>Save Preset</span>
            </Button>

            {activePreset && (
              <>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="secondary"
                      size="iconXs"
                      onClick={() => {
                        setPresetNameInput(activePreset.name);
                        setPresetMode('rename');
                      }}
                      aria-label="Rename brush preset"
                    >
                      <PencilLine className="h-3 w-3" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="top">
                    <TooltipLabel label="Rename Preset" />
                  </TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="secondary"
                      size="iconXs"
                      onClick={() => duplicateBrushPreset(activePreset.id, pane)}
                      aria-label="Duplicate brush preset"
                    >
                      <Copy className="h-3 w-3" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="top">
                    <TooltipLabel label="Duplicate Preset" />
                  </TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="secondary"
                      size="iconXs"
                      onClick={() => deleteBrushPreset(activePreset.id)}
                      aria-label="Delete brush preset"
                      className="hover:border-[#7f1d1d] hover:bg-[#3b1c1c] hover:text-[#fca5a5]"
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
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
