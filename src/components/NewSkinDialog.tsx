import React, { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Button } from './ui/button';
import { useEditorStore } from '../stores/editorStore';
import { useSkinStore } from '../stores/skinStore';
import type { SkinFormat, SkinModelType } from '../types/skin';
import { cn } from '../lib/utils';

export const NewSkinDialog: React.FC = () => {
  const open = useEditorStore((s) => s.showNewSkinDialog);
  const setOpen = useEditorStore((s) => s.setShowNewSkinDialog);
  const showToast = useEditorStore((s) => s.showToast);

  const createNewSkin = useSkinStore((s) => s.createNewSkin);

  const [name, setName] = useState('Untitled Skin');
  const [model, setModel] = useState<SkinModelType>('classic');
  const [format, setFormat] = useState<SkinFormat>('64x64');
  const [mode, setMode] = useState<'mannequin' | 'transparent'>('transparent');

  const handleCreateBlank = () => {
    createNewSkin(name, model, format, mode);
    setOpen(false);
    showToast(`Created "${name.trim() || 'Untitled Skin'}"`, 'success');
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>New Skin</DialogTitle>
          <DialogDescription>
            Create a clean blank skin canvas to paint from scratch.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3.5 pt-1">
          <label className="flex flex-col gap-1 text-[11px] text-[#8f98a6]">
            Name
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="h-8 rounded-md border border-[#2b303a] bg-[#121417] px-2.5 text-xs text-[#e8ecf2] focus:border-[#84cc16] focus:outline-none"
            />
          </label>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="flex flex-col gap-1 text-[11px] text-[#8f98a6]">
              <span>Model</span>
              <div className="grid grid-cols-2 gap-1 rounded-md border border-[#2b303a] bg-[#121417] p-0.5">
                {(['classic', 'slim'] as SkinModelType[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setModel(m)}
                    aria-pressed={model === m}
                    className={cn(
                      'h-6 rounded-[4px] text-[11px] font-medium capitalize',
                      model === m ? 'bg-[#262c36] text-[#a3e635]' : 'text-[#8f98a6] hover:text-[#e8ecf2]',
                    )}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1 text-[11px] text-[#8f98a6]">
              <span>Format</span>
              <div className="grid grid-cols-2 gap-1 rounded-md border border-[#2b303a] bg-[#121417] p-0.5">
                {(['64x64', '64x32'] as SkinFormat[]).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setFormat(f)}
                    aria-pressed={format === f}
                    className={cn(
                      'h-6 rounded-[4px] font-[var(--font-mono)] text-[11px] font-medium',
                      format === f ? 'bg-[#262c36] text-[#a3e635]' : 'text-[#8f98a6] hover:text-[#e8ecf2]',
                    )}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-1 text-[11px] text-[#8f98a6]">
            <span>Canvas Fill</span>
            <div className="grid grid-cols-2 gap-1 rounded-md border border-[#2b303a] bg-[#121417] p-0.5">
              {([
                { id: 'transparent', label: 'Transparent' },
                { id: 'mannequin', label: 'Neutral Base' },
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setMode(opt.id)}
                  aria-pressed={mode === opt.id}
                  className={cn(
                    'h-6 rounded-[4px] text-[11px] font-medium',
                    mode === opt.id ? 'bg-[#262c36] text-[#a3e635]' : 'text-[#8f98a6] hover:text-[#e8ecf2]',
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="pt-0.5 text-[10px] leading-relaxed text-[#687382]">
              {mode === 'transparent'
                ? 'Starts with an empty transparent 64×64 skin buffer.'
                : 'Starts with a uniform light-gray Inner Layer ready to paint.'}
            </p>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[#2b303a]">
            <Button variant="secondary" size="sm" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button variant="default" size="sm" onClick={handleCreateBlank}>
              Create Blank Skin
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
