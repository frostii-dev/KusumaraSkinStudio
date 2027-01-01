import React from 'react';
import {
  Eye,
  EyeOff,
  Footprints,
  Hand,
  Shirt,
  UserRound,
} from 'lucide-react';
import { Tooltip, TooltipContent, TooltipLabel, TooltipTrigger } from './ui/tooltip';
import { useEditorStore } from '../stores/editorStore';
import { countVisibleParts } from '../engine/partVisibility';
import type { BodyPartId } from '../types/skin';
import { cn } from '../lib/utils';

interface PartRowConfig {
  id: BodyPartId;
  label: string;
  ariaName: string;
  icon: React.ReactNode;
}

const PART_ROWS: PartRowConfig[] = [
  {
    id: 'head',
    label: 'Head',
    ariaName: 'Head',
    icon: <UserRound className="h-3.5 w-3.5 shrink-0" />,
  },
  {
    id: 'body',
    label: 'Body',
    ariaName: 'Body / Torso',
    icon: <Shirt className="h-3.5 w-3.5 shrink-0" />,
  },
  {
    id: 'leftArm',
    label: 'Left Arm',
    ariaName: 'Left Arm',
    icon: <Hand className="h-3.5 w-3.5 shrink-0" />,
  },
  {
    id: 'rightArm',
    label: 'Right Arm',
    ariaName: 'Right Arm',
    icon: <Hand className="h-3.5 w-3.5 shrink-0 -scale-x-100" />,
  },
  {
    id: 'leftLeg',
    label: 'Left Leg',
    ariaName: 'Left Leg',
    icon: <Footprints className="h-3.5 w-3.5 shrink-0" />,
  },
  {
    id: 'rightLeg',
    label: 'Right Leg',
    ariaName: 'Right Leg',
    icon: <Footprints className="h-3.5 w-3.5 shrink-0 -scale-x-100" />,
  },
];

export const PartsVisibilityPanel: React.FC = () => {
  const partVisibility = useEditorStore((s) => s.partVisibility);
  const togglePartVisibility = useEditorStore((s) => s.togglePartVisibility);
  const showAllParts = useEditorStore((s) => s.showAllParts);
  const hideAllParts = useEditorStore((s) => s.hideAllParts);

  const visibleCount = countVisibleParts(partVisibility);
  const allShown = visibleCount === 6;
  const allHidden = visibleCount === 0;

  return (
    <div className="space-y-2" aria-label="Parts Visibility">
      {/* 2-column compact toggle grid for all 6 Minecraft body parts */}
      <div className="grid grid-cols-2 gap-1.5">
        {PART_ROWS.map((part) => {
          const isVisible = partVisibility[part.id];
          return (
            <Tooltip key={part.id}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => togglePartVisibility(part.id)}
                  aria-label={`${isVisible ? 'Hide' : 'Show'} ${part.ariaName}`}
                  aria-pressed={isVisible}
                  className={cn(
                    'flex h-8 items-center justify-between gap-1 rounded-none border px-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                    isVisible
                      ? 'border-[#84cc16]/65 bg-[#1c2418] text-[#e8ecf2] shadow-[inset_2px_0_0_0_#84cc16] hover:border-[#84cc16]'
                      : 'border-[#2b303a] bg-[#14171c] text-[#687382] hover:border-[#3e4654] hover:text-[#98a2b1]',
                  )}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className={cn(isVisible ? 'text-[#98a2b1]' : 'text-[#4e5664]')}>
                      {part.icon}
                    </span>
                    <span className="truncate text-[11px] font-medium">{part.label}</span>
                  </span>
                  {isVisible ? (
                    <Eye className="h-3.5 w-3.5 shrink-0 text-[#a3e635]" />
                  ) : (
                    <EyeOff className="h-3.5 w-3.5 shrink-0 text-[#5b6370]" />
                  )}
                </button>
              </TooltipTrigger>
              <TooltipContent side="top">
                <TooltipLabel
                  label={`${isVisible ? 'Hide' : 'Show'} ${part.ariaName}`}
                  description="Toggles both inner & outer layers"
                />
              </TooltipContent>
            </Tooltip>
          );
        })}
      </div>

      {/* Convenience Controls */}
      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={showAllParts}
          disabled={allShown}
          className="h-6 rounded-none border border-[#2b303a] bg-[#16191e] text-[10px] font-medium text-[#c5ccd7] transition-colors hover:border-[#3e4654] hover:bg-[#1e232b] hover:text-[#e8ecf2] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16] disabled:cursor-not-allowed disabled:opacity-40"
        >
          Show All
        </button>
        <button
          type="button"
          onClick={hideAllParts}
          disabled={allHidden}
          className="h-6 rounded-none border border-[#2b303a] bg-[#16191e] text-[10px] font-medium text-[#c5ccd7] transition-colors hover:border-[#3e4654] hover:bg-[#1e232b] hover:text-[#e8ecf2] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16] disabled:cursor-not-allowed disabled:opacity-40"
        >
          Hide All
        </button>
      </div>
    </div>
  );
};
