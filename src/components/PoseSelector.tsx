import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, PersonStanding, RotateCcw } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { Tooltip, TooltipContent, TooltipLabel, TooltipTrigger } from './ui/tooltip';
import { ANIMATION_PRESETS } from '../engine/animations';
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
  const animationMode = useEditorStore((s) => s.animationMode);
  const setAnimationMode = useEditorStore((s) => s.setAnimationMode);
  const model = useSkinStore((s) => s.model);

  const isAnimated = animationMode !== 'none';
  const effectivePoseId = isAnimated ? DEFAULT_POSE_ID : currentPoseId;
  const activePreset = getPosePreset(effectivePoseId);
  const isDefault = effectivePoseId === DEFAULT_POSE_ID;
  const activeAnimLabel =
    ANIMATION_PRESETS.find((p) => p.id === animationMode)?.label ?? 'Active';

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
              data-testid="pose-selector-btn"
              aria-label={`Pose selector: ${activePreset.label}`}
              className={cn(
                'flex h-5 items-center gap-1 rounded-none border px-2 text-[10px] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                open || (!isDefault && !isAnimated)
                  ? 'border-[#84cc16]/75 bg-[#1c2418] text-[#bef264] font-semibold shadow-[inset_0_-2px_0_0_#84cc16]'
                  : 'border-transparent text-[#c5ccd7] font-medium hover:border-[#2f3642] hover:bg-[#1e232b] hover:text-[#e8ecf2]',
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
          <TooltipLabel
            label="Change Character Pose"
            description={
              isAnimated
                ? `${activeAnimLabel} animation active — select any pose to switch to Static`
                : `Current: ${activePreset.label}`
            }
          />
        </TooltipContent>
      </Tooltip>

      <PopoverContent
        side={side}
        align="center"
        sideOffset={8}
        data-testid="pose-popover"
        className="w-[336px] max-w-[calc(100vw-24px)] p-2.5"
      >
        {/* Header */}
        <div className="mb-2 flex items-center justify-between border-b border-[#262b34] pb-2">
          <div className="flex items-center gap-1.5">
            <PersonStanding className="h-3.5 w-3.5 text-[#a3e635]" />
            <span className="text-[11px] font-semibold text-[#e8ecf2]">Pose Presets</span>
            <span className="rounded-none border border-[#2f3642] bg-[#222730] px-1.5 py-0.5 text-[9px] font-medium text-[#98a2b1]">
              {activePreset.label}
            </span>
          </div>
          <button
            type="button"
            disabled={isDefault && !isAnimated}
            onClick={() => setPose(DEFAULT_POSE_ID)}
            aria-label="Reset Pose"
            className={cn(
              'flex h-6 items-center gap-1 rounded-none border border-[#2b303a] px-2 text-[10px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
              isDefault && !isAnimated
                ? 'cursor-not-allowed text-[#5a6370] opacity-50'
                : 'text-[#c5ccd7] hover:border-[#3e4654] hover:bg-[#242931] hover:text-[#e8ecf2]',
            )}
          >
            <RotateCcw className="h-2.5 w-2.5" />
            <span>Reset Pose</span>
          </button>
        </div>

        {isAnimated && (
          <div
            data-testid="pose-animation-lock-notice"
            className="mb-2 flex items-center justify-between gap-2 rounded-none border border-[#84cc16]/45 bg-[#1a2216] px-2 py-1.5 text-[10px] text-[#d9f99d]"
          >
            <span className="leading-snug">
              <strong className="font-semibold">{activeAnimLabel}</strong> animation active — picking a pose switches to Static.
            </span>
            <button
              type="button"
              data-testid="pose-stop-animation-btn"
              onClick={() => setAnimationMode('none')}
              className="shrink-0 rounded-none border border-[#84cc16]/70 bg-[#25331d] px-2 py-0.5 text-[10px] font-semibold text-[#bef264] transition-colors hover:bg-[#314526] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]"
            >
              Stop
            </button>
          </div>
        )}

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
                  const selected = preset.id === effectivePoseId && !isAnimated;
                  return (
                    <Tooltip key={preset.id}>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          data-testid={`pose-option-${preset.id}`}
                          onClick={() => handleSelect(preset.id)}
                          aria-pressed={selected}
                          aria-label={`${group.label} ${preset.label} pose`}
                          className={cn(
                            'flex flex-col items-center gap-0.5 rounded-none border px-0.5 py-1 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                            selected
                              ? 'border-[#84cc16]/80 bg-[#1c2418] text-[#bef264] font-semibold shadow-[inset_0_-2px_0_0_#84cc16]'
                              : isAnimated && preset.id === DEFAULT_POSE_ID
                                ? 'border-[#84cc16]/45 bg-[#192016] text-[#c5ccd7] hover:border-[#84cc16]/80 hover:bg-[#222d1c] hover:text-[#bef264]'
                                : 'border-[#252a33] bg-[#12151a] text-[#98a2b1] hover:border-[#3e4654] hover:bg-[#1c2128] hover:text-[#e8ecf2]',
                          )}
                        >
                          <PoseThumbnail poseId={preset.id} model={model} active={selected} />
                          <span className="w-full truncate text-center text-[9px] leading-tight">
                            {preset.label}
                          </span>
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="top">
                        <TooltipLabel
                          label={preset.label}
                          description={
                            isAnimated
                              ? `${preset.description} (stops ${activeAnimLabel} animation)`
                              : preset.description
                          }
                        />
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
