import * as THREE from 'three';

export interface CapeCachedTextureEntry {
  key: string;
  texture: THREE.DataTexture;
  width: number;
  height: number;
}

/**
 * Decodes and caches pixel-accurate Three.js cape textures (`NearestFilter`, `SRGBColorSpace`,
 * zero mipmaps) and deduplicates concurrent loads so switching capes or poses never rebuilds
 * character geometry or leaks WebGL textures.
 */
export class CapeTextureCache {
  private readonly textures = new Map<string, CapeCachedTextureEntry>();
  private readonly inFlight = new Map<string, Promise<CapeCachedTextureEntry>>();
  private readonly maxEntries: number;

  constructor(maxEntries = 32) {
    this.maxEntries = Math.max(4, maxEntries);
  }

  public get size(): number {
    return this.textures.size;
  }

  public has(key: string): boolean {
    return this.textures.has(key);
  }

  public getCached(key: string): CapeCachedTextureEntry | null {
    const entry = this.textures.get(key) ?? null;
    if (entry) {
      // Refresh LRU insertion order
      this.textures.delete(key);
      this.textures.set(key, entry);
    }
    return entry;
  }

  public setFromPixels(
    key: string,
    pixels: Uint8ClampedArray,
    width: number,
    height: number,
  ): CapeCachedTextureEntry {
    const existing = this.textures.get(key);
    if (existing && existing.width === width && existing.height === height) {
      (existing.texture.image.data as Uint8ClampedArray).set(pixels);
      existing.texture.needsUpdate = true;
      this.textures.delete(key);
      this.textures.set(key, existing);
      return existing;
    }
    if (existing) {
      existing.texture.dispose();
      this.textures.delete(key);
    }

    const copy = new Uint8ClampedArray(pixels);
    const tex = new THREE.DataTexture(
      copy,
      width,
      height,
      THREE.RGBAFormat,
      THREE.UnsignedByteType,
    );
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.anisotropy = 1;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.flipY = true;
    tex.premultiplyAlpha = false;
    tex.unpackAlignment = 1;
    tex.needsUpdate = true;

    const entry: CapeCachedTextureEntry = { key, texture: tex, width, height };
    this.textures.set(key, entry);
    this.evictIfNeeded();
    return entry;
  }

  public async loadFromUrl(key: string, url: string): Promise<CapeCachedTextureEntry> {
    const cached = this.getCached(key);
    if (cached) return cached;

    const pending = this.inFlight.get(key);
    if (pending) return pending;

    const promise = (async () => {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`Failed to fetch cape texture (${response.status})`);
      }
      const blob = await response.blob();
      const { pixels, width, height } = await decodeBlobToRgba(blob);
      return this.setFromPixels(key, pixels, width, height);
    })();

    this.inFlight.set(key, promise);
    try {
      return await promise;
    } finally {
      this.inFlight.delete(key);
    }
  }

  public delete(key: string): void {
    const existing = this.textures.get(key);
    if (existing) {
      existing.texture.dispose();
      this.textures.delete(key);
    }
  }

  public dispose(): void {
    this.inFlight.clear();
    this.textures.forEach((entry) => entry.texture.dispose());
    this.textures.clear();
  }

  private evictIfNeeded(): void {
    while (this.textures.size > this.maxEntries) {
      const oldestKey = this.textures.keys().next().value;
      if (oldestKey === undefined) break;
      this.delete(oldestKey);
    }
  }
}

async function decodeBlobToRgba(
  blob: Blob,
): Promise<{ pixels: Uint8ClampedArray; width: number; height: number }> {
  let bitmap: ImageBitmap | null = null;
  let objectUrl: string | null = null;
  try {
    if (typeof createImageBitmap === 'function') {
      try {
        bitmap = await createImageBitmap(blob, {
          premultiplyAlpha: 'none',
          colorSpaceConversion: 'none',
        });
      } catch {
        bitmap = null;
      }
    }

    const canvas = document.createElement('canvas');
    if (bitmap) {
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('Canvas 2D context unavailable');
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(bitmap, 0, 0);
      const data = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
      return {
        pixels: new Uint8ClampedArray(data.data),
        width: bitmap.width,
        height: bitmap.height,
      };
    }

    objectUrl = URL.createObjectURL(blob);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode cape texture image'));
      el.src = objectUrl!;
    });

    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, img.width, img.height);
    return {
      pixels: new Uint8ClampedArray(data.data),
      width: img.width,
      height: img.height,
    };
  } finally {
    if (bitmap) bitmap.close();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}
