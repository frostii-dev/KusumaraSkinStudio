/**
 * Transient custom-background preview channel.
 *
 * While the Custom Background color is being dragged, the picker publishes rAF-throttled
 * hex values here instead of writing `viewport.customBackground` to the editor store on
 * every pointer move. The 3D viewport subscribes and recolors the scene directly, so the
 * store (and the React tree that reads it) is only updated once, on commit.
 * `clear()` ends a preview and tells subscribers to fall back to the committed color.
 */

type BackgroundPreviewListener = (hex: string | null) => void;

class BackgroundPreviewBus {
  private listeners = new Set<BackgroundPreviewListener>();
  private currentHex: string | null = null;

  public emit(hex: string): void {
    const normalized = hex.toLowerCase();
    if (this.currentHex === normalized) return;
    this.currentHex = normalized;
    for (const listener of this.listeners) listener(normalized);
  }

  public clear(): void {
    if (this.currentHex === null) return;
    this.currentHex = null;
    for (const listener of this.listeners) listener(null);
  }

  public subscribe(listener: BackgroundPreviewListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export const backgroundPreviewBus = new BackgroundPreviewBus();
