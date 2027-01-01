/**
 * Lightweight imperative pub/sub bus for transient color-picker drag updates.
 * Allows the picker UI, swatch buttons, and 2D/3D brush cursor previews to stay
 * synchronized at 60fps without triggering full React re-renders of TextureEditor,
 * SkinViewport, LayerPanel, or BrushSettingsPanel on every pointer move.
 */

type ColorPreviewListener = (hex: string | null) => void;

class ColorPreviewBus {
  private listeners = new Set<ColorPreviewListener>();
  private currentHex: string | null = null;

  public emit(hex: string): void {
    const normalized = hex.toLowerCase();
    if (this.currentHex === normalized) return;
    this.currentHex = normalized;
    for (const listener of this.listeners) {
      listener(normalized);
    }
  }

  public clear(): void {
    if (this.currentHex === null) return;
    this.currentHex = null;
    for (const listener of this.listeners) {
      listener(null);
    }
  }

  public getCurrent(): string | null {
    return this.currentHex;
  }

  public subscribe(listener: ColorPreviewListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export const colorPreviewBus = new ColorPreviewBus();
