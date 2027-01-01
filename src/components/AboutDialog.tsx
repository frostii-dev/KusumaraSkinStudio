import React from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Button } from './ui/button';
import { BrandLogo } from './BrandLogo';

interface AboutDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export const AboutDialog: React.FC<AboutDialogProps> = ({ open, onOpenChange }) => {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader className="items-start space-y-2">
          <BrandLogo variant="mark" size={44} />
          <div className="space-y-1">
            <DialogTitle>Kusumara Skin Studio</DialogTitle>
            <DialogDescription>
              Modern Minecraft Java Edition skin editor with real-time 3D preview and pixel-accurate 2D UV editing.
            </DialogDescription>
          </div>
        </DialogHeader>

        <div className="space-y-3 pt-1 text-xs text-[#98a2b1]">
          <div className="grid grid-cols-2 gap-2 rounded-none border border-[#2b303a] bg-[#14171c] p-3 text-[11px]">
            <div className="space-y-0.5">
              <span className="text-[#687382]">Formats</span>
              <p className="font-[var(--font-mono)] text-[#e8ecf2]">64×64 · 64×32</p>
            </div>
            <div className="space-y-0.5">
              <span className="text-[#687382]">Models</span>
              <p className="font-[var(--font-mono)] text-[#e8ecf2]">Classic · Slim</p>
            </div>
            <div className="space-y-0.5">
              <span className="text-[#687382]">Layers</span>
              <p className="text-[#e8ecf2]">Multi-layer stack</p>
            </div>
            <div className="space-y-0.5">
              <span className="text-[#687382]">Runtime</span>
              <p className="text-[#e8ecf2]">Client-side only</p>
            </div>
          </div>

          <p className="text-[11px] leading-relaxed text-[#7c8796]">
            All texture editing, import validation, and PNG exports run directly in your browser.
            Kusumara Skin Studio is an independent creative tool not affiliated with Mojang or Microsoft.
          </p>

          <div className="flex justify-end pt-1 border-t border-[#2b303a]">
            <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
              Close
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
