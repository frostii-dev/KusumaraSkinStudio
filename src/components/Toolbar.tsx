import React from 'react';
import {
  Box,
  Download,
  FilePlus2,
  FolderOpen,
  Grid2x2,
  Redo2,
  SplitSquareHorizontal,
  Undo2,
} from 'lucide-react';
import { Button } from './ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';
import { useSkinStore } from '../stores/skinStore';
import { useEditorStore } from '../stores/editorStore';
import type { WorkspaceLayout } from '../types/skin';
import { cn } from '../lib/utils';

interface ToolbarProps {
  onImportClick: () => void;
}

export const Toolbar: React.FC<ToolbarProps> = ({ onImportClick }) => {
  const skinName = useSkinStore((s) => s.skinName);
  const setSkinName = useSkinStore((s) => s.setSkinName);
  const undoCount = useSkinStore((s) => s.undoCount);
  const redoCount = useSkinStore((s) => s.redoCount);
  const undo = useSkinStore((s) => s.undo);
  const redo = useSkinStore((s) => s.redo);

  const layout = useEditorStore((s) => s.layout);
  const setLayout = useEditorStore((s) => s.setLayout);
  const setShowNewSkinDialog = useEditorStore((s) => s.setShowNewSkinDialog);
  const setShowExportDialog = useEditorStore((s) => s.setShowExportDialog);

  const layouts: Array<{ id: WorkspaceLayout; label: string; icon: React.ReactNode }> = [
    { id: 'split', label: 'Split', icon: <SplitSquareHorizontal className="h-3.5 w-3.5" /> },
    { id: '3d', label: '3D', icon: <Box className="h-3.5 w-3.5" /> },
    { id: '2d', label: '2D', icon: <Grid2x2 className="h-3.5 w-3.5" /> },
  ];

  return (
    <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-[#2b303a] bg-[#16191e] px-3 overflow-x-auto">
      {/* Left: Brand, Skin Name & File / History Actions */}
      <div className="flex items-center gap-2 shrink-0">
        <div className="flex items-center gap-2 pr-2 border-r border-[#2b303a]">
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <rect x="2" y="2" width="20" height="20" rx="3" fill="#21252c" stroke="#84cc16" strokeWidth="1.5" />
            <rect x="5" y="5" width="6" height="6" fill="#84cc16" />
            <rect x="13" y="5" width="6" height="6" fill="#4d7c0f" />
            <rect x="5" y="13" width="6" height="6" fill="#365314" />
            <rect x="13" y="13" width="6" height="6" fill="#a3e635" />
          </svg>
          <span className="font-[var(--font-display)] text-sm font-semibold tracking-tight text-[#e8ecf2] whitespace-nowrap">
            Skin Studio
          </span>
        </div>

        <input
          type="text"
          value={skinName}
          onChange={(e) => setSkinName(e.target.value)}
          aria-label="Skin name"
          className="hidden sm:block h-7 w-32 rounded-md border border-transparent bg-transparent px-2 text-xs font-medium text-[#c5ccd7] transition-colors hover:border-[#2b303a] hover:bg-[#1e2228] focus:border-[#84cc16] focus:bg-[#1e2228] focus:text-[#e8ecf2] focus:outline-none truncate"
        />

        <div className="flex items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowNewSkinDialog(true)}
                aria-label="New skin"
              >
                <FilePlus2 className="h-3.5 w-3.5" />
                <span className="hidden md:inline">New</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>New blank skin</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                onClick={onImportClick}
                aria-label="Import skin"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Import</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>Import Skin (Ctrl+O)</TooltipContent>
          </Tooltip>

          <div className="mx-1 h-4 w-px bg-[#2b303a]" role="separator" />

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="iconSm"
                onClick={() => undo()}
                disabled={undoCount === 0}
                aria-label="Undo"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Undo (Ctrl+Z)</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="iconSm"
                onClick={() => redo()}
                disabled={redoCount === 0}
                aria-label="Redo"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Redo (Ctrl+Y)</TooltipContent>
          </Tooltip>
        </div>
      </div>

      {/* Center: Workspace Layout Switcher */}
      <div
        role="group"
        aria-label="Workspace layout"
        className="flex items-center rounded-md border border-[#2b303a] bg-[#121417] p-0.5 shrink-0"
      >
        {layouts.map((item) => (
          <button
            key={item.id}
            type="button"
            data-layout-button={item.id}
            onClick={() => setLayout(item.id)}
            aria-pressed={layout === item.id}
            className={cn(
              'flex h-6 items-center gap-1 rounded-[4px] px-2 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0',
              layout === item.id
                ? 'bg-[#262c36] text-[#a3e635]'
                : 'text-[#8f98a6] hover:text-[#e8ecf2]',
            )}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
      </div>

      {/* Right: Export */}
      <div className="flex items-center shrink-0">
        <Button
          variant="default"
          size="sm"
          onClick={() => setShowExportDialog(true)}
          aria-label="Export skin PNG"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Export</span>
        </Button>
      </div>
    </header>
  );
};
