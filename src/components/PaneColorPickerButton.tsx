import React, { useEffect, useRef } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { Tooltip, TooltipContent, TooltipLabel, TooltipTrigger } from './ui/tooltip';
import { ColorPicker } from './ColorPicker';
import { colorPreviewBus } from '../engine/colorPreviewBus';
import { parseClipboardHex } from '../engine/floatingPanel';
import { buildColorSwatchContextMenu } from '../engine/contextMenuBuilders';
import { useToolStore } from '../stores/toolStore';
import { useEditorStore } from '../stores/editorStore';
import { openContextMenuFromEvent } from '../stores/contextMenuStore';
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
  const setPrimaryColor = useToolStore((s) => s.setPrimaryColor);
  const addPaletteColor = useToolStore((s) => s.addPaletteColor);
  const swapColors = useToolStore((s) => s.swapColors);
  const showToast = useEditorStore((s) => s.showToast);

  const fgSwatchRef = useRef<HTMLSpanElement>(null);
  const fgHexRef = useRef<HTMLSpanElement>(null);

  // Reflect transient color-picker drags at 60fps via direct DOM refs (zero React re-renders)
  useEffect(() => {
    const applyPreview = (hex: string | null) => {
      const shown = hex ?? useToolStore.getState().primaryColor;
      if (fgSwatchRef.current) {
        fgSwatchRef.current.style.backgroundColor = shown;
      }
      if (fgHexRef.current) {
        fgHexRef.current.textContent = shown;
      }
    };
    return colorPreviewBus.subscribe(applyPreview);
  }, []);

  return (
    <div
      className="flex shrink-0 items-center gap-1"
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
                onContextMenu={(e) => {
                  openContextMenuFromEvent(e, 'color-trigger', () =>
                    buildColorSwatchContextMenu({
                      source: 'trigger',
                      hex: primaryColor,
                      primaryHex: primaryColor,
                      onOpenPicker: () => setOpen(true),
                      onUseForeground: () => setPrimaryColor(primaryColor, false),
                      onUseBackground: () => {},
                      onCopyHex: async () => {
                        const upper = primaryColor.toUpperCase();
                        try {
                          await navigator.clipboard.writeText(upper);
                          showToast(`Copied ${upper}`, 'success');
                        } catch {
                          showToast(`HEX: ${upper}`, 'neutral');
                        }
                      },
                      onPasteHex: async () => {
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
                          showToast('Paste unavailable', 'neutral');
                        }
                      },
                      onAddCurrentToPalette: () => addPaletteColor(primaryColor),
                      onSwapColors: swapColors,
                      onResetDefaultColor: () => setPrimaryColor('#84cc16', true),
                    }),
                  );
                }}
                className={cn(
                  'flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-none border px-1.5 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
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
                    ref={fgSwatchRef}
                    className="absolute left-0 top-0 h-2.5 w-2.5 rounded-none border border-[#e8ecf2]/85 shadow-sm"
                    style={{ backgroundColor: primaryColor }}
                  />
                </span>
                {!compact && (
                  <span
                    ref={fgHexRef}
                    className="font-[var(--font-mono)] text-[10px] uppercase tabular-nums text-[#c5ccd7]"
                  >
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
