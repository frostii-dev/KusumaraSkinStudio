import React from 'react';
import { Keyboard, Layers, MousePointer2, Paintbrush } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Button } from './ui/button';

interface HelpDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const SHORTCUT_GROUPS: Array<{
  title: string;
  icon: React.ReactNode;
  items: Array<{ keys: string; action: string }>;
}> = [
  {
    title: 'Project & History',
    icon: <Keyboard className="h-3.5 w-3.5 text-[#a3e635]" />,
    items: [
      { keys: 'Ctrl + S', action: 'Save .kssp project' },
      { keys: 'Ctrl + Shift + S', action: 'Export Minecraft PNG' },
      { keys: 'Ctrl + O', action: 'Import skin / layer' },
      { keys: 'Ctrl + Z', action: 'Undo' },
      { keys: 'Ctrl + Y', action: 'Redo' },
    ],
  },
  {
    title: 'Painting & Tools',
    icon: <Paintbrush className="h-3.5 w-3.5 text-[#a3e635]" />,
    items: [
      { keys: 'P / B / A / E', action: 'Pencil / Brush / Pixel Perfect / Eraser' },
      { keys: 'O / Q / Y', action: 'Outline / Cluster / Edge Highlight' },
      { keys: 'U / H / J / C', action: 'Blend / Shading / Smudge / Clone' },
      { keys: 'T / N / Shift+N', action: 'Pattern Stamp / Noise / Pixel Scatter' },
      { keys: 'G / K / W / Shift+W / I', action: 'Bucket / Gradient / Replace / Remap / Eyedropper' },
      { keys: '[ / ]', action: 'Decrease / Increase brush size' },
      { keys: 'X', action: 'Swap foreground & background colors' },
      { keys: 'S', action: 'Toggle mirror symmetry' },
    ],
  },
  {
    title: 'Selection, Transform & Layers',
    icon: <Layers className="h-3.5 w-3.5 text-[#a3e635]" />,
    items: [
      { keys: 'M / V / F', action: 'Select / Move & Transform / Fill Selection' },
      { keys: 'Ctrl + T', action: 'Transform selected pixels (Rotate / Resize / Flip)' },
      { keys: 'Ctrl + C / X / V', action: 'Copy / Cut / Paste selection' },
      { keys: 'Enter / Esc', action: 'Apply / Cancel active transform (or Deselect)' },
      { keys: 'Del', action: 'Clear pixels inside selection' },
      { keys: '1 / 2', action: 'Target Inner / Outer UV guides' },
      { keys: '+ / -', action: 'Zoom active pane in / out' },
      { keys: 'Space + Drag', action: 'Pan 2D canvas' },
      { keys: 'Double-click layer', action: 'Rename layer inline' },
      { keys: 'Drag layer to Trash', action: 'Delete layer (Undo restores it)' },
    ],
  },
];

export const HelpDialog: React.FC<HelpDialogProps> = ({ open, onOpenChange }) => {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <MousePointer2 className="h-4 w-4 text-[#a3e635]" />
            <span>Shortcuts &amp; Workflow Guide</span>
          </DialogTitle>
          <DialogDescription>
            Quick reference for Kusumara Skin Studio controls and layer interactions.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2.5 pt-1 max-h-[72vh] overflow-y-auto pr-1">
          {SHORTCUT_GROUPS.map((group) => (
            <div
              key={group.title}
              className="rounded-none border border-[#2b303a] bg-[#14171c] p-2.5"
            >
              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-[#e8ecf2]">
                {group.icon}
                <span>{group.title}</span>
              </div>
              <div className="space-y-1">
                {group.items.map((item) => (
                  <div
                    key={item.keys}
                    className="flex items-center justify-between gap-3 text-[11px]"
                  >
                    <span className="text-[#98a2b1]">{item.action}</span>
                    <kbd className="studio-kbd">
                      {item.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="flex justify-end border-t border-[#2b303a] pt-2">
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
