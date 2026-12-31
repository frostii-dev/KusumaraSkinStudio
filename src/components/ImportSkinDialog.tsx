import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Globe,
  ImagePlus,
  Loader2,
  Upload,
  User,
  XCircle,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Button } from './ui/button';
import {
  SkinImportError,
  drawRawTexturePreview,
  drawSkinFrontPreview,
  finalizeImportedSkin,
  prepareSkinPreviewFromFile,
  type ImportSourceKind,
  type ImportedSkinPreview,
} from '../engine/SkinImporter';
import {
  fetchSkinFromDirectUrl,
  lookupSkinByUsername,
} from '../engine/MojangSkinClient';
import { useEditorStore } from '../stores/editorStore';
import { useSkinStore } from '../stores/skinStore';
import type { SkinModelType } from '../types/skin';
import { cn } from '../lib/utils';

const IMPORT_TABS: Array<{ id: ImportSourceKind; label: string; icon: React.ReactNode }> = [
  { id: 'upload', label: 'Upload PNG', icon: <Upload className="h-3.5 w-3.5" /> },
  { id: 'username', label: 'Minecraft Username', icon: <User className="h-3.5 w-3.5" /> },
  { id: 'url', label: 'Skin URL', icon: <Globe className="h-3.5 w-3.5" /> },
];

export const ImportSkinDialog: React.FC = () => {
  const open = useEditorStore((s) => s.showImportDialog);
  const setOpen = useEditorStore((s) => s.setShowImportDialog);
  const showToast = useEditorStore((s) => s.showToast);

  const currentSkinName = useSkinStore((s) => s.skinName);
  const hasUnsavedChanges = useSkinStore((s) => s.hasUnsavedChanges);
  const loadImportedSkin = useSkinStore((s) => s.loadImportedSkin);

  const [activeTab, setActiveTab] = useState<ImportSourceKind>('upload');
  const [usernameInput, setUsernameInput] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [isDragOver, setIsDragOver] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [loadingLabel, setLoadingLabel] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [preview, setPreview] = useState<ImportedSkinPreview | null>(null);
  const [selectedModel, setSelectedModel] = useState<SkinModelType>('classic');
  const [customName, setCustomName] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const frontCanvasRef = useRef<HTMLCanvasElement>(null);
  const sheetCanvasRef = useRef<HTMLCanvasElement>(null);

  const abortInFlight = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsLoading(false);
    setLoadingLabel(null);
  }, []);

  // Reset transient modal state whenever the dialog closes
  useEffect(() => {
    if (!open) {
      abortInFlight();
      setPreview(null);
      setErrorMessage(null);
      setIsDragOver(false);
    }
  }, [open, abortInFlight]);

  // Render pixel-crisp confirmation previews whenever preview or selectedModel changes
  useEffect(() => {
    if (!preview) return;
    if (frontCanvasRef.current) {
      drawSkinFrontPreview(
        frontCanvasRef.current,
        preview.rawPixels,
        preview.format,
        selectedModel,
      );
    }
    if (sheetCanvasRef.current) {
      drawRawTexturePreview(sheetCanvasRef.current, preview.rawPixels, preview.format);
    }
  }, [preview, selectedModel]);

  const applyPreparedPreview = useCallback((nextPreview: ImportedSkinPreview) => {
    setPreview(nextPreview);
    setSelectedModel(nextPreview.detectedModel);
    setCustomName(nextPreview.name);
    setErrorMessage(null);
  }, []);

  const handleTabChange = (tab: ImportSourceKind) => {
    if (tab === activeTab) return;
    abortInFlight();
    setActiveTab(tab);
    setErrorMessage(null);
  };

  const processLocalFile = async (file: File) => {
    if (isLoading) return;
    setErrorMessage(null);
    setIsLoading(true);
    setLoadingLabel(`Reading ${file.name}…`);
    try {
      const prepared = await prepareSkinPreviewFromFile(file);
      applyPreparedPreview(prepared);
    } catch (err) {
      const msg =
        err instanceof SkinImportError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Could not read PNG skin file.';
      setErrorMessage(msg);
    } finally {
      setIsLoading(false);
      setLoadingLabel(null);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    void processLocalFile(file);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    void processLocalFile(file);
  };

  const handleUsernameLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;

    abortInFlight();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setErrorMessage(null);
    setIsLoading(true);
    setLoadingLabel(`Looking up "${usernameInput.trim()}"…`);

    try {
      const prepared = await lookupSkinByUsername(usernameInput, {
        signal: controller.signal,
      });
      if (abortControllerRef.current === controller) {
        applyPreparedPreview(prepared);
      }
    } catch (err) {
      if (err instanceof SkinImportError && err.code === 'CANCELLED') {
        return;
      }
      const msg =
        err instanceof SkinImportError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Failed to look up Minecraft username.';
      setErrorMessage(msg);
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        setIsLoading(false);
        setLoadingLabel(null);
      }
    }
  };

  const handleUrlImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;

    abortInFlight();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setErrorMessage(null);
    setIsLoading(true);
    setLoadingLabel('Fetching skin PNG…');

    try {
      const prepared = await fetchSkinFromDirectUrl(urlInput, {
        signal: controller.signal,
      });
      if (abortControllerRef.current === controller) {
        applyPreparedPreview(prepared);
      }
    } catch (err) {
      if (err instanceof SkinImportError && err.code === 'CANCELLED') {
        return;
      }
      const msg =
        err instanceof SkinImportError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Failed to download skin PNG from URL.';
      setErrorMessage(msg);
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        setIsLoading(false);
        setLoadingLabel(null);
      }
    }
  };

  const handleConfirmImport = () => {
    if (!preview) return;
    const finalized = finalizeImportedSkin(preview, selectedModel, customName);
    loadImportedSkin(
      finalized.name,
      finalized.format,
      finalized.detectedModel,
      finalized.base,
      finalized.outer,
    );
    setOpen(false);
    showToast(
      `Imported "${finalized.name}" (${finalized.format}, ${finalized.detectedModel})`,
      'success',
    );
  };

  const handleCancelModal = () => {
    abortInFlight();
    setOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto overflow-x-hidden">
        <DialogHeader className="min-w-0 pr-6">
          <DialogTitle>Import Minecraft Skin</DialogTitle>
          <DialogDescription>
            Load an existing 64×64 or 64×32 PNG texture from your device, a Java username, or a
            direct image URL.
          </DialogDescription>
        </DialogHeader>

        {!preview ? (
          <div className="min-w-0 space-y-3.5 pt-1">
            {/* Import Method Tabs */}
            <div
              role="tablist"
              aria-label="Import skin method"
              className="grid grid-cols-3 gap-1 rounded-md border border-[#2b303a] bg-[#121417] p-1"
            >
              {IMPORT_TABS.map((tab) => {
                const selected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    id={`import-tab-${tab.id}`}
                    aria-selected={selected}
                    aria-controls={`import-panel-${tab.id}`}
                    onClick={() => handleTabChange(tab.id)}
                    className={cn(
                      'flex h-8 items-center justify-center gap-1.5 rounded-[4px] px-2 text-[11px] font-medium transition-colors whitespace-nowrap',
                      selected
                        ? 'bg-[#262c36] text-[#a3e635]'
                        : 'text-[#8f98a6] hover:text-[#e8ecf2]',
                    )}
                  >
                    {tab.icon}
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Tab 1: Local PNG Upload */}
            {activeTab === 'upload' && (
              <div
                id="import-panel-upload"
                role="tabpanel"
                aria-labelledby="import-tab-upload"
                className="space-y-2.5"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,.png"
                  onChange={handleFileInputChange}
                  className="hidden"
                  aria-label="Choose Minecraft skin PNG file"
                />

                <div
                  onDragEnter={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsDragOver(true);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsDragOver(true);
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsDragOver(false);
                  }}
                  onDrop={handleDrop}
                  className={cn(
                    'flex flex-col items-center justify-center gap-2.5 rounded-lg border border-dashed px-4 py-7 text-center transition-colors',
                    isDragOver
                      ? 'border-[#84cc16] bg-[#1a2216]/70'
                      : 'border-[#333945] bg-[#121417] hover:border-[#495365]',
                  )}
                >
                  <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[#2b303a] bg-[#191c21] text-[#a3e635]">
                    <ImagePlus className="h-5 w-5" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-[#e8ecf2]">
                      Drag &amp; drop a Minecraft skin PNG here
                    </p>
                    <p className="text-[11px] text-[#8f98a6]">
                      Supports 64×64 Modern &amp; 64×32 Legacy PNG textures with full alpha
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isLoading}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>Select PNG File</span>
                  </Button>
                </div>
              </div>
            )}

            {/* Tab 2: Minecraft Username Lookup */}
            {activeTab === 'username' && (
              <form
                id="import-panel-username"
                role="tabpanel"
                aria-labelledby="import-tab-username"
                onSubmit={handleUsernameLookup}
                className="space-y-3"
              >
                <label className="flex flex-col gap-1.5 text-[11px] text-[#8f98a6]">
                  Java Edition Username
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={usernameInput}
                      onChange={(e) => setUsernameInput(e.target.value)}
                      placeholder="e.g. Notch"
                      maxLength={16}
                      autoComplete="off"
                      spellCheck={false}
                      disabled={isLoading}
                      className="h-8 min-w-0 flex-1 rounded-md border border-[#2b303a] bg-[#121417] px-2.5 text-xs text-[#e8ecf2] placeholder:text-[#5c6675] focus:border-[#84cc16] focus:outline-none disabled:opacity-60"
                    />
                    <Button type="submit" variant="default" size="sm" disabled={isLoading}>
                      {isLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <User className="h-3.5 w-3.5" />
                      )}
                      <span>Look Up</span>
                    </Button>
                  </div>
                </label>

                <p className="rounded-md border border-[#2b303a] bg-[#14171c] px-2.5 py-2 text-[11px] leading-relaxed text-[#8f98a6]">
                  Queries Mojang&apos;s public Java profile endpoints directly from your browser.
                  Note that Mojang&apos;s profile API may restrict cross-origin (CORS) requests in
                  some browsers; if blocked, use Upload PNG or a direct texture URL.
                </p>
              </form>
            )}

            {/* Tab 3: Direct Skin URL */}
            {activeTab === 'url' && (
              <form
                id="import-panel-url"
                role="tabpanel"
                aria-labelledby="import-tab-url"
                onSubmit={handleUrlImport}
                className="space-y-3"
              >
                <label className="flex flex-col gap-1.5 text-[11px] text-[#8f98a6]">
                  Direct Skin PNG URL
                  <div className="flex gap-2">
                    <input
                      type="url"
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                      placeholder="https://textures.minecraft.net/texture/..."
                      autoComplete="off"
                      spellCheck={false}
                      disabled={isLoading}
                      className="h-8 min-w-0 flex-1 rounded-md border border-[#2b303a] bg-[#121417] px-2.5 font-[var(--font-mono)] text-[11px] text-[#e8ecf2] placeholder:text-[#5c6675] focus:border-[#84cc16] focus:outline-none disabled:opacity-60"
                    />
                    <Button type="submit" variant="default" size="sm" disabled={isLoading}>
                      {isLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Globe className="h-3.5 w-3.5" />
                      )}
                      <span>Fetch PNG</span>
                    </Button>
                  </div>
                </label>

                <p className="rounded-md border border-[#2b303a] bg-[#14171c] px-2.5 py-2 text-[11px] leading-relaxed text-[#8f98a6]">
                  Must point directly to a CORS-enabled 64×64 or 64×32 PNG file (for example, a
                  Mojang <span className="font-[var(--font-mono)] text-[#c5ccd7]">textures.minecraft.net</span>{' '}
                  link).
                </p>
              </form>
            )}

            {/* In-Flight Network / File Progress Indicator */}
            {isLoading && (
              <div
                role="status"
                aria-live="polite"
                className="flex items-center justify-between gap-2 rounded-md border border-[#2b303a] bg-[#14171c] px-3 py-2 text-xs text-[#c5ccd7]"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#a3e635]" />
                  <span className="truncate">{loadingLabel || 'Importing skin…'}</span>
                </div>
                <Button type="button" variant="ghost" size="sm" onClick={abortInFlight}>
                  Cancel Request
                </Button>
              </div>
            )}

            {/* Clear Error Banner */}
            {errorMessage && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-[#ef4444]/40 bg-[#2a1717] px-3 py-2.5 text-[11px] leading-relaxed text-[#fca5a5]"
              >
                <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#ef4444]" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-[#2b303a]">
              <Button type="button" variant="secondary" size="sm" onClick={handleCancelModal}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          /* Confirmation Preview Stage */
          <div className="min-w-0 space-y-3.5 pt-1">
            {/* Source Header */}
            <div className="flex min-w-0 items-center justify-between gap-2 overflow-hidden rounded-md border border-[#2b303a] bg-[#14171c] px-2.5 py-2">
              <div className="min-w-0 flex-1 overflow-hidden">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#a3e635]">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{preview.sourceLabel}</span>
                </div>
                {preview.sourceDetail && (
                  <p className="block truncate pl-5 font-[var(--font-mono)] text-[10px] text-[#7c8796]">
                    {preview.sourceDetail}
                  </p>
                )}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setPreview(null);
                  setErrorMessage(null);
                }}
                className="shrink-0"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Change Source</span>
              </Button>
            </div>

            {/* Dual Pixel-Crisp Canvases */}
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col items-center justify-center gap-1.5 rounded-md border border-[#2b303a] checkerboard-dark p-3">
                <canvas
                  ref={frontCanvasRef}
                  width={64}
                  height={128}
                  aria-label="Character front preview"
                  className="h-32 w-16 pixelated"
                />
                <span className="text-[10px] font-medium uppercase tracking-wider text-[#98a2b1]">
                  Front Preview ({selectedModel})
                </span>
              </div>

              <div className="flex flex-col items-center justify-center gap-1.5 rounded-md border border-[#2b303a] checkerboard-dark p-3">
                <canvas
                  ref={sheetCanvasRef}
                  width={128}
                  height={preview.format === '64x32' ? 64 : 128}
                  aria-label="Raw skin texture preview"
                  className={cn(
                    'w-32 pixelated border border-[#2b303a]/70',
                    preview.format === '64x32' ? 'h-16' : 'h-32',
                  )}
                />
                <span className="font-[var(--font-mono)] text-[10px] text-[#98a2b1]">
                  {preview.width}×{preview.height} PNG
                </span>
              </div>
            </div>

            {/* Metadata & Editable Skin Name / Model Selection */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-[11px] text-[#8f98a6]">
                Skin Name
                <input
                  type="text"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  aria-label="Imported skin name"
                  className="h-8 rounded-md border border-[#2b303a] bg-[#121417] px-2.5 text-xs text-[#e8ecf2] focus:border-[#84cc16] focus:outline-none"
                />
              </label>

              <div className="flex flex-col gap-1 text-[11px] text-[#8f98a6]">
                <span>Character Model</span>
                <div className="grid grid-cols-2 gap-1 rounded-md border border-[#2b303a] bg-[#121417] p-0.5">
                  {([
                    { id: 'classic', label: 'Classic (4px)' },
                    { id: 'slim', label: 'Slim (3px)' },
                  ] as const).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSelectedModel(opt.id)}
                      aria-pressed={selectedModel === opt.id}
                      className={cn(
                        'h-7 rounded-[4px] text-[11px] font-medium transition-colors',
                        selectedModel === opt.id
                          ? 'bg-[#262c36] text-[#a3e635]'
                          : 'text-[#8f98a6] hover:text-[#e8ecf2]',
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Model Confidence / Format Note */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="font-[var(--font-mono)] text-[#8f98a6]">
                Format:{' '}
                <strong className="text-[#e8ecf2]">
                  {preview.format === '64x64' ? '64×64 Modern' : '64×32 Legacy'}
                </strong>
              </span>
              <span
                className={cn(
                  'text-[11px]',
                  preview.modelConfidence === 'ambiguous' ? 'text-[#fbbf24]' : 'text-[#8f98a6]',
                )}
              >
                {preview.modelConfidence === 'metadata' &&
                  `Profile metadata specifies ${preview.detectedModel === 'slim' ? 'Slim' : 'Classic'}.`}
                {preview.modelConfidence === 'heuristic' &&
                  `Auto-detected as ${preview.detectedModel === 'slim' ? 'Slim' : 'Classic'}.`}
                {preview.modelConfidence === 'ambiguous' &&
                  'Model uncertain — please verify Classic or Slim.'}
              </span>
            </div>

            {/* Unsaved Changes Warning */}
            {hasUnsavedChanges && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-[#f59e0b]/40 bg-[#2b2112] px-3 py-2 text-[11px] leading-relaxed text-[#fde68a]"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#f59e0b]" />
                <span>
                  You have unsaved edits on{' '}
                  <strong className="font-semibold">
                    &ldquo;{currentSkinName || 'Untitled Skin'}&rdquo;
                  </strong>
                  . Importing will replace the current skin buffers and clear undo history.
                </span>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-[#2b303a]">
              <Button type="button" variant="secondary" size="sm" onClick={handleCancelModal}>
                Cancel
              </Button>
              <Button type="button" variant="default" size="sm" onClick={handleConfirmImport}>
                Import Skin
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
