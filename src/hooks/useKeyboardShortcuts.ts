import { useEffect } from 'react';
import { useEditorStore } from '../stores/editorStore';
import { useSkinStore } from '../stores/skinStore';
import { useToolStore } from '../stores/toolStore';
import { isToolSupportedIn3D } from '../engine/workspaceTools';
import {
  cancelSelectionTransform,
  commitSelectionTransform,
  copyActiveSelection,
  cutActiveSelection,
  deleteActiveSelectionPixels,
  enterSelectionTransform,
  pasteFromClipboard,
  selectAllCanvas,
} from '../engine/selectionWorkflow';
import type { ToolId } from '../types/skin';

interface ShortcutHandlers {
  onImport: () => void;
  onExport: () => void;
  onSaveProject?: () => void;
}

const KEY_TO_TOOL: Record<string, ToolId> = {
  p: 'pencil',
  a: 'pixelPerfect',
  b: 'brush',
  e: 'eraser',
  u: 'blend',
  h: 'shading',
  j: 'smudge',
  c: 'clone',
  d: 'dither',
  t: 'texture',
  n: 'noise',
  k: 'gradient',
  g: 'bucket',
  w: 'replaceColor',
  f: 'selectFill',
  i: 'eyedropper',
  l: 'line',
  r: 'rectangle',
  m: 'select',
  v: 'move',
  o: 'outline',
  q: 'cluster',
  y: 'edgeHighlight',
};

const SHIFT_KEY_TO_TOOL: Record<string, ToolId> = {
  n: 'scatter',
  w: 'paletteRemap',
};

export function useKeyboardShortcuts({ onImport, onExport, onSaveProject }: ShortcutHandlers) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const canClosest = Boolean(target && typeof target.closest === 'function');
      const inEditableInput = Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable ||
            (canClosest &&
              target.closest('[role="combobox"], [role="listbox"], [role="option"], [role="menu"]'))),
      );

      // Allow Enter/Escape to commit or cancel an active Transform Bar numeric input
      if (inEditableInput) {
        const isTransformBarInput = Boolean(
          canClosest && target?.closest('[data-testid="selection-transform-bar"]'),
        );
        if (isTransformBarInput && useToolStore.getState().transformSession) {
          if (e.key === 'Enter') {
            e.preventDefault();
            commitSelectionTransform();
            (target as HTMLElement).blur();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            cancelSelectionTransform();
            (target as HTMLElement).blur();
          }
        }
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      const toolStore = useToolStore.getState();

      if (mod && key === 'z') {
        e.preventDefault();
        if (toolStore.transformSession) {
          cancelSelectionTransform();
          return;
        }
        if (e.shiftKey) {
          useSkinStore.getState().redo();
        } else {
          useSkinStore.getState().undo();
        }
        return;
      }

      if (mod && key === 'y') {
        e.preventDefault();
        if (toolStore.transformSession) {
          cancelSelectionTransform();
          return;
        }
        useSkinStore.getState().redo();
        return;
      }

      if (mod && key === 'o') {
        e.preventDefault();
        onImport();
        return;
      }

      if (mod && key === 's') {
        e.preventDefault();
        if (e.shiftKey || !onSaveProject) {
          onExport();
        } else {
          onSaveProject();
        }
        return;
      }

      if (mod && key === 'a') {
        e.preventDefault();
        selectAllCanvas();
        return;
      }

      if (mod && key === 't') {
        e.preventDefault();
        enterSelectionTransform();
        return;
      }

      if (mod && key === 'c' && (toolStore.selection || toolStore.transformSession)) {
        e.preventDefault();
        copyActiveSelection();
        return;
      }

      if (mod && key === 'x' && (toolStore.selection || toolStore.transformSession)) {
        e.preventDefault();
        cutActiveSelection();
        return;
      }

      if (mod && key === 'v' && toolStore.clipboard) {
        e.preventDefault();
        pasteFromClipboard();
        return;
      }

      if (mod) return;

      const editorStore = useEditorStore.getState();
      if (
        editorStore.showNewSkinDialog ||
        editorStore.showImportDialog ||
        editorStore.showExportDialog
      ) {
        return;
      }

      if (e.key === 'Enter' && toolStore.transformSession) {
        e.preventDefault();
        commitSelectionTransform();
        return;
      }

      if (e.key === 'Escape') {
        if (toolStore.transformSession) {
          e.preventDefault();
          cancelSelectionTransform();
          return;
        }
        if (toolStore.selection) {
          toolStore.setSelection(null);
          return;
        }
      }

      if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        (toolStore.selection || toolStore.transformSession)
      ) {
        e.preventDefault();
        deleteActiveSelectionPixels();
        return;
      }

      const targetPane =
        editorStore.layout === '2d'
          ? '2d'
          : editorStore.layout === '3d'
            ? '3d'
            : editorStore.activePane;

      const mappedTool =
        (e.shiftKey ? SHIFT_KEY_TO_TOOL[key] : undefined) ?? KEY_TO_TOOL[key];
      if (mappedTool) {
        if (targetPane === '3d') {
          if (isToolSupportedIn3D(mappedTool)) {
            if (toolStore.transformSession) {
              commitSelectionTransform();
            }
            toolStore.setTool3d(mappedTool);
            editorStore.setInteractionMode('paint');
          }
        } else {
          if (toolStore.transformSession && mappedTool !== 'move') {
            commitSelectionTransform();
          }
          editorStore.setMode2d('tool');
          toolStore.setTool2d(mappedTool);
          if (mappedTool === 'move' && useToolStore.getState().selection && !useToolStore.getState().transformSession) {
            enterSelectionTransform();
          }
        }
        return;
      }

      const paneTool = targetPane === '3d' ? toolStore.activeTool3d : toolStore.activeTool2d;

      switch (key) {
        case 'x':
          toolStore.swapColors();
          break;
        case 's':
          toolStore.toggleMirror();
          break;
        case '1':
          useSkinStore.getState().setActiveUvRegion('base');
          break;
        case '2':
          useSkinStore.getState().setActiveUvRegion('outer');
          break;
        case '[':
          toolStore.setBrushSize(
            paneTool,
            toolStore.settingsByTool[paneTool].brushSize - 1,
          );
          break;
        case ']':
          toolStore.setBrushSize(
            paneTool,
            toolStore.settingsByTool[paneTool].brushSize + 1,
          );
          break;
        case '+':
        case '=':
          e.preventDefault();
          if (targetPane === '3d') editorStore.requestZoom3d(0.84);
          else editorStore.stepZoom2d(1);
          break;
        case '-':
        case '_':
          e.preventDefault();
          if (targetPane === '3d') editorStore.requestZoom3d(1.18);
          else editorStore.stepZoom2d(-1);
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onImport, onExport, onSaveProject]);
}
