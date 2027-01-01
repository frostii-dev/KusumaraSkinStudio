export type ContextMenuActionTone = 'default' | 'accent' | 'destructive';

export type ContextMenuIconId =
  | 'cut'
  | 'copy'
  | 'paste'
  | 'delete'
  | 'selectAll'
  | 'deselect'
  | 'uvFace'
  | 'fill'
  | 'mask'
  | 'maskEdit'
  | 'maskView'
  | 'maskToggle'
  | 'maskInvert'
  | 'maskWhite'
  | 'maskBlack'
  | 'transform'
  | 'flipH'
  | 'flipV'
  | 'rotateCw'
  | 'rotateCcw'
  | 'check'
  | 'close'
  | 'eyedropper'
  | 'undo'
  | 'redo'
  | 'view'
  | 'fit'
  | 'pan'
  | 'zoomIn'
  | 'zoomOut'
  | 'grid'
  | 'frame'
  | 'tag'
  | 'camera'
  | 'sun'
  | 'backdrop'
  | 'model'
  | 'spin'
  | 'activity'
  | 'play'
  | 'pause'
  | 'parts'
  | 'layerAdd'
  | 'adjustment'
  | 'layerSettings'
  | 'rename'
  | 'duplicate'
  | 'eye'
  | 'eyeOff'
  | 'lock'
  | 'unlock'
  | 'isolate'
  | 'moveUp'
  | 'moveDown'
  | 'merge'
  | 'eraser'
  | 'sliders'
  | 'imagePlus'
  | 'reset'
  | 'mirror'
  | 'tool'
  | 'palette'
  | 'swap'
  | 'save'
  | 'folderOpen'
  | 'download'
  | 'layout'
  | 'sparkles';

export interface ContextMenuItemNode {
  kind: 'item';
  id: string;
  label: string;
  icon?: ContextMenuIconId;
  shortcut?: string;
  disabled?: boolean;
  checked?: boolean;
  tone?: ContextMenuActionTone;
  colorSwatch?: string;
  testId?: string;
  onSelect: () => void;
}

export interface ContextMenuSubmenuNode {
  kind: 'submenu';
  id: string;
  label: string;
  icon?: ContextMenuIconId;
  disabled?: boolean;
  testId?: string;
  items: ContextMenuNode[];
}

export interface ContextMenuSeparatorNode {
  kind: 'separator';
  id: string;
}

export interface ContextMenuLabelNode {
  kind: 'label';
  id: string;
  label: string;
}

export type ContextMenuNode =
  | ContextMenuItemNode
  | ContextMenuSubmenuNode
  | ContextMenuSeparatorNode
  | ContextMenuLabelNode;

const NATIVE_EDITABLE_INPUT_TYPES = new Set([
  '',
  'text',
  'number',
  'search',
  'email',
  'url',
  'tel',
  'password',
]);

interface TargetLike {
  tagName?: string;
  type?: string;
  isContentEditable?: boolean;
  nodeType?: number;
  parentElement?: TargetLike | null;
  getAttribute?: (name: string) => string | null;
  closest?: (selector: string) => TargetLike | null;
}

function asElementLike(target: unknown): TargetLike | null {
  if (!target || typeof target !== 'object') return null;
  const candidate = target as TargetLike;
  if (candidate.nodeType === 3) {
    return candidate.parentElement ?? null;
  }
  return candidate;
}

/**
 * Allows native browser right-click menus ONLY on editable text/number controls
 * (inputs, textareas, contenteditable) so copy/paste/spellcheck keep working naturally,
 * while preventing native browser menus across all custom studio surfaces.
 */
export function shouldAllowNativeContextMenu(target: unknown): boolean {
  const el = asElementLike(target);
  if (!el) return false;

  const tag = (el.tagName ?? '').toUpperCase();
  if (tag === 'TEXTAREA') return true;
  if (tag === 'INPUT') {
    const rawType = (el.type ?? el.getAttribute?.('type') ?? 'text').toLowerCase();
    return NATIVE_EDITABLE_INPUT_TYPES.has(rawType);
  }
  if (el.isContentEditable === true) return true;

  const contentEditableAttr = el.getAttribute?.('contenteditable');
  if (contentEditableAttr === '' || contentEditableAttr === 'true' || contentEditableAttr === 'plaintext-only') {
    return true;
  }

  if (typeof el.closest === 'function') {
    const editableAncestor = el.closest(
      'textarea, [contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]',
    );
    if (editableAncestor) return true;
  }

  return false;
}

/**
 * Returns true if the pointer moved beyond the drag threshold, used to distinguish
 * intentional right-drag panning/orbiting from clean right-click context menus.
 */
export function isRightDragExceeded(
  startX: number,
  startY: number,
  currentX: number,
  currentY: number,
  thresholdPx = 4,
): boolean {
  return Math.hypot(currentX - startX, currentY - startY) > thresholdPx;
}

export interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Resolves viewport anchor coordinates for pointer context menus and keyboard invocations
 * (Shift+F10 / ContextMenu key where clientX/clientY may both be 0).
 */
export function resolveContextMenuPoint(
  clientX: number,
  clientY: number,
  fallbackRect?: RectLike | null,
): { x: number; y: number } {
  if ((clientX !== 0 || clientY !== 0) && Number.isFinite(clientX) && Number.isFinite(clientY)) {
    return { x: clientX, y: clientY };
  }
  if (fallbackRect) {
    return {
      x: Math.round(fallbackRect.left + fallbackRect.width / 2),
      y: Math.round(fallbackRect.top + fallbackRect.height / 2),
    };
  }
  return { x: 16, y: 16 };
}

/**
 * Recursively strips empty submenus, leading/trailing separators, consecutive separators,
 * and trailing section headers without items.
 */
export function normalizeContextMenuItems(nodes: ContextMenuNode[]): ContextMenuNode[] {
  const cleaned: ContextMenuNode[] = [];

  for (const node of nodes) {
    if (node.kind === 'submenu') {
      const normalizedChildren = normalizeContextMenuItems(node.items);
      if (normalizedChildren.length === 0) continue;
      cleaned.push({ ...node, items: normalizedChildren });
      continue;
    }

    if (node.kind === 'separator') {
      if (cleaned.length === 0) continue;
      const prev = cleaned[cleaned.length - 1];
      if (prev.kind === 'separator' || prev.kind === 'label') continue;
      cleaned.push(node);
      continue;
    }

    if (node.kind === 'label') {
      const prev = cleaned[cleaned.length - 1];
      if (prev?.kind === 'label') {
        cleaned[cleaned.length - 1] = node;
      } else {
        cleaned.push(node);
      }
      continue;
    }

    cleaned.push(node);
  }

  while (
    cleaned.length > 0 &&
    (cleaned[cleaned.length - 1].kind === 'separator' ||
      cleaned[cleaned.length - 1].kind === 'label')
  ) {
    cleaned.pop();
  }

  return cleaned;
}

/**
 * Invokes an item handler only when enabled. Returns true if executed.
 */
export function activateContextMenuItem(item: ContextMenuItemNode): boolean {
  if (item.disabled) return false;
  item.onSelect();
  return true;
}
