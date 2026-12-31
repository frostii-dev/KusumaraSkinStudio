import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, PersonStanding, RotateCcw } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { Tooltip, TooltipContent, TooltipLabel, TooltipTrigger } from './ui/tooltip';
import {
  DEFAULT_POSE_ID,
  getPosePreset,
  getPosesByCategory,
  POSE_CATEGORIES,
  projectPosePreviewQuads,
} from '../engine/poses';
import { useEditorStore } from '../stores/editorStore';
import { useSkinStore } from '../stores/skinStore';
import type { CharacterPose, SkinModelType } from '../types/skin';
import { cn } from '../lib/utils';

const PART_COLORS: Record<
  'head' | 'body' | 'rightArm' | 'leftArm' | 'rightLeg' | 'leftLeg',
  { front: string; side: string; top: string }
> = {
  head: { front: '#d7dce4', side: '#a6b0bf', top: '#edf0f5' },
  body: { front: '#7c8aa0', side: '#5b6678', top: '#9aa7ba' },
  rightArm: { front: '#9aa6b8', side: '#717d8f', top: '#bcc6d4' },
  leftArm: { front: '#9aa6b8', side: '#717d8f', top: '#bcc6d4' },
  rightLeg: { front: '#647084', side: '#4b5566', top: '#7f8b9f' },
  leftLeg: { front: '#647084', side: '#4b5566', top: '#7f8b9f' },
};

const ACTIVE_PART_COLORS: Record<
  'head' | 'body' | 'rightArm' | 'leftArm' | 'rightLeg' | 'leftLeg',
  { front: string; side: string; top: string }
> = {
  head: { front: '#bef264', side: '#84cc16', top: '#ecfccb' },
  body: { front: '#84cc16', side: '#4d7c0f', top: '#a3e635' },
  rightArm: { front: '#a3e635', side: '#65a30d', top: '#d9f99d' },
  leftArm: { front: '#a3e635', side: '#65a30d', top: '#d9f99d' },
  rightLeg: { front: '#65a30d', side: '#3f6212', top: '#84cc16' },
  leftLeg: { front: '#65a30d', side: '#3f6212', top: '#84cc16' },
};

interface PoseThumbnailProps {
  poseId: CharacterPose;
  model: SkinModelType;
  active: boolean;
}

const PoseThumbnail: React.FC<PoseThumbnailProps> = React.memo(
  ({ poseId, model, active }) => {
    const quads = useMemo(() => projectPosePreviewQuads(poseId, model), [poseId, model]);
    const palette = active ? ACTIVE_PART_COLORS : PART_COLORS;

    return (
      <svg
        viewBox="0 0 48 48"
        className="h-9 w-9 shrink-0"
        aria-hidden="true"
      >
        <ellipse
          cx="24"
          cy="44"
          rx="11"
          ry="1.8"
          fill={active ? 'rgba(163, 230, 53, 0.22)' : 'rgba(15, 18, 22, 0.55)'}
        />
        {quads.map((q, idx) => (
          <polygon
            key={`${q.part}-${idx}`}
            points={q.points}
            fill={palette[q.part][q.tone]}
            stroke={active ? '#1a2214' : '#12151a'}
            strokeWidth="0.6"
            strokeLinejoin="round"
          />
        ))}
      </svg>
    );
  },
);
PoseThumbnail.displayName = 'PoseThumbnail';

export const PoseSelector: React.FC<{ side?: 'top' | 'bottom' }> = ({ side = 'bottom' }) => {
  const [open, setOpen] = useState(false);
  const currentPoseId = useEditorStore((s) => s.viewport.pose);
  const setPose = useEditorStore((s) => s.setPose);
  const model = useSkinStore((s) => s.model);

  const activePreset = getPosePreset(currentPoseId);
  const isDefault = currentPoseId === DEFAULT_POSE_ID;

  const grouped = useMemo(
    () =>
      POSE_CATEGORIES.map((cat) => ({
        ...cat,
        poses: getPosesByCategory(cat.id),
      })),
    [],
  );

  const handleSelect = (poseId: CharacterPose) => {
    setPose(poseId);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip open={open ? false : undefined}>
        <PopoverTrigger asChild>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label={`Pose selector: ${activePreset.label}`}
              className={cn(
                'flex h-6 items-center gap-1 rounded-[4px] px-2 text-[10px] font-medium transition-colors whitespace-nowrap shrink-0',
                open || !isDefault
                  ? 'bg-[#262c36] text-[#a3e635]'
                  : 'text-[#c5ccd7] hover:bg-[#242931] hover:text-[#e8ecf2]',
              )}
            >
              <PersonStanding className="h-3 w-3 shrink-0" />
              <span>{activePreset.label}</span>
              {side === 'top' ? (
                <ChevronUp
                  className={cn(
                    'h-2.5 w-2.5 opacity-70 transition-transform',
                    open && 'rotate-180',
                  )}
                />
              ) : (
                <ChevronDown
                  className={cn(
                    'h-2.5 w-2.5 opacity-70 transition-transform',
                    open && 'rotate-180',
                  )}
                />
              )}
            </button>
          </TooltipTrigger>
        </PopoverTrigger>
        <TooltipContent side={side}>
          <TooltipLabel label="Change Character Pose" description={`Current: ${activePreset.label}`} />
        </TooltipContent>
      </Tooltip>

      <PopoverContent
        side={side}
        align="center"
        sideOffset={8}
        className="w-[336px] max-w-[calc(100vw-24px)] p-2.5"
      >
        {/* Header */}
        <div className="mb-2 flex items-center justify-between border-b border-[#262b34] pb-2">
          <div className="flex items-center gap-1.5">
            <PersonStanding className="h-3.5 w-3.5 text-[#a3e635]" />
            <span className="text-[11px] font-semibold text-[#e8ecf2]">Pose Presets</span>
            <span className="rounded bg-[#222730] px-1.5 py-0.5 text-[9px] font-medium text-[#98a2b1]">
              {activePreset.label}
            </span>
          </div>
          <button
            type="button"
            disabled={isDefault}
            onClick={() => setPose(DEFAULT_POSE_ID)}
            aria-label="Reset Pose"
            className={cn(
              'flex h-6 items-center gap-1 rounded-[4px] border border-[#2b303a] px-2 text-[10px] font-medium transition-colors',
              isDefault
                ? 'cursor-not-allowed text-[#5a6370]'
                : 'text-[#c5ccd7] hover:border-[#3c4553] hover:bg-[#242931] hover:text-[#e8ecf2]',
            )}
          >
            <RotateCcw className="h-2.5 w-2.5" />
            <span>Reset Pose</span>
          </button>
        </div>

        {/* Grouped Pose Grids */}
        <div className="max-h-[420px] space-y-2.5 overflow-y-auto pr-0.5">
          {grouped.map((group) => (
            <section key={group.id} aria-label={`${group.label} poses`} className="space-y-1">
              <h3 className="px-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#7e8897]">
                {group.label}
              </h3>
              <div
                className={cn(
                  'grid gap-1',
                  group.poses.length === 4 ? 'grid-cols-4' : 'grid-cols-5',
                )}
              >
                {group.poses.map((preset) => {
                  const selected = preset.id === currentPoseId;
                  return (
                    <Tooltip key={preset.id}>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          onClick={() => handleSelect(preset.id)}
                          aria-pressed={selected}
                          aria-label={`${group.label} ${preset.label} pose`}
                          className={cn(
                            'flex flex-col items-center gap-0.5 rounded-[5px] border px-0.5 py-1 transition-colors',
                            selected
                              ? 'border-[#84cc16]/75 bg-[#84cc16]/14 text-[#a3e635]'
                              : 'border-[#252a33] bg-[#12151a] text-[#98a2b1] hover:border-[#3a4250] hover:bg-[#1c2128] hover:text-[#e8ecf2]',
                          )}
                        >
                          <PoseThumbnail poseId={preset.id} model={model} active={selected} />
                          <span className="w-full truncate text-center text-[9px] font-medium leading-tight">
                            {preset.label}
                          </span>
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="top">
                        <TooltipLabel label={preset.label} description={preset.description} />
                      </TooltipContent>
                    </Tooltip>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
};
