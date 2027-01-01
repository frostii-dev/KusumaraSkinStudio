import React from 'react';
import {
  Activity,
  Box,
  BoxSelect,
  Camera,
  Check,
  ClipboardCopy,
  ClipboardPaste,
  Contrast,
  Copy,
  Download,
  Eraser,
  Eye,
  EyeOff,
  FlipHorizontal2,
  FlipVertical2,
  FolderOpen,
  Focus,
  Frame,
  Grid3x3,
  Hand,
  ImagePlus,
  Layers,
  Lock,
  Maximize2,
  Merge,
  MoveDown,
  MoveUp,
  PaintBucket,
  Palette,
  Pause,
  PencilLine,
  Pipette,
  Play,
  Redo2,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Save,
  Scaling,
  Scan,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  SplitSquareHorizontal,
  SunMedium,
  Tag,
  Trash2,
  Undo2,
  Unlock,
  Users,
  Wrench,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  activateContextMenuItem,
  type ContextMenuIconId,
  type ContextMenuNode,
} from '../engine/contextMenuRegistry';
import { useContextMenuStore } from '../stores/contextMenuStore';
import {
  ContextMenuAnchorTrigger,
  ContextMenuCheckIcon,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuRoot,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from './ui/context-menu';

function renderIcon(icon?: ContextMenuIconId, tone?: 'default' | 'accent' | 'destructive') {
  if (!icon) return <span className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  const cls =
    tone === 'destructive'
      ? 'h-3.5 w-3.5 shrink-0 text-[#f87171]'
      : tone === 'accent'
        ? 'h-3.5 w-3.5 shrink-0 text-[#a3e635]'
        : 'h-3.5 w-3.5 shrink-0 text-[#8f98a6]';

  switch (icon) {
    case 'cut':
      return <Scissors className={cls} />;
    case 'copy':
      return <ClipboardCopy className={cls} />;
    case 'paste':
      return <ClipboardPaste className={cls} />;
    case 'delete':
      return <Trash2 className={cls} />;
    case 'selectAll':
      return <BoxSelect className={cls} />;
    case 'deselect':
      return <X className={cls} />;
    case 'uvFace':
      return <Frame className={cls} />;
    case 'fill':
      return <PaintBucket className={cls} />;
    case 'mask':
      return <Scan className={cls} />;
    case 'maskEdit':
      return <PencilLine className={cls} />;
    case 'maskView':
      return <Eye className={cls} />;
    case 'maskToggle':
      return <Contrast className={cls} />;
    case 'maskInvert':
      return <RefreshCw className={cls} />;
    case 'maskWhite':
      return <span className="h-3 w-3 shrink-0 border border-[#64748b] bg-[#f8fafc]" />;
    case 'maskBlack':
      return <span className="h-3 w-3 shrink-0 border border-[#64748b] bg-[#0b0d10]" />;
    case 'transform':
      return <Scaling className={cls} />;
    case 'flipH':
      return <FlipHorizontal2 className={cls} />;
    case 'flipV':
      return <FlipVertical2 className={cls} />;
    case 'rotateCw':
      return <RotateCw className={cls} />;
    case 'rotateCcw':
      return <RotateCcw className={cls} />;
    case 'check':
      return <Check className={cls} />;
    case 'close':
      return <X className={cls} />;
    case 'eyedropper':
      return <Pipette className={cls} />;
    case 'undo':
      return <Undo2 className={cls} />;
    case 'redo':
      return <Redo2 className={cls} />;
    case 'view':
      return <Eye className={cls} />;
    case 'fit':
      return <Maximize2 className={cls} />;
    case 'pan':
      return <Hand className={cls} />;
    case 'zoomIn':
      return <ZoomIn className={cls} />;
    case 'zoomOut':
      return <ZoomOut className={cls} />;
    case 'grid':
      return <Grid3x3 className={cls} />;
    case 'frame':
      return <Frame className={cls} />;
    case 'tag':
      return <Tag className={cls} />;
    case 'camera':
      return <Camera className={cls} />;
    case 'sun':
      return <SunMedium className={cls} />;
    case 'backdrop':
      return <Layers className={cls} />;
    case 'model':
      return <Box className={cls} />;
    case 'spin':
      return <RotateCw className={cls} />;
    case 'activity':
      return <Activity className={cls} />;
    case 'play':
      return <Play className={cls} />;
    case 'pause':
      return <Pause className={cls} />;
    case 'parts':
      return <Users className={cls} />;
    case 'layerAdd':
      return <Layers className={cls} />;
    case 'adjustment':
      return <Contrast className={cls} />;
    case 'layerSettings':
      return <SlidersHorizontal className={cls} />;
    case 'rename':
      return <PencilLine className={cls} />;
    case 'duplicate':
      return <Copy className={cls} />;
    case 'eye':
      return <Eye className={cls} />;
    case 'eyeOff':
      return <EyeOff className={cls} />;
    case 'lock':
      return <Lock className={cls} />;
    case 'unlock':
      return <Unlock className={cls} />;
    case 'isolate':
      return <Focus className={cls} />;
    case 'moveUp':
      return <MoveUp className={cls} />;
    case 'moveDown':
      return <MoveDown className={cls} />;
    case 'merge':
      return <Merge className={cls} />;
    case 'eraser':
      return <Eraser className={cls} />;
    case 'sliders':
      return <SlidersHorizontal className={cls} />;
    case 'imagePlus':
      return <ImagePlus className={cls} />;
    case 'reset':
      return <RotateCcw className={cls} />;
    case 'mirror':
      return <FlipHorizontal2 className={cls} />;
    case 'tool':
      return <Wrench className={cls} />;
    case 'palette':
      return <Palette className={cls} />;
    case 'swap':
      return <RefreshCw className={cls} />;
    case 'save':
      return <Save className={cls} />;
    case 'folderOpen':
      return <FolderOpen className={cls} />;
    case 'download':
      return <Download className={cls} />;
    case 'layout':
      return <SplitSquareHorizontal className={cls} />;
    case 'sparkles':
      return <Sparkles className={cls} />;
  }
}

const ContextMenuNodes: React.FC<{
  nodes: ContextMenuNode[];
  onClose: () => void;
}> = ({ nodes, onClose }) => (
  <>
    {nodes.map((node) => {
      if (node.kind === 'separator') {
        return <ContextMenuSeparator key={node.id} />;
      }

      if (node.kind === 'label') {
        return <ContextMenuLabel key={node.id}>{node.label}</ContextMenuLabel>;
      }

      if (node.kind === 'submenu') {
        return (
          <ContextMenuSub key={node.id}>
            <ContextMenuSubTrigger
              disabled={node.disabled}
              data-testid={node.testId ?? `ctx-sub-${node.id}`}
            >
              <span className="flex min-w-0 items-center gap-2">
                {renderIcon(node.icon)}
                <span className="truncate">{node.label}</span>
              </span>
            </ContextMenuSubTrigger>
            <ContextMenuSubContent>
              <ContextMenuNodes nodes={node.items} onClose={onClose} />
            </ContextMenuSubContent>
          </ContextMenuSub>
        );
      }

      return (
        <ContextMenuItem
          key={node.id}
          disabled={node.disabled}
          tone={node.tone}
          checked={node.checked}
          data-testid={node.testId ?? `ctx-item-${node.id}`}
          onSelect={() => {
            if (activateContextMenuItem(node)) {
              onClose();
            }
          }}
        >
          <span className="flex min-w-0 items-center gap-2">
            {node.colorSwatch ? (
              <span
                aria-hidden="true"
                className="h-3.5 w-3.5 shrink-0 rounded-none border border-[#e8ecf2]/65"
                style={{ backgroundColor: node.colorSwatch }}
              />
            ) : (
              renderIcon(node.icon, node.tone)
            )}
            <span className="truncate">{node.label}</span>
          </span>
          <span className="flex shrink-0 items-center gap-1.5">
            {node.checked && <ContextMenuCheckIcon checked />}
            {node.shortcut && <kbd className="studio-kbd">{node.shortcut}</kbd>}
          </span>
        </ContextMenuItem>
      );
    })}
  </>
);

export const StudioContextMenu: React.FC = () => {
  const session = useContextMenuStore((s) => s.session);
  const closeContextMenu = useContextMenuStore((s) => s.closeContextMenu);

  if (!session) return null;

  return (
    <ContextMenuRoot
      key={session.key}
      open
      modal={false}
      onOpenChange={(open) => {
        if (!open) closeContextMenu();
      }}
    >
      <ContextMenuAnchorTrigger asChild>
        <span
          aria-hidden="true"
          data-testid="studio-context-menu-anchor"
          className="pointer-events-none fixed z-[94] h-px w-px opacity-0"
          style={{ left: session.x, top: session.y }}
        />
      </ContextMenuAnchorTrigger>
      <ContextMenuContent
        align="start"
        side="bottom"
        sideOffset={2}
        data-testid="studio-context-menu"
        data-context-source={session.source}
        onEscapeKeyDown={() => closeContextMenu()}
        onPointerDownOutside={() => closeContextMenu()}
        onInteractOutside={() => closeContextMenu()}
      >
        <ContextMenuNodes nodes={session.items} onClose={closeContextMenu} />
      </ContextMenuContent>
    </ContextMenuRoot>
  );
};
