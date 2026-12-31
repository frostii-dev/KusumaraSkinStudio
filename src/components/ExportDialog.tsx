import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Button } from './ui/button';
import { Switch } from './ui/switch';
import { exportSkinToBlob, triggerBlobDownload } from '../engine/SkinExporter';
import { skinBuffers, useSkinStore } from '../stores/skinStore';
import { useEditorStore } from '../stores/editorStore';
import type { SkinFormat } from '../types/skin';
import { cn } from '../lib/utils';

export const ExportDialog: React.FC = () => {
  const open = useEditorStore((s) => s.showExportDialog);
  const setOpen = useEditorStore((s) => s.setShowExportDialog);
  const showToast = useEditorStore((s) => s.showToast);

  const skinName = useSkinStore((s) => s.skinName);
  const model = useSkinStore((s) => s.model);
  const format = useSkinStore((s) => s.format);
  const layers = useSkinStore((s) => s.layers);

  const [fileName, setFileName] = useState(skinName);
  const [targetFormat, setTargetFormat] = useState<SkinFormat>(format);
  const [includeOuter, setIncludeOuter] = useState(true);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (open) {
      setFileName(skinName);
      setTargetFormat(format);
    }
  }, [open, skinName, format]);

  const handleDownload = async () => {
    setExporting(true);
    try {
      const blob = await exportSkinToBlob(skinBuffers.base, skinBuffers.outer, format, {
        fileName,
        targetFormat,
        model,
        includeOuter,
        baseLayer: layers.base,
        outerLayer: layers.outer,
      });
      triggerBlobDownload(blob, fileName);
      useSkinStore.getState().markExported();
      setOpen(false);
      showToast(`Exported ${fileName || 'minecraft-skin'}.png (${targetFormat})`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Export failed';
      showToast(msg, 'error');
    } finally {
      setExporting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Export Skin PNG</DialogTitle>
          <DialogDescription>
            Save a Minecraft Java Edition compatible PNG texture preserving transparency.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3.5 pt-1">
          <label className="flex flex-col gap-1 text-[11px] text-[#8f98a6]">
            File Name
            <div className="flex items-center">
              <input
                type="text"
                value={fileName}
                onChange={(e) => setFileName(e.target.value)}
                className="h-8 flex-1 rounded-l-md border border-[#2b303a] bg-[#121417] px-2.5 text-xs text-[#e8ecf2] focus:border-[#84cc16] focus:outline-none"
              />
              <span className="flex h-8 items-center rounded-r-md border border-l-0 border-[#2b303a] bg-[#21252c] px-2 font-[var(--font-mono)] text-[11px] text-[#98a2b1]">
                .png
              </span>
            </div>
          </label>

          <div className="flex flex-col gap-1 text-[11px] text-[#8f98a6]">
            <span>Dimensions</span>
            <div className="grid grid-cols-2 gap-1 rounded-md border border-[#2b303a] bg-[#121417] p-0.5">
              {(['64x64', '64x32'] as SkinFormat[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setTargetFormat(f)}
                  className={cn(
                    'h-6 rounded-[4px] font-[var(--font-mono)] text-[10px] font-medium',
                    targetFormat === f ? 'bg-[#262c36] text-[#a3e635]' : 'text-[#8f98a6]',
                  )}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px]">
            <span className="text-[#c5ccd7]">Include Outer Overlay Layer</span>
            <Switch
              checked={includeOuter}
              onCheckedChange={setIncludeOuter}
              aria-label="Include outer overlay layer"
            />
          </div>

          <p className="rounded-md border border-[#2b303a] bg-[#14171c] px-2.5 py-2 text-[11px] leading-relaxed text-[#8f98a6]">
            Configured for the active{' '}
            <span className="font-semibold text-[#e8ecf2] capitalize">{model}</span>{' '}
            ({model === 'slim' ? '3px arms' : '4px arms'}) model variant.
          </p>

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="secondary" size="sm" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button variant="default" size="sm" onClick={handleDownload} disabled={exporting}>
              <Download className="h-3.5 w-3.5" />
              <span>{exporting ? 'Exporting…' : 'Download PNG'}</span>
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
