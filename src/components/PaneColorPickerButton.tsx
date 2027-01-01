import React from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { Tooltip, TooltipContent, TooltipLabel, TooltipTrigger } from './ui/tooltip';
import { ColorPicker } from './ColorPicker';
import { useToolStore } from '../stores/toolStore';
import type { WorkspacePaneId } from '../types/skin';
import { cn } from '../lib/utils';

interface PaneColorPickerButtonProps {
  pane: WorkspacePaneId;
  align?: 'start' | 'center' | 'end';
  side?: 'top' | 'bottom';
  compact?: boolean;
}

export const PaneColorPickerButton: React.FC<PaneColorPickerButtonProps> = ({
  pane,
  align = 'end',
  side = 'bottom',
  compact = false,
}) => {
  const [open, setOpen] = React.useState(false);
  const primaryColor = useToolStore((s) => s.primaryColor);
  const secondaryColor = useToolStore((s) => s.secondaryColor);
  const swapColors = useToolStore((s) => s.swapColors);

  return (
    <div
      className="flex items-center gap-1 shrink-0"
      data-pane-color-controls={pane}
    >
      <Popover open={open} onOpenChange={setOpen}>
        <Tooltip open={open ? false : undefined}>
          <PopoverTrigger asChild>
            <TooltipTrigger asChild>
              <button
                type="button"
                data-color-picker-trigger={pane}
                aria-label={`Open ${pane.toUpperCase()} color picker (${primaryColor.toUpperCase()})`}
                aria-expanded={open}
                className={cn(
                  'flex h-6 items-center gap-1.5 rounded-none border px-1.5 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                  open
                    ? 'border-[#84cc16]/80 bg-[#1c2418] shadow-[inset_0_-2px_0_0_#84cc16]'
                    : 'border-[#2b303a] bg-[#121417] hover:border-[#3e4654] hover:bg-[#1a1e24]',
                )}
              >
                <span className="relative h-3.5 w-4 shrink-0" aria-hidden="true">
                  <span
                    className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-none border border-[#4a5361]"
                    style={{ backgroundColor: secondaryColor }}
                  />
                  <span
                    className="absolute left-0 top-0 h-2.5 w-2.5 rounded-none border border-[#e8ecf2]/85 shadow-sm"
                    style={{ backgroundColor: primaryColor }}
                  />
                </span>
                {!compact && (
                  <span className="font-[var(--font-mono)] text-[10px] uppercase tabular-nums text-[#c5ccd7]">
                    {primaryColor}
                  </span>
                )}
              </button>
            </TooltipTrigger>
          </PopoverTrigger>
          <TooltipContent side={side === 'top' ? 'top' : 'bottom'}>
            <TooltipLabel
              label={`FG ${primaryColor.toUpperCase()}`}
              description={`BG ${secondaryColor.toUpperCase()} — Click to open color picker`}
            />
          </TooltipContent>
        </Tooltip>
        <PopoverContent
          side={side}
          align={align}
          sideOffset={8}
          data-color-picker-popover={pane}
          className="w-[244px] max-w-[calc(100vw-24px)] p-2.5"
        >
          <div className="mb-2 flex items-center justify-between border-b border-[#262b34] pb-1.5">
            <span className="text-[11px] font-semibold text-[#e8ecf2]">
              Shared Color Picker
            </span>
            <span className="font-[var(--font-mono)] text-[10px] uppercase tabular-nums text-[#7b8594]">
              {pane.toUpperCase()}
            </span>
          </div>
          <ColorPicker pane={pane} />
        </PopoverContent>
      </Popover>

      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={swapColors}
            aria-label={`Swap foreground and background colors (${pane.toUpperCase()})`}
            className="flex h-6 w-6 items-center justify-center rounded-none border border-[#2b303a] bg-[#121417] text-[#8f98a6] transition-colors hover:border-[#3e4654] hover:bg-[#1a1e24] hover:text-[#e8ecf2] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]"
          >
            <ArrowLeftRight className="h-3 w-3" />
          </button>
        </TooltipTrigger>
        <TooltipContent>Swap FG / BG Colors (X)</TooltipContent>
      </Tooltip>
    </div>
  );
};
