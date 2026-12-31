import React, { useCallback } from 'react';
import { Toolbar } from './components/Toolbar';
import { SkinViewport } from './components/SkinViewport';
import { TextureEditor } from './components/TextureEditor';
import { NewSkinDialog } from './components/NewSkinDialog';
import { ImportSkinDialog } from './components/ImportSkinDialog';
import { ExportDialog } from './components/ExportDialog';
import { TooltipProvider } from './components/ui/tooltip';
import { useEditorStore } from './stores/editorStore';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { cn } from './lib/utils';

export default function App() {
  const layout = useEditorStore((s) => s.layout);
  const setShowImportDialog = useEditorStore((s) => s.setShowImportDialog);
  const setShowExportDialog = useEditorStore((s) => s.setShowExportDialog);
  const toast = useEditorStore((s) => s.toast);

  const triggerImport = useCallback(() => {
    setShowImportDialog(true);
  }, [setShowImportDialog]);

  const triggerExport = useCallback(() => {
    setShowExportDialog(true);
  }, [setShowExportDialog]);

  useKeyboardShortcuts({
    onImport: triggerImport,
    onExport: triggerExport,
  });

  return (
    <TooltipProvider delayDuration={300}>
      <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#121417] text-[#e8ecf2]">
        {/* Global File / History / Layout Bar */}
        <Toolbar onImportClick={triggerImport} />

        {/* Dual Contextual Workspace: Self-contained 3D Character Pane + 2D Texture Pane */}
        <main className="relative flex min-h-0 flex-1 flex-col lg:flex-row overflow-hidden">
          {(layout === 'split' || layout === '3d') && (
            <div
              className={cn(
                'relative flex min-h-0 min-w-0 flex-1',
                layout === 'split' && 'min-h-[45%] lg:min-h-0 lg:flex-1',
              )}
            >
              <SkinViewport />
            </div>
          )}
          {(layout === 'split' || layout === '2d') && (
            <div
              className={cn(
                'relative flex min-h-0 min-w-0 flex-1',
                layout === 'split' && 'min-h-[45%] lg:min-h-0 lg:flex-1',
              )}
            >
              <TextureEditor />
            </div>
          )}

          {/* Toast Feedback Banner */}
          {toast && (
            <div
              role="status"
              aria-live="polite"
              className={cn(
                'pointer-events-none fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-md border px-3 py-1.5 text-xs font-medium shadow-xl',
                toast.tone === 'success' && 'border-[#84cc16]/50 bg-[#1a2216] text-[#bef264]',
                toast.tone === 'error' && 'border-[#ef4444]/50 bg-[#2a1717] text-[#fca5a5]',
                toast.tone === 'neutral' && 'border-[#323945] bg-[#191c21] text-[#e8ecf2]',
              )}
            >
              {toast.text}
            </div>
          )}
        </main>

        {/* Studio Modals */}
        <NewSkinDialog />
        <ImportSkinDialog />
        <ExportDialog />
      </div>
    </TooltipProvider>
  );
}
