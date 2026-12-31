import type { LayerState, SkinFormat, SkinModelType } from '../types/skin';
import {
  getSkinHeight,
  SKIN_WIDTH,
  upgradeLegacyToModern,
} from './SkinTexture';
import { getSkinUVRects } from './SkinUV';

export interface ExportOptions {
  fileName: string;
  targetFormat: SkinFormat;
  model: SkinModelType;
  includeOuter: boolean;
  baseLayer: LayerState;
  outerLayer: LayerState;
}

/**
 * Produces a Minecraft Java Edition compatible PNG Blob preserving exact UV layout and transparency.
 */
export async function exportSkinToBlob(
  baseBuffer: Uint8ClampedArray,
  outerBuffer: Uint8ClampedArray,
  sourceFormat: SkinFormat,
  options: ExportOptions,
): Promise<Blob> {
  let workingBase = baseBuffer;
  let workingOuter = outerBuffer;
  let outFormat = sourceFormat;

  if (sourceFormat === '64x32' && options.targetFormat === '64x64') {
    const upgraded = upgradeLegacyToModern(baseBuffer, outerBuffer, options.model);
    workingBase = upgraded.base;
    workingOuter = upgraded.outer;
    outFormat = '64x64';
  } else if (sourceFormat === '64x64' && options.targetFormat === '64x32') {
    outFormat = '64x32';
  }

  const outHeight = getSkinHeight(outFormat);
  const combined = new Uint8ClampedArray(SKIN_WIDTH * outHeight * 4);

  // Copy base layer strictly respecting base opacity if < 1
  const baseOp = options.baseLayer.visible ? options.baseLayer.opacity : 0;
  const outerOp = options.includeOuter && options.outerLayer.visible ? options.outerLayer.opacity : 0;

  const pixelCount = SKIN_WIDTH * outHeight;
  for (let p = 0; p < pixelCount; p++) {
    const i = p * 4;
    if (baseOp > 0 && workingBase[i + 3] > 0) {
      combined[i] = workingBase[i];
      combined[i + 1] = workingBase[i + 1];
      combined[i + 2] = workingBase[i + 2];
      combined[i + 3] = Math.round(workingBase[i + 3] * baseOp);
    }
  }

  // Write outer layer pixels directly into their dedicated UV islands (NEVER overwrite base regions!)
  if (outerOp > 0) {
    const outerRects = getSkinUVRects(options.model, outFormat, 'outer');
    for (const r of outerRects) {
      for (let y = r.y; y < r.y + r.h && y < outHeight; y++) {
        for (let x = r.x; x < r.x + r.w && x < SKIN_WIDTH; x++) {
          const i = (y * SKIN_WIDTH + x) * 4;
          const a = workingOuter[i + 3];
          if (a > 0) {
            combined[i] = workingOuter[i];
            combined[i + 1] = workingOuter[i + 1];
            combined[i + 2] = workingOuter[i + 2];
            combined[i + 3] = Math.round(a * outerOp);
          }
        }
      }
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = SKIN_WIDTH;
  canvas.height = outHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context is unavailable.');

  const imageData = new ImageData(new Uint8ClampedArray(combined), SKIN_WIDTH, outHeight);
  ctx.putImageData(imageData, 0, 0);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to encode PNG file.'));
    }, 'image/png');
  });
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const safeName = (fileName.trim() || 'minecraft-skin')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/\.png$/i, '');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeName}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
