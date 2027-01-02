import type {
  HistoryEntry,
  LayerSnapshot,
  PixelBatchPart,
  PixelChange,
  SkinLayer,
} from '../types/skin';

export type LayerMetaPatch = Partial<
  Pick<
    SkinLayer,
    | 'name'
    | 'visible'
    | 'opacity'
    | 'blendMode'
    | 'locked'
    | 'isBase'
    | 'isModified'
    | 'adjustmentType'
    | 'recolor'
    | 'curves'
    | 'hsv'
    | 'tone'
    | 'maskEnabled'
    | 'maskVisible'
    | 'maskInverted'
  >
>;

export type HistoryEntryInput =
  | {
      kind: 'pixels-batch';
      label: string;
      parts: PixelBatchPart[];
    }
  | {
      kind: 'pixels';
      label: string;
      layerId: string;
      changes: PixelChange[];
      prevIsModified?: boolean;
      nextIsModified?: boolean;
      isMask?: boolean;
    }
  | {
      kind: 'layer-add';
      label: string;
      index: number;
      snapshot: LayerSnapshot;
      prevSelectedLayerId: string;
      nextSelectedLayerId: string;
    }
  | {
      kind: 'layer-delete';
      label: string;
      index: number;
      snapshot: LayerSnapshot;
      prevSelectedLayerId: string;
      nextSelectedLayerId: string;
    }
  | {
      kind: 'layer-meta';
      label: string;
      layerId: string;
      before: LayerMetaPatch;
      after: LayerMetaPatch;
    }
  | {
      kind: 'layer-reorder';
      label: string;
      beforeOrder: string[];
      afterOrder: string[];
    }
  | {
      kind: 'layer-replace';
      label: string;
      layerId: string;
      beforeMeta?: Partial<
        Pick<
          SkinLayer,
          'name' | 'blendMode' | 'opacity' | 'visible' | 'locked' | 'isBase' | 'isModified'
        >
      >;
      afterMeta?: Partial<
        Pick<
          SkinLayer,
          'name' | 'blendMode' | 'opacity' | 'visible' | 'locked' | 'isBase' | 'isModified'
        >
      >;
      changes: PixelChange[];
    }
  | {
      kind: 'layer-stack';
      label: string;
      beforeLayers: LayerSnapshot[];
      afterLayers: LayerSnapshot[];
      beforeSelectedLayerId: string;
      afterSelectedLayerId: string;
      beforeIsolatedLayerId?: string | null;
      afterIsolatedLayerId?: string | null;
    }
  | {
      kind: 'layer-mask';
      label: string;
      layerId: string;
      beforeMask?: Uint8ClampedArray;
      afterMask?: Uint8ClampedArray;
      beforeMeta: Partial<Pick<SkinLayer, 'maskEnabled' | 'maskVisible' | 'maskInverted'>>;
      afterMeta: Partial<Pick<SkinLayer, 'maskEnabled' | 'maskVisible' | 'maskInverted'>>;
      beforeActiveMaskLayerId: string | null;
      afterActiveMaskLayerId: string | null;
    };

export class HistoryManager {
  private entries: HistoryEntry[] = [];
  private cursor = -1;
  private nextId = 1;
  private readonly maxEntries: number;

  constructor(maxEntries = 120) {
    this.maxEntries = maxEntries;
  }

  private commit(entry: HistoryEntry): boolean {
    if (this.cursor < this.entries.length - 1) {
      this.entries = this.entries.slice(0, this.cursor + 1);
    }

    this.entries.push(entry);

    if (this.entries.length > this.maxEntries) {
      const overflow = this.entries.length - this.maxEntries;
      this.entries.splice(0, overflow);
    }
    this.cursor = this.entries.length - 1;
    return true;
  }

  /**
   * Records a sparse pixel diff on a single layer or mask (no full-layer cloning).
   */
  push(
    label: string,
    layerId: string,
    changes: PixelChange[],
    isMask?: boolean,
  ): boolean {
    const meaningful = changes.filter(
      (c) =>
        c.oldR !== c.newR ||
        c.oldG !== c.newG ||
        c.oldB !== c.newB ||
        c.oldA !== c.newA,
    );
    if (meaningful.length === 0) return false;

    return this.commit({
      kind: 'pixels',
      id: this.nextId++,
      label,
      layerId,
      changes: meaningful,
      ...(isMask ? { isMask: true } : {}),
    });
  }

  /**
   * Records any structured layer command (add, delete, rename, reorder, merge, flatten, etc.).
   */
  pushEntry(input: HistoryEntryInput): boolean {
    if (input.kind === 'pixels-batch') {
      const parts = input.parts
        .map((part) => ({
          ...part,
          changes: part.changes.filter(
            (c) =>
              c.oldR !== c.newR ||
              c.oldG !== c.newG ||
              c.oldB !== c.newB ||
              c.oldA !== c.newA,
          ),
        }))
        .filter((part) => part.changes.length > 0);
      if (parts.length === 0) return false;
      return this.commit({ kind: 'pixels-batch', id: this.nextId++, label: input.label, parts });
    }
    if (input.kind === 'pixels') {
      const meaningful = input.changes.filter(
        (c) =>
          c.oldR !== c.newR ||
          c.oldG !== c.newG ||
          c.oldB !== c.newB ||
          c.oldA !== c.newA,
      );
      if (meaningful.length === 0) return false;
      return this.commit({
        kind: 'pixels',
        id: this.nextId++,
        label: input.label,
        layerId: input.layerId,
        changes: meaningful,
        ...(input.prevIsModified !== undefined
          ? { prevIsModified: input.prevIsModified }
          : {}),
        ...(input.nextIsModified !== undefined
          ? { nextIsModified: input.nextIsModified }
          : {}),
        ...(input.isMask ? { isMask: true } : {}),
      });
    }
    if (input.kind === 'layer-reorder') {
      const same =
        input.beforeOrder.length === input.afterOrder.length &&
        input.beforeOrder.every((id, idx) => id === input.afterOrder[idx]);
      if (same) return false;
    }
    if (input.kind === 'layer-meta') {
      const keys = Object.keys(input.after) as Array<keyof typeof input.after>;
      if (keys.every((k) => input.before[k] === input.after[k])) return false;
    }
    if (input.kind === 'layer-replace') {
      const hasMetaDiff =
        input.beforeMeta &&
        input.afterMeta &&
        (Object.keys(input.afterMeta) as Array<keyof typeof input.afterMeta>).some(
          (k) => input.beforeMeta?.[k] !== input.afterMeta?.[k],
        );
      if (input.changes.length === 0 && !hasMetaDiff) return false;
    }

    return this.commit({
      ...input,
      id: this.nextId++,
    } as HistoryEntry);
  }

  /**
   * Coalesces rapid consecutive metadata updates (e.g. dragging an opacity or adjustment slider)
   * on the same layer and property so Undo jumps cleanly back to the drag start.
   */
  pushMetaCoalesced(
    label: string,
    layerId: string,
    before: LayerMetaPatch,
    after: LayerMetaPatch,
  ): boolean {
    const keys = Object.keys(after) as Array<keyof typeof after>;
    if (keys.length === 0 || keys.every((k) => before[k] === after[k])) return false;

    const current = this.cursor >= 0 ? this.entries[this.cursor] : null;
    if (
      current &&
      current.kind === 'layer-meta' &&
      current.layerId === layerId &&
      current.label === label &&
      this.cursor === this.entries.length - 1
    ) {
      const curKeys = Object.keys(current.after);
      if (curKeys.length === keys.length && keys.every((k) => k in current.after)) {
        current.after = { ...after };
        return true;
      }
    }

    return this.pushEntry({
      kind: 'layer-meta',
      label,
      layerId,
      before: { ...before },
      after: { ...after },
    });
  }

  undo(): HistoryEntry | null {
    if (!this.canUndo()) return null;
    const entry = this.entries[this.cursor];
    this.cursor -= 1;
    return entry;
  }

  redo(): HistoryEntry | null {
    if (!this.canRedo()) return null;
    this.cursor += 1;
    return this.entries[this.cursor];
  }

  canUndo(): boolean {
    return this.cursor >= 0;
  }

  canRedo(): boolean {
    return this.cursor < this.entries.length - 1;
  }

  getCounts(): { undoCount: number; redoCount: number; lastLabel: string | null } {
    return {
      undoCount: this.cursor + 1,
      redoCount: Math.max(0, this.entries.length - 1 - this.cursor),
      lastLabel: this.cursor >= 0 ? this.entries[this.cursor].label : null,
    };
  }

  clear(): void {
    this.entries = [];
    this.cursor = -1;
  }
}
