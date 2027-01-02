import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { Toolbar } from './components/Toolbar';
import { TextureEditor } from './components/TextureEditor';
import { LayerPanel } from './components/LayerPanel';
import { WorkspaceSplitPane } from './components/WorkspaceSplitPane';
import { NewSkinDialog } from './components/NewSkinDialog';
import { SaveProjectAsDialog } from './components/SaveProjectAsDialog';
import { UnsavedChangesDialog } from './components/UnsavedChangesDialog';
import { RecoveryDialog } from './components/RecoveryDialog';
import { TooltipProvider } from './components/ui/tooltip';
import { StudioContextMenu } from './components/StudioContextMenu';
import { shouldAllowNativeContextMenu } from './engine/contextMenuRegistry';
import {
  triggerKsspDownload,
  type ProjectEditorSettings,
} from './engine/projectFormat';
import {
  clearAutosaveSession,
  loadAutosaveSession,
  renderBufferThumbnailDataUrl,
  saveAutosaveSession,
  upsertRecentProject,
  type StoredProjectRecord,
} from './engine/projectStorage';
import { getSkinHeight } from './engine/SkinTexture';
import { useEditorStore } from './stores/editorStore';
import { createDefaultPartLayerVisibility } from './engine/partVisibility';
import { getCompositeBuffer, useSkinStore } from './stores/skinStore';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useMountOnce } from './hooks/useMountOnce';
import { cn } from './lib/utils';

// The 3D viewport pulls in Three.js (the largest dependency). It is split into its
// own chunk so the 2D editor and the rest of the shell render without waiting for it.
const SkinViewport = lazy(() =>
  import('./components/SkinViewport').then((m) => ({ default: m.SkinViewport })),
);

// Dialogs are code-split. Each is loaded the first time it opens (see useMountOnce).
const ImportSkinDialog = lazy(() =>
  import('./components/ImportSkinDialog').then((m) => ({ default: m.ImportSkinDialog })),
);
const ExportDialog = lazy(() =>
  import('./components/ExportDialog').then((m) => ({ default: m.ExportDialog })),
);
const RecentProjectsDialog = lazy(() =>
  import('./components/RecentProjectsDialog').then((m) => ({ default: m.RecentProjectsDialog })),
);
const ColorAdjustDialog = lazy(() =>
  import('./components/ColorAdjustDialog').then((m) => ({ default: m.ColorAdjustDialog })),
);
const AlphaOperationsDialog = lazy(() =>
  import('./components/AlphaOperationsDialog').then((m) => ({ default: m.AlphaOperationsDialog })),
);
const CapeGalleryDialog = lazy(() =>
  import('./components/CapeGalleryDialog').then((m) => ({ default: m.CapeGalleryDialog })),
);

function ViewportLoading() {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 items-center justify-center bg-[#121417] text-[11px] text-[#687382]">
      Loading 3D preview…
    </div>
  );
}

type PendingDiscardAction =
  | { kind: 'new-project' }
  | { kind: 'open-file'; file: File }
  | { kind: 'open-recent'; record: StoredProjectRecord };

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
    partLayerVisibility: ed.partLayerVisibility,
  };
}

function applyEditorSettings(settings: ProjectEditorSettings | undefined): void {
  const ed = useEditorStore.getState();
  // Always replace: a project without saved visibility must not inherit the previous project's.
  ed.setPartLayerVisibilityState(
    settings?.partLayerVisibility ?? createDefaultPartLayerVisibility(),
  );
  if (!settings) return;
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

function buildSnapshotPayload(hasUnsavedOverride?: boolean) {
  const skinState = useSkinStore.getState();
  const ksspBytes = skinState.saveProjectKssp(collectEditorSettings());
  const composite = getCompositeBuffer();
  const height = getSkinHeight(skinState.format);
  const thumbnailDataUrl = renderBufferThumbnailDataUrl(composite, 64, height);
  return {
    id: skinState.projectId,
    name: skinState.skinName || 'Untitled Skin',
    model: skinState.model,
    skinFormat: skinState.format,
    layerCount: skinState.layers.length,
    updatedAt: Date.now(),
    hasUnsavedChanges: hasUnsavedOverride ?? skinState.hasUnsavedChanges,
    thumbnailDataUrl,
    ksspBytes,
  };
}

export default function App() {
  const layout = useEditorStore((s) => s.layout);
  const showLayerPanel = useEditorStore((s) => s.showLayerPanel);
  const setShowNewSkinDialog = useEditorStore((s) => s.setShowNewSkinDialog);
  const setShowImportDialog = useEditorStore((s) => s.setShowImportDialog);
  const setShowExportDialog = useEditorStore((s) => s.setShowExportDialog);
  const showRecentProjectsDialog = useEditorStore((s) => s.showRecentProjectsDialog);
  const setShowRecentProjectsDialog = useEditorStore((s) => s.setShowRecentProjectsDialog);
  const showColorAdjustDialog = useEditorStore((s) => s.showColorAdjustDialog);
  const showAlphaOperationsDialog = useEditorStore((s) => s.showAlphaOperationsDialog);
  const setShowAlphaOperationsDialog = useEditorStore((s) => s.setShowAlphaOperationsDialog);
  const alphaOperationsMounted = useMountOnce(showAlphaOperationsDialog);
  const showImportDialog = useEditorStore((s) => s.showImportDialog);
  const showExportDialog = useEditorStore((s) => s.showExportDialog);
  const showCapeGallery = useEditorStore((s) => s.showCapeGallery);
  const importDialogMounted = useMountOnce(showImportDialog);
  const exportDialogMounted = useMountOnce(showExportDialog);
  const capeGalleryMounted = useMountOnce(showCapeGallery);
  const recentProjectsMounted = useMountOnce(showRecentProjectsDialog);
  const colorAdjustMounted = useMountOnce(showColorAdjustDialog);
  const setShowColorAdjustDialog = useEditorStore((s) => s.setShowColorAdjustDialog);
  const toast = useEditorStore((s) => s.toast);
  const showToast = useEditorStore((s) => s.showToast);

  const projectId = useSkinStore((s) => s.projectId);
  const skinName = useSkinStore((s) => s.skinName);
  const hasUnsavedChanges = useSkinStore((s) => s.hasUnsavedChanges);
  const textureVersion = useSkinStore((s) => s.textureVersion);

  const [showSaveAs, setShowSaveAs] = useState(false);
  const [pendingAction, setPendingAction] = useState<PendingDiscardAction | null>(null);
  const [recoverySnapshot, setRecoverySnapshot] = useState<StoredProjectRecord | null>(null);
  const recoveryCheckedRef = useRef(false);
  const autosaveTimerRef = useRef<number | null>(null);
  const suppressAutosaveRef = useRef(false);

  // Check IndexedDB once on startup for an unsaved autosave snapshot
  useEffect(() => {
    if (recoveryCheckedRef.current) return;
    recoveryCheckedRef.current = true;
    void (async () => {
      const res = await loadAutosaveSession();
      if (res.ok && res.data && res.data.hasUnsavedChanges) {
        setRecoverySnapshot(res.data);
      }
    })();
  }, []);

  // Persist current dirty session immediately (used on visibilitychange / pagehide)
  const flushAutosaveNow = useCallback(() => {
    if (suppressAutosaveRef.current) return;
    if (!useSkinStore.getState().hasUnsavedChanges) return;
    try {
      const payload = buildSnapshotPayload(true);
      void saveAutosaveSession(payload);
      void upsertRecentProject(payload);
    } catch {
      // Ignore transient serialization or storage errors during background flush
    }
  }, []);

  // Debounced autosave (~1.2s after edits when hasUnsavedChanges is true)
  useEffect(() => {
    if (recoverySnapshot !== null || suppressAutosaveRef.current) return;
    if (!hasUnsavedChanges) return;

    if (autosaveTimerRef.current !== null) {
      window.clearTimeout(autosaveTimerRef.current);
    }
    autosaveTimerRef.current = window.setTimeout(() => {
      autosaveTimerRef.current = null;
      flushAutosaveNow();
    }, 1200);

    return () => {
      if (autosaveTimerRef.current !== null) {
        window.clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
    };
  }, [hasUnsavedChanges, textureVersion, skinName, recoverySnapshot, flushAutosaveNow]);

  // Flush unsaved edits immediately when tab hides or closes
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushAutosaveNow();
      }
    };
    const onPageHide = () => {
      flushAutosaveNow();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [flushAutosaveNow]);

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
        void clearAutosaveSession();
        const composite = getCompositeBuffer();
        const height = getSkinHeight(skinState.format);
        void upsertRecentProject({
          id: skinState.projectId,
          name: targetName || 'Untitled Skin',
          model: skinState.model,
          skinFormat: skinState.format,
          layerCount: skinState.layers.length,
          updatedAt: Date.now(),
          hasUnsavedChanges: false,
          thumbnailDataUrl: renderBufferThumbnailDataUrl(composite, 64, height),
          ksspBytes: archive,
        });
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

  const executeOpenRecord = useCallback(
    (record: StoredProjectRecord, toastPrefix: string, preserveDirty = false) => {
      try {
        suppressAutosaveRef.current = true;
        const loaded = useSkinStore.getState().loadProjectBytes(record.ksspBytes);
        useSkinStore.getState().setProjectId(record.id);
        if (preserveDirty && record.hasUnsavedChanges) {
          useSkinStore.setState({ hasUnsavedChanges: true });
        }
        applyEditorSettings(loaded.editorSettings);
        showToast(`${toastPrefix} "${loaded.skinName}"`, 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to load stored project', 'error');
      } finally {
        suppressAutosaveRef.current = false;
      }
    },
    [showToast],
  );

  const executeOpenFile = useCallback(
    async (file: File) => {
      try {
        const arrayBuf = await file.arrayBuffer();
        const loaded = useSkinStore.getState().loadProjectBytes(new Uint8Array(arrayBuf));
        applyEditorSettings(loaded.editorSettings);
        void clearAutosaveSession();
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

  const handleOpenRecentRecord = useCallback(
    (record: StoredProjectRecord) => {
      if (useSkinStore.getState().hasUnsavedChanges) {
        setPendingAction({ kind: 'open-recent', record });
        return;
      }
      executeOpenRecord(record, 'Opened');
    },
    [executeOpenRecord],
  );

  const runPendingAction = useCallback(
    (action: PendingDiscardAction) => {
      if (action.kind === 'new-project') {
        void clearAutosaveSession();
        setShowNewSkinDialog(true);
      } else if (action.kind === 'open-file') {
        void executeOpenFile(action.file);
      } else {
        executeOpenRecord(action.record, 'Opened');
      }
    },
    [executeOpenFile, executeOpenRecord, setShowNewSkinDialog],
  );

  useKeyboardShortcuts({
    onImport: triggerImport,
    onExport: triggerExport,
    onSaveProject: handleSaveProject,
  });

  return (
    <TooltipProvider delayDuration={350}>
      <div
        data-testid="studio-workspace"
        onContextMenu={(e) => {
          if (!shouldAllowNativeContextMenu(e.target)) {
            e.preventDefault();
          }
        }}
        className="flex h-screen w-screen flex-col overflow-hidden bg-[#121417] text-[#e8ecf2]"
      >
        {/* Global File / History / Layout Bar */}
        <Toolbar
          onImportClick={triggerImport}
          onNewProjectClick={handleNewProjectClick}
          onSaveProject={handleSaveProject}
          onSaveProjectAs={() => setShowSaveAs(true)}
          onOpenProjectFile={handleOpenProjectFile}
          onRecentProjectsClick={() => setShowRecentProjectsDialog(true)}
        />

        {/* Dual Contextual Workspace + Docked Photoshop-Style Layer Panel */}
        <main className="relative flex min-h-0 flex-1 flex-row overflow-hidden">
          <WorkspaceSplitPane
            layout={layout}
            viewport={
              <Suspense fallback={<ViewportLoading />}>
                <SkinViewport />
              </Suspense>
            }
            texture={<TextureEditor />}
          />

          {showLayerPanel && <LayerPanel onImportAsLayer={triggerImport} />}

          {/* Toast Feedback Banner */}
          {toast && (
            <div
              role="status"
              aria-live="polite"
              className={cn(
                'pointer-events-none fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-none border px-3 py-1.5 text-xs font-medium shadow-xl',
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
        <Suspense fallback={null}>
          {importDialogMounted && <ImportSkinDialog />}
          {exportDialogMounted && <ExportDialog />}
          {recentProjectsMounted && (
            <RecentProjectsDialog
              open={showRecentProjectsDialog}
              currentProjectId={projectId}
              onOpenChange={setShowRecentProjectsDialog}
              onOpenProject={handleOpenRecentRecord}
            />
          )}
          {colorAdjustMounted && (
            <ColorAdjustDialog
              open={showColorAdjustDialog}
              onOpenChange={setShowColorAdjustDialog}
            />
          )}
          {alphaOperationsMounted && (
            <AlphaOperationsDialog open={showAlphaOperationsDialog} onOpenChange={setShowAlphaOperationsDialog} />
          )}
          {capeGalleryMounted && <CapeGalleryDialog />}
        </Suspense>
        <RecoveryDialog
          snapshot={recoverySnapshot}
          onRestore={(snap) => {
            setRecoverySnapshot(null);
            executeOpenRecord(snap, 'Restored', true);
          }}
          onDiscard={() => {
            setRecoverySnapshot(null);
            void clearAutosaveSession();
          }}
        />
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
              : pendingAction?.kind === 'open-recent'
                ? `open "${pendingAction.record.name}"`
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
        <StudioContextMenu />
      </div>
    </TooltipProvider>
  );
}
