import { useEffect } from 'react';
import { useEditorStore } from '../stores/editorStore';
import { useSkinStore } from '../stores/skinStore';
import { useToolStore } from '../stores/toolStore';
import { isToolSupportedIn3D } from '../engine/workspaceTools';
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
};

export function useKeyboardShortcuts({ onImport, onExport, onSaveProject }: ShortcutHandlers) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          useSkinStore.getState().redo();
        } else {
          useSkinStore.getState().undo();
        }
        return;
      }

      if (mod && key === 'y') {
        e.preventDefault();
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

      if (mod) return;

      const toolStore = useToolStore.getState();
      const editorStore = useEditorStore.getState();
      if (
        editorStore.showNewSkinDialog ||
        editorStore.showImportDialog ||
        editorStore.showExportDialog
      ) {
        return;
      }

      const targetPane =
        editorStore.layout === '2d'
          ? '2d'
          : editorStore.layout === '3d'
            ? '3d'
            : editorStore.activePane;

      const mappedTool = KEY_TO_TOOL[key];
      if (mappedTool) {
        if (targetPane === '3d') {
          if (isToolSupportedIn3D(mappedTool)) {
            toolStore.setTool3d(mappedTool);
            editorStore.setInteractionMode('paint');
          }
        } else {
          editorStore.setMode2d('tool');
          toolStore.setTool2d(mappedTool);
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
        case 'escape':
          toolStore.setSelection(null);
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onImport, onExport, onSaveProject]);
}
