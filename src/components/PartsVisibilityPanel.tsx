import React from 'react';
import { Eye, EyeOff, Footprints, Hand, RotateCcw, Shirt, UserRound } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipLabel, TooltipTrigger } from './ui/tooltip';
import { useEditorStore } from '../stores/editorStore';
import { countVisibleLayerKind, type BodyPartLayerKind } from '../engine/partVisibility';
import type { BodyPartId } from '../types/skin';
import { cn } from '../lib/utils';

interface PartRowConfig {
  id: BodyPartId;
  label: string;
  ariaName: string;
  icon: React.ReactNode;
}

const PART_ROWS: PartRowConfig[] = [
  { id: 'head', label: 'Head', ariaName: 'Head', icon: <UserRound className="h-3.5 w-3.5 shrink-0" /> },
  { id: 'body', label: 'Body', ariaName: 'Body / Torso', icon: <Shirt className="h-3.5 w-3.5 shrink-0" /> },
  { id: 'leftArm', label: 'Left Arm', ariaName: 'Left Arm', icon: <Hand className="h-3.5 w-3.5 shrink-0" /> },
  {
    id: 'rightArm',
    label: 'Right Arm',
    ariaName: 'Right Arm',
    icon: <Hand className="h-3.5 w-3.5 shrink-0 -scale-x-100" />,
  },
  { id: 'leftLeg', label: 'Left Leg', ariaName: 'Left Leg', icon: <Footprints className="h-3.5 w-3.5 shrink-0" /> },
  {
    id: 'rightLeg',
    label: 'Right Leg',
    ariaName: 'Right Leg',
    icon: <Footprints className="h-3.5 w-3.5 shrink-0 -scale-x-100" />,
  },
];

const LAYER_LABEL: Record<BodyPartLayerKind, { name: string; description: string }> = {
  inner: {
    name: 'Inner',
    description: 'Base skin texture (inner layer). Hiding it leaves the outer layer visible.',
  },
  outer: {
    name: 'Outer',
    description: 'Second skin layer (overlay). Hiding it leaves the inner layer visible.',
  },
};

const BTN_BASE =
  'h-7 rounded-none border text-[10px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16] disabled:cursor-not-allowed disabled:opacity-40';
const BTN_NEUTRAL =
  'border-[#2b303a] bg-[#16191e] text-[#c5ccd7] hover:border-[#3e4654] hover:bg-[#1e232b] hover:text-[#e8ecf2]';

const LayerToggle: React.FC<{
  kind: BodyPartLayerKind;
  part: PartRowConfig;
  visible: boolean;
  onToggle: () => void;
}> = ({ kind, part, visible, onToggle }) => {
  const layer = LAYER_LABEL[kind];
  const action = visible ? 'Hide' : 'Show';
  const aria = `${action} ${part.ariaName} ${layer.name.toLowerCase()} layer`;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          data-testid={`part-${kind}-${part.id}`}
          onClick={onToggle}
          aria-label={aria}
          aria-pressed={visible}
          className={cn(
            'flex h-8 w-full items-center justify-center gap-1 rounded-none border px-1 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
            visible
              ? 'border-[#84cc16]/65 bg-[#1c2418] text-[#e8ecf2] shadow-[inset_0_-2px_0_0_#84cc16] hover:border-[#84cc16]'
              : 'border-[#2b303a] bg-[#14171c] text-[#687382] hover:border-[#3e4654] hover:text-[#98a2b1]',
          )}
        >
          {visible ? (
            <Eye className="h-3.5 w-3.5 shrink-0 text-[#a3e635]" aria-hidden="true" />
          ) : (
            <EyeOff className="h-3.5 w-3.5 shrink-0 text-[#5b6370]" aria-hidden="true" />
          )}
          <span className="text-[10px] font-medium">{visible ? 'On' : 'Off'}</span>
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">
        <TooltipLabel label={`${action} ${layer.name} layer`} description={`${part.label}: ${layer.description}`} />
      </TooltipContent>
    </Tooltip>
  );
};

export const PartsVisibilityPanel: React.FC = () => {
  const partLayerVisibility = useEditorStore((s) => s.partLayerVisibility);
  const togglePartLayerVisibility = useEditorStore((s) => s.togglePartLayerVisibility);
  const setLayerKindVisibility = useEditorStore((s) => s.setLayerKindVisibility);
  const resetPartLayerVisibility = useEditorStore((s) => s.resetPartLayerVisibility);

  const innerCount = countVisibleLayerKind(partLayerVisibility, 'inner');
  const outerCount = countVisibleLayerKind(partLayerVisibility, 'outer');
  const isDefault = innerCount === 6 && outerCount === 6;

  const columns: BodyPartLayerKind[] = ['inner', 'outer'];

  return (
    <div className="space-y-2" aria-label="Body Part Visibility" data-testid="body-part-visibility">
      {/* Column headers: Part | Inner | Outer */}
      <div className="grid grid-cols-[minmax(0,1fr)_64px_64px] items-center gap-1.5 px-0.5">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-[#7b8594]">Part</span>
        {columns.map((kind) => (
          <span
            key={kind}
            className="text-center text-[10px] font-semibold uppercase tracking-wide text-[#7b8594]"
            title={LAYER_LABEL[kind].description}
          >
            {LAYER_LABEL[kind].name} {kind === 'inner' ? `${innerCount}/6` : `${outerCount}/6`}
          </span>
        ))}
      </div>

      {/* One row per body part with independent inner and outer toggles */}
      <div className="space-y-1">
        {PART_ROWS.map((part) => (
          <div
            key={part.id}
            className="grid grid-cols-[minmax(0,1fr)_64px_64px] items-center gap-1.5"
            data-part-row={part.id}
          >
            <span className="flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-[#c5ccd7]">
              <span className="text-[#98a2b1]">{part.icon}</span>
              <span className="truncate">{part.label}</span>
            </span>
            {columns.map((kind) => (
              <LayerToggle
                key={kind}
                kind={kind}
                part={part}
                visible={partLayerVisibility[kind][part.id]}
                onToggle={() => togglePartLayerVisibility(kind, part.id)}
              />
            ))}
          </div>
        ))}
      </div>

      {/* Global actions per layer type; each affects only its own column */}
      <div className="grid grid-cols-[minmax(0,1fr)_64px_64px] items-center gap-1.5 border-t border-[#262b34] pt-2">
        <span className="text-[10px] text-[#7b8594]">All parts</span>
        {columns.map((kind) => {
          const count = kind === 'inner' ? innerCount : outerCount;
          return (
            <div key={kind} className="flex flex-col gap-1">
              <button
                type="button"
                data-testid={`show-all-${kind}`}
                onClick={() => setLayerKindVisibility(kind, true)}
                disabled={count === 6}
                aria-label={`Show all ${LAYER_LABEL[kind].name.toLowerCase()} layers`}
                title={`Show all ${LAYER_LABEL[kind].name.toLowerCase()} layers`}
                className={cn(BTN_BASE, BTN_NEUTRAL)}
              >
                Show
              </button>
              <button
                type="button"
                data-testid={`hide-all-${kind}`}
                onClick={() => setLayerKindVisibility(kind, false)}
                disabled={count === 0}
                aria-label={`Hide all ${LAYER_LABEL[kind].name.toLowerCase()} layers`}
                title={`Hide all ${LAYER_LABEL[kind].name.toLowerCase()} layers`}
                className={cn(BTN_BASE, BTN_NEUTRAL)}
              >
                Hide
              </button>
            </div>
          );
        })}
      </div>

      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            data-testid="reset-part-visibility"
            onClick={resetPartLayerVisibility}
            disabled={isDefault}
            aria-label="Reset all body part visibility"
            className={cn(BTN_BASE, BTN_NEUTRAL, 'flex w-full items-center justify-center gap-1.5')}
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            Reset all visibility
          </button>
        </TooltipTrigger>
        <TooltipContent side="top">
          <TooltipLabel
            label="Reset all visibility"
            description="Shows every inner and outer body part again. Does not change the skin texture."
          />
        </TooltipContent>
      </Tooltip>
    </div>
  );
};
