import React, { useCallback, useState } from 'react';
import { Toolbar } from './components/Toolbar';
import { SkinViewport } from './components/SkinViewport';
import { TextureEditor } from './components/TextureEditor';
import { LayerPanel } from './components/LayerPanel';
import { NewSkinDialog } from './components/NewSkinDialog';
import { ImportSkinDialog } from './components/ImportSkinDialog';
import { ExportDialog } from './components/ExportDialog';
import { SaveProjectAsDialog } from './components/SaveProjectAsDialog';
import { UnsavedChangesDialog } from './components/UnsavedChangesDialog';
import { TooltipProvider } from './components/ui/tooltip';
import {
  triggerKsspDownload,
  type ProjectEditorSettings,
} from './engine/projectFormat';
import { useEditorStore } from './stores/editorStore';
import { useSkinStore } from './stores/skinStore';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { cn } from './lib/utils';

type PendingDiscardAction =
  | { kind: 'new-project' }
  | { kind: 'open-file'; file: File };

function collectEditorSettings(): ProjectEditorSettings {
  const ed = useEditorStore.getState();
  return {
    showPixelGrid2d: ed.showPixelGrid2d,
    showRegionOutlines2d: ed.showRegionOutlines2d,
    showRegionLabels2d: ed.showRegionLabels2d,
    showPixelGrid3d: ed.viewport.showPixelGrid3d,
    showGrid3d: ed.viewport.showGrid,
    lightingPreset: ed.lighting.preset,
    pose: ed.viewport.pose,
  };
}

function applyEditorSettings(settings: ProjectEditorSettings | undefined): void {
  if (!settings) return;
  const ed = useEditorStore.getState();
  if (
    typeof settings.showPixelGrid2d === 'boolean' &&
    settings.showPixelGrid2d !== ed.showPixelGrid2d
  ) {
    ed.togglePixelGrid2d();
  }
  if (
    typeof settings.showRegionOutlines2d === 'boolean' &&
    settings.showRegionOutlines2d !== ed.showRegionOutlines2d
  ) {
    ed.toggleRegionOutlines2d();
  }
  if (
    typeof settings.showRegionLabels2d === 'boolean' &&
    settings.showRegionLabels2d !== ed.showRegionLabels2d
  ) {
    ed.toggleRegionLabels2d();
  }
  if (typeof settings.showPixelGrid3d === 'boolean' || typeof settings.showGrid3d === 'boolean') {
    ed.updateViewport({
      ...(typeof settings.showPixelGrid3d === 'boolean'
        ? { showPixelGrid3d: settings.showPixelGrid3d }
        : {}),
      ...(typeof settings.showGrid3d === 'boolean' ? { showGrid: settings.showGrid3d } : {}),
    });
  }
  if (settings.lightingPreset) {
    ed.setLightingPreset(settings.lightingPreset);
  }
  if (settings.pose) {
    ed.setPose(settings.pose);
  }
}

export default function App() {
  const layout = useEditorStore((s) => s.layout);
  const showLayerPanel = useEditorStore((s) => s.showLayerPanel);
  const setShowNewSkinDialog = useEditorStore((s) => s.setShowNewSkinDialog);
  const setShowImportDialog = useEditorStore((s) => s.setShowImportDialog);
  const setShowExportDialog = useEditorStore((s) => s.setShowExportDialog);
  const toast = useEditorStore((s) => s.toast);
  const showToast = useEditorStore((s) => s.showToast);

  const skinName = useSkinStore((s) => s.skinName);

  const [showSaveAs, setShowSaveAs] = useState(false);
  const [pendingAction, setPendingAction] = useState<PendingDiscardAction | null>(null);

  const triggerImport = useCallback(() => {
    setShowImportDialog(true);
  }, [setShowImportDialog]);

  const triggerExport = useCallback(() => {
    setShowExportDialog(true);
  }, [setShowExportDialog]);

  const saveKsspWithName = useCallback(
    (targetName: string) => {
      try {
        const skinState = useSkinStore.getState();
        if (targetName !== skinState.skinName) {
          skinState.setSkinName(targetName);
        }
        const archive = skinState.saveProjectKssp(collectEditorSettings());
        const fileName = triggerKsspDownload(archive, targetName);
        skinState.markSaved();
        showToast(`Saved "${fileName}"`, 'success');
        return true;
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to save .kssp project', 'error');
        return false;
      }
    },
    [showToast],
  );

  const handleSaveProject = useCallback(() => {
    saveKsspWithName(useSkinStore.getState().skinName || 'Untitled Skin');
  }, [saveKsspWithName]);

  const executeOpenFile = useCallback(
    async (file: File) => {
      try {
        const arrayBuf = await file.arrayBuffer();
        const loaded = useSkinStore.getState().loadProjectBytes(new Uint8Array(arrayBuf));
        applyEditorSettings(loaded.editorSettings);
        if (loaded.migratedFromLegacy) {
          showToast(
            `Migrated legacy "${loaded.skinName}" — save as .kssp to keep the new format`,
            'neutral',
          );
        } else {
          showToast(`Opened project "${loaded.skinName}"`, 'success');
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to open project file', 'error');
      }
    },
    [showToast],
  );

  const handleNewProjectClick = useCallback(() => {
    if (useSkinStore.getState().hasUnsavedChanges) {
      setPendingAction({ kind: 'new-project' });
      return;
    }
    setShowNewSkinDialog(true);
  }, [setShowNewSkinDialog]);

  const handleOpenProjectFile = useCallback(
    (file: File) => {
      if (useSkinStore.getState().hasUnsavedChanges) {
        setPendingAction({ kind: 'open-file', file });
        return;
      }
      void executeOpenFile(file);
    },
    [executeOpenFile],
  );

  const runPendingAction = useCallback(
    (action: PendingDiscardAction) => {
      if (action.kind === 'new-project') {
        setShowNewSkinDialog(true);
      } else {
        void executeOpenFile(action.file);
      }
    },
    [executeOpenFile, setShowNewSkinDialog],
  );

  useKeyboardShortcuts({
    onImport: triggerImport,
    onExport: triggerExport,
    onSaveProject: handleSaveProject,
  });

  return (
    <TooltipProvider delayDuration={350}>
      <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#121417] text-[#e8ecf2]">
        {/* Global File / History / Layout Bar */}
        <Toolbar
          onImportClick={triggerImport}
          onNewProjectClick={handleNewProjectClick}
          onSaveProject={handleSaveProject}
          onSaveProjectAs={() => setShowSaveAs(true)}
          onOpenProjectFile={handleOpenProjectFile}
        />

        {/* Dual Contextual Workspace + Docked Photoshop-Style Layer Panel */}
        <main className="relative flex min-h-0 flex-1 flex-row overflow-hidden">
          <div className="flex min-h-0 min-w-0 flex-1 flex-col lg:flex-row overflow-hidden">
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
          </div>

          {showLayerPanel && <LayerPanel onImportAsLayer={triggerImport} />}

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
        <SaveProjectAsDialog
          open={showSaveAs}
          defaultName={skinName}
          onOpenChange={setShowSaveAs}
          onConfirmSave={(name) => saveKsspWithName(name)}
        />
        <UnsavedChangesDialog
          open={pendingAction !== null}
          projectName={skinName}
          actionLabel={
            pendingAction?.kind === 'open-file'
              ? `open "${pendingAction.file.name}"`
              : 'create a new project'
          }
          onCancel={() => setPendingAction(null)}
          onDiscard={() => {
            const action = pendingAction;
            setPendingAction(null);
            if (action) runPendingAction(action);
          }}
          onSaveAndContinue={() => {
            const action = pendingAction;
            const saved = saveKsspWithName(useSkinStore.getState().skinName || 'Untitled Skin');
            if (saved && action) {
              setPendingAction(null);
              runPendingAction(action);
            }
          }}
        />
      </div>
    </TooltipProvider>
  );
}
