import type { HistoryEntry, LayerId, PixelChange } from '../types/skin';

export class HistoryManager {
  private entries: HistoryEntry[] = [];
  private cursor = -1;
  private nextId = 1;
  private readonly maxEntries: number;

  constructor(maxEntries = 100) {
    this.maxEntries = maxEntries;
  }

  push(label: string, layer: LayerId, changes: PixelChange[]): boolean {
    const meaningful = changes.filter(
      (c) =>
        c.oldR !== c.newR ||
        c.oldG !== c.newG ||
        c.oldB !== c.newB ||
        c.oldA !== c.newA,
    );
    if (meaningful.length === 0) return false;

    // Truncate redo branch when committing a new operation
    if (this.cursor < this.entries.length - 1) {
      this.entries = this.entries.slice(0, this.cursor + 1);
    }

    this.entries.push({
      id: this.nextId++,
      label,
      layer,
      changes: meaningful,
    });

    if (this.entries.length > this.maxEntries) {
      const overflow = this.entries.length - this.maxEntries;
      this.entries.splice(0, overflow);
    }
    this.cursor = this.entries.length - 1;
    return true;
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
