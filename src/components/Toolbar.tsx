import React, { useRef, useState } from 'react';
import {
  Box,
  ChevronDown,
  Clock,
  Download,
  FilePlus2,
  FolderOpen,
  Grid2x2,
  HelpCircle,
  ImagePlus,
  Info,
  Layers,
  Redo2,
  Save,
  SplitSquareHorizontal,
  Undo2,
  XSquare,
} from 'lucide-react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { SegmentedButton, SegmentedGroup } from './ui/segmented';
import { Tooltip, TooltipContent, TooltipLabel, TooltipTrigger } from './ui/tooltip';
import { BrandLogo } from './BrandLogo';
import { AboutDialog } from './AboutDialog';
import { HelpDialog } from './HelpDialog';
import { useSkinStore } from '../stores/skinStore';
import { useToolStore } from '../stores/toolStore';
import { useEditorStore } from '../stores/editorStore';
import { openContextMenuFromEvent } from '../stores/contextMenuStore';
import { cancelSelectionTransform } from '../engine/selectionWorkflow';
import { buildToolbarContextMenu } from '../engine/contextMenuBuilders';
import { shouldAllowNativeContextMenu } from '../engine/contextMenuRegistry';
import type { WorkspaceLayout } from '../types/skin';
import { cn } from '../lib/utils';

interface ToolbarProps {
  onImportClick: () => void;
  onNewProjectClick: () => void;
  onSaveProject: () => void;
  onSaveProjectAs: () => void;
  onOpenProjectFile: (file: File) => void;
  onRecentProjectsClick: () => void;
}

const LAYOUT_ITEMS: Array<{
  id: WorkspaceLayout;
  label: string;
  description: string;
  icon: React.ReactNode;
}> = [
  {
    id: 'split',
    label: 'Split',
    description: 'Side-by-side 3D and 2D panes',
    icon: <SplitSquareHorizontal className="h-3.5 w-3.5" />,
  },
  {
    id: '3d',
    label: '3D',
    description: 'Full-width 3D character preview',
    icon: <Box className="h-3.5 w-3.5" />,
  },
  {
    id: '2d',
    label: '2D',
    description: 'Full-width 2D texture editor',
    icon: <Grid2x2 className="h-3.5 w-3.5" />,
  },
];

export const Toolbar: React.FC<ToolbarProps> = ({
  onImportClick,
  onNewProjectClick,
  onSaveProject,
  onSaveProjectAs,
  onOpenProjectFile,
  onRecentProjectsClick,
}) => {
  const [fileMenuOpen, setFileMenuOpen] = useState(false);
  const [utilMenuOpen, setUtilMenuOpen] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const projectFileInputRef = useRef<HTMLInputElement>(null);

  const skinName = useSkinStore((s) => s.skinName);
  const hasUnsavedChanges = useSkinStore((s) => s.hasUnsavedChanges);
  const setSkinName = useSkinStore((s) => s.setSkinName);
  const undoCount = useSkinStore((s) => s.undoCount);
  const redoCount = useSkinStore((s) => s.redoCount);
  const lastHistoryLabel = useSkinStore((s) => s.lastHistoryLabel);
  const undo = useSkinStore((s) => s.undo);
  const redo = useSkinStore((s) => s.redo);

  const selection = useToolStore((s) => s.selection);
  const setSelection = useToolStore((s) => s.setSelection);

  const layout = useEditorStore((s) => s.layout);
  const setLayout = useEditorStore((s) => s.setLayout);
  const showLayerPanel = useEditorStore((s) => s.showLayerPanel);
  const toggleLayerPanel = useEditorStore((s) => s.toggleLayerPanel);
  const setShowExportDialog = useEditorStore((s) => s.setShowExportDialog);
  const showToast = useEditorStore((s) => s.showToast);

  const handleProjectInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    onOpenProjectFile(file);
  };

  const handleClearSelection = () => {
    if (useToolStore.getState().transformSession) {
      cancelSelectionTransform();
    }
    setSelection(null);
    showToast('Selection cleared', 'neutral');
  };

  const handleToolbarContextMenu = (e: React.MouseEvent<HTMLElement>) => {
    if (shouldAllowNativeContextMenu(e.target)) return;
    setFileMenuOpen(false);
    setUtilMenuOpen(false);
    openContextMenuFromEvent(e, 'toolbar-top', () =>
      buildToolbarContextMenu({
        kind: 'top',
        canUndo: undoCount > 0,
        canRedo: redoCount > 0,
        layout,
        showLayerPanel,
        onUndo: () => undo(),
        onRedo: () => redo(),
        onSaveProject,
        onImportSkin: onImportClick,
        onExportPng: () => setShowExportDialog(true),
        onSetLayout: setLayout,
        onToggleLayersPanel: toggleLayerPanel,
      }),
    );
  };

  return (
    <header
      data-testid="top-toolbar"
      onContextMenu={handleToolbarContextMenu}
      className="relative flex h-11 shrink-0 items-center justify-between gap-2 overflow-x-auto border-b border-[#2b303a] bg-[#16191e] px-2.5 [scrollbar-width:none] lg:px-3 lg:overflow-visible [&::-webkit-scrollbar]:hidden"
    >
      <input
        ref={projectFileInputRef}
        type="file"
        accept=".kssp,.kusumara,application/zip,application/json"
        onChange={handleProjectInputChange}
        className="hidden"
        aria-label="Open Kusumara project file"
      />

      {/* GROUP 1: Application Identity, Project Name, File Menu & History */}
      <div className="flex min-w-0 items-center gap-1.5">
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => setShowAbout(true)}
              aria-label="About Kusumara Skin Studio"
              className="flex shrink-0 items-center rounded-none border border-transparent px-1 py-0.5 transition-colors hover:border-[#2b303a] hover:bg-[#1f242c] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#84cc16]"
            >
              <BrandLogo variant="responsive" size={22} />
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom" align="start">
            <TooltipLabel label="Kusumara Skin Studio" description="About application" />
          </TooltipContent>
        </Tooltip>

        <div className="hidden sm:flex min-w-0 items-center gap-1 pr-1.5 border-r border-[#262c36]">
          <Input
            type="text"
            size="sm"
            value={skinName}
            onChange={(e) => setSkinName(e.target.value)}
            aria-label="Project name"
            className="w-24 md:w-32 lg:w-36 border-transparent bg-transparent px-2 font-medium text-[#d5dce6] hover:border-[#2b303a] hover:bg-[#1c2026] focus-visible:bg-[#121417] focus-visible:text-[#f0f4f8] truncate"
          />
          {hasUnsavedChanges && (
            <Tooltip>
              <TooltipTrigger asChild>
                <span
                  aria-label="Unsaved changes"
                  className="h-2 w-2 shrink-0 rounded-none border border-[#0f1606] bg-[#a3e635]"
                />
              </TooltipTrigger>
              <TooltipContent side="bottom">
                <TooltipLabel label="Unsaved changes" description="Save project with Ctrl+S" />
              </TooltipContent>
            </Tooltip>
          )}
        </div>

        {/* File Menu (always holds full document actions across all desktop widths) */}
        <Popover open={fileMenuOpen} onOpenChange={setFileMenuOpen}>
          <Tooltip>
            <TooltipTrigger asChild>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  data-testid="toolbar-file-menu-btn"
                  aria-label="File menu"
                  aria-expanded={fileMenuOpen}
                  className={cn(
                    'flex h-7 shrink-0 items-center gap-1 rounded-none border px-2 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#84cc16]',
                    fileMenuOpen
                      ? 'border-[#84cc16]/75 bg-[#1c2418] text-[#bef264]'
                      : 'border-[#2b303a] bg-[#121417] text-[#c5ccd7] hover:border-[#3e4654] hover:bg-[#222730] hover:text-[#f0f4f8]',
                  )}
                >
                  <span>File</span>
                  <ChevronDown className="h-3 w-3 text-[#7c8796]" />
                </button>
              </PopoverTrigger>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              <TooltipLabel label="File Menu" description="New, open, save, import & export" />
            </TooltipContent>
          </Tooltip>
          <PopoverContent align="start" sideOffset={6} className="w-60 p-1">
            <button
              type="button"
              onClick={() => {
                setFileMenuOpen(false);
                onNewProjectClick();
              }}
              className="studio-menu-item"
            >
              <span className="flex items-center gap-2">
                <FilePlus2 className="h-3.5 w-3.5 text-[#8f98a6]" />
                <span>New Project…</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setFileMenuOpen(false);
                projectFileInputRef.current?.click();
              }}
              className="studio-menu-item"
            >
              <span className="flex items-center gap-2">
                <FolderOpen className="h-3.5 w-3.5 text-[#8f98a6]" />
                <span>Open Project (.kssp)…</span>
              </span>
            </button>
            <button
              type="button"
              data-testid="toolbar-recent-projects-btn"
              onClick={() => {
                setFileMenuOpen(false);
                onRecentProjectsClick();
              }}
              className="studio-menu-item"
            >
              <span className="flex items-center gap-2">
                <Clock className="h-3.5 w-3.5 text-[#8f98a6]" />
                <span>Recent Projects…</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setFileMenuOpen(false);
                onSaveProject();
              }}
              className="studio-menu-item"
            >
              <span className="flex items-center gap-2">
                <Save className="h-3.5 w-3.5 text-[#8f98a6]" />
                <span>Save Project (.kssp)</span>
              </span>
              <kbd className="font-[var(--font-mono)] text-[9px] text-[#6d7787]">Ctrl+S</kbd>
            </button>
            <button
              type="button"
              onClick={() => {
                setFileMenuOpen(false);
                onSaveProjectAs();
              }}
              className="studio-menu-item"
            >
              <span className="flex items-center gap-2">
                <Save className="h-3.5 w-3.5 text-[#8f98a6]" />
                <span>Save Project As…</span>
              </span>
            </button>
            <div className="my-1 h-px bg-[#262b34]" />
            <button
              type="button"
              onClick={() => {
                setFileMenuOpen(false);
                onImportClick();
              }}
              className="studio-menu-item"
            >
              <span className="flex items-center gap-2">
                <ImagePlus className="h-3.5 w-3.5 text-[#8f98a6]" />
                <span>Import Skin / Layer…</span>
              </span>
              <kbd className="font-[var(--font-mono)] text-[9px] text-[#6d7787]">Ctrl+O</kbd>
            </button>
            <div className="my-1 h-px bg-[#262b34]" />
            <button
              type="button"
              onClick={() => {
                setFileMenuOpen(false);
                setShowExportDialog(true);
              }}
              className="studio-menu-item studio-menu-item-accent"
            >
              <span className="flex items-center gap-2">
                <Download className="h-3.5 w-3.5 text-[#a3e635]" />
                <span>Export Minecraft PNG…</span>
              </span>
              <kbd className="font-[var(--font-mono)] text-[9px] text-[#7c9c56]">⇧Ctrl+S</kbd>
            </button>
          </PopoverContent>
        </Popover>

        {/* Quick Save & Import shortcuts (collapse cleanly into File menu on compact screens) */}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="iconSm"
              onClick={onSaveProject}
              aria-label="Save project"
              className="hidden md:inline-flex"
            >
              <Save className="h-3.5 w-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            <TooltipLabel
              label="Save Project"
              shortcut="Ctrl+S"
              description="Lossless .kssp archive"
            />
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              onClick={onImportClick}
              aria-label="Import skin"
              className="hidden lg:inline-flex"
            >
              <ImagePlus className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">Import</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            <TooltipLabel
              label="Import Skin"
              shortcut="Ctrl+O"
              description="PNG file, username, or URL"
            />
          </TooltipContent>
        </Tooltip>

        <div className="mx-0.5 h-4 w-px bg-[#262c36] shrink-0" role="separator" />

        {/* GROUP 2: Document Editing History & Selection */}
        <div className="flex items-center gap-0.5 shrink-0" role="group" aria-label="Editing actions">
          <Tooltip>
            <TooltipTrigger asChild>
              <span
                className="inline-flex"
                tabIndex={undoCount === 0 ? 0 : undefined}
              >
                <Button
                  variant="ghost"
                  size="iconSm"
                  onClick={() => undo()}
                  disabled={undoCount === 0}
                  aria-label="Undo"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                </Button>
              </span>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              <TooltipLabel
                label={lastHistoryLabel ? `Undo: ${lastHistoryLabel}` : 'Undo'}
                shortcut="Ctrl+Z"
                description={undoCount === 0 ? 'Nothing to undo' : undefined}
              />
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <span
                className="inline-flex"
                tabIndex={redoCount === 0 ? 0 : undefined}
              >
                <Button
                  variant="ghost"
                  size="iconSm"
                  onClick={() => redo()}
                  disabled={redoCount === 0}
                  aria-label="Redo"
                >
                  <Redo2 className="h-3.5 w-3.5" />
                </Button>
              </span>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              <TooltipLabel
                label="Redo"
                shortcut="Ctrl+Y"
                description={redoCount === 0 ? 'Nothing to redo' : undefined}
              />
            </TooltipContent>
          </Tooltip>

          {selection && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="iconSm"
                  onClick={handleClearSelection}
                  aria-label="Clear selection"
                  data-testid="toolbar-clear-selection-btn"
                  className="text-[#a3e635] hover:bg-[#1f2918] hover:text-[#bef264]"
                >
                  <XSquare className="h-3.5 w-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                <TooltipLabel label="Clear Selection" shortcut="Esc" />
              </TooltipContent>
            </Tooltip>
          )}
        </div>
      </div>

      {/* GROUP 3: Workspace Controls (Layout Switcher + Layer Panel Toggle) */}
      <div className="flex shrink-0 items-center gap-1.5">
        <SegmentedGroup role="group" aria-label="Workspace layout">
          {LAYOUT_ITEMS.map((item) => {
            const active = layout === item.id;
            return (
              <Tooltip key={item.id}>
                <TooltipTrigger asChild>
                  <SegmentedButton
                    size="sm"
                    selected={active}
                    data-layout-button={item.id}
                    onClick={() => setLayout(item.id)}
                    aria-pressed={active}
                  >
                    {item.icon}
                    <span className="hidden md:inline">{item.label}</span>
                  </SegmentedButton>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  <TooltipLabel label={`${item.label} View`} description={item.description} />
                </TooltipContent>
              </Tooltip>
            );
          })}
        </SegmentedGroup>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant={showLayerPanel ? 'toolActive' : 'outline'}
              size="sm"
              onClick={toggleLayerPanel}
              aria-label="Toggle layers panel"
              aria-pressed={showLayerPanel}
              data-testid="toggle-layers-panel-btn"
              className="px-2"
            >
              <Layers className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">Layers</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            <TooltipLabel
              label="Layers Panel"
              description={showLayerPanel ? 'Hide layers panel' : 'Show layers panel'}
            />
          </TooltipContent>
        </Tooltip>
      </div>

      {/* GROUP 4: Utilities & Primary Export Action */}
      <div className="flex shrink-0 items-center gap-1.5">
        <Popover open={utilMenuOpen} onOpenChange={setUtilMenuOpen}>
          <Tooltip open={utilMenuOpen ? false : undefined}>
            <TooltipTrigger asChild>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  aria-label="Help and about"
                  data-testid="toolbar-help-btn"
                  className={cn(
                    'flex h-7 w-7 items-center justify-center rounded-none border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#84cc16]',
                    utilMenuOpen
                      ? 'border-[#84cc16]/75 bg-[#1c2418] text-[#bef264]'
                      : 'border-[#2b303a] bg-[#121417] text-[#8f98a6] hover:border-[#3e4654] hover:bg-[#222730] hover:text-[#e8ecf2]',
                  )}
                >
                  <HelpCircle className="h-3.5 w-3.5" />
                </button>
              </PopoverTrigger>
            </TooltipTrigger>
            <TooltipContent side="bottom" align="end">
              <TooltipLabel label="Help & About" />
            </TooltipContent>
          </Tooltip>
          <PopoverContent align="end" sideOffset={6} className="w-48 p-1">
            <button
              type="button"
              onClick={() => {
                setUtilMenuOpen(false);
                setShowHelp(true);
              }}
              className="studio-menu-item justify-start"
            >
              <HelpCircle className="h-3.5 w-3.5 text-[#8f98a6]" />
              <span>Keyboard Shortcuts</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setUtilMenuOpen(false);
                setShowAbout(true);
              }}
              className="studio-menu-item justify-start"
            >
              <Info className="h-3.5 w-3.5 text-[#8f98a6]" />
              <span>About Kusumara</span>
            </button>
          </PopoverContent>
        </Popover>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="default"
              size="sm"
              onClick={() => setShowExportDialog(true)}
              aria-label="Export skin PNG"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Export PNG</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" align="end">
            <TooltipLabel
              label="Export Minecraft PNG"
              shortcut="Ctrl+Shift+S"
              description="Flattens visible layers"
            />
          </TooltipContent>
        </Tooltip>
      </div>

      <HelpDialog open={showHelp} onOpenChange={setShowHelp} />
      <AboutDialog open={showAbout} onOpenChange={setShowAbout} />
    </header>
  );
};
