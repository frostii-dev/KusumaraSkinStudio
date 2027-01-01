import type {
  BodyPartId,
  FaceId,
  LayerId,
  SkinFormat,
  SkinModelType,
  ToolId,
} from '../types/skin';
import { getSkinHeight, SKIN_WIDTH } from './SkinTexture';
import { findUVRectAt, getPartFaceRect } from './SkinUV';
import type { FaceClipRect } from './stroke3d';

export interface HoverSurfaceTarget {
  part: BodyPartId;
  layer: LayerId;
  face: FaceId;
  localX: number;
  localY: number;
  slotW: number;
  slotH: number;
  faceRect: FaceClipRect;
  /** True when projecting a 64x32 Right Arm / Right Leg pixel onto its mirrored Left limb */
  mirroredLegacyAlias?: boolean;
}

export interface SharedHoverState {
  source: '2d' | '3d';
  x: number;
  y: number;
  target: HoverSurfaceTarget | null;
  extraTargets: HoverSurfaceTarget[];
  faceRect: FaceClipRect | null;
  tool: ToolId;
  toolMode: 'paint' | 'erase' | 'eyedropper';
  brushSize: number;
  colorHex: string;
  secondaryColorHex: string;
}

function swapLeftRightFace(face: FaceId): FaceId {
  if (face === 'left') return 'right';
  if (face === 'right') return 'left';
  return face;
}

function toFaceClipRect(rect: { x: number; y: number; w: number; h: number }): FaceClipRect {
  return { x: rect.x, y: rect.y, w: rect.w, h: rect.h };
}

/**
 * Normalizes any `#rrggbb` / `#rgb` hex color string into a lowercase 6-digit `#rrggbb` string
 * so hover previews never inherit alpha suffixes or unparsed formats.
 */
export function normalizeOpaqueHex(hex: string, fallback = '#a3e635'): string {
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return `#${clean.toLowerCase()}`;
  }
  if (/^[0-9a-fA-F]{8}$/.test(clean)) {
    return `#${clean.slice(0, 6).toLowerCase()}`;
  }
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    const r = clean[0];
    const g = clean[1];
    const b = clean[2];
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return fallback;
}

/**
 * Maps a 2D skin texture coordinate `(x, y)` to its corresponding 3D mesh surface target(s)
 * via the shared UV map (`SkinUV.ts`). Returns an empty array for unmapped/empty regions.
 *
 * On legacy `64x32` skins, pixels on `rightArm` or `rightLeg` also resolve a secondary mirrored
 * target on `leftArm` / `leftLeg` matching `upgradeLegacyToModern()`.
 */
export function resolve2dPixelTo3dTargets(
  x: number,
  y: number,
  model: SkinModelType,
  format: SkinFormat,
  preferredLayer: LayerId,
): HoverSurfaceTarget[] {
  const height = getSkinHeight(format);
  if (!Number.isInteger(x) || !Number.isInteger(y)) return [];
  if (x < 0 || y < 0 || x >= SKIN_WIDTH || y >= height) return [];

  const altLayer: LayerId = preferredLayer === 'base' ? 'outer' : 'base';
  const rect =
    findUVRectAt(x, y, model, format, preferredLayer) ??
    findUVRectAt(x, y, model, format, altLayer);

  if (!rect) return [];

  const localX = x - rect.x;
  const localY = y - rect.y;
  const faceRect = toFaceClipRect(rect);

  const primary: HoverSurfaceTarget = {
    part: rect.part,
    layer: rect.layer,
    face: rect.face,
    localX,
    localY,
    slotW: rect.w,
    slotH: rect.h,
    faceRect,
  };

  if (
    format === '64x32' &&
    rect.layer === 'base' &&
    (rect.part === 'rightArm' || rect.part === 'rightLeg')
  ) {
    const dstPart: BodyPartId = rect.part === 'rightArm' ? 'leftArm' : 'leftLeg';
    const dstFace = swapLeftRightFace(rect.face);
    const dstModernRect = getPartFaceRect(dstPart, 'base', dstFace, model, '64x64');
    if (dstModernRect) {
      return [
        primary,
        {
          part: dstPart,
          layer: 'base',
          face: dstFace,
          localX: dstModernRect.w - 1 - localX,
          localY,
          slotW: dstModernRect.w,
          slotH: dstModernRect.h,
          faceRect,
          mirroredLegacyAlias: true,
        },
      ];
    }
  }

  return [primary];
}

/**
 * Maps a 3D mesh surface hit `(part, layer, face, localX, localY)` back to the exact integer
 * pixel `(x, y)` and source UV face rectangle in the active 2D texture sheet.
 *
 * Handles legacy `64x32` mirrored `leftArm` / `leftLeg` meshes by projecting back to their
 * authoritative `rightArm` / `rightLeg` UV islands.
 */
export function resolve3dHitTo2dPixel(
  part: BodyPartId,
  layer: LayerId,
  face: FaceId,
  localX: number,
  localY: number,
  model: SkinModelType,
  format: SkinFormat,
): {
  x: number;
  y: number;
  faceRect: FaceClipRect;
  sourcePart: BodyPartId;
  sourceFace: FaceId;
} | null {
  if (!Number.isInteger(localX) || !Number.isInteger(localY)) return null;

  if (format === '64x32' && layer === 'base' && (part === 'leftArm' || part === 'leftLeg')) {
    const srcPart: BodyPartId = part === 'leftArm' ? 'rightArm' : 'rightLeg';
    const srcFace = swapLeftRightFace(face);
    const srcRect = getPartFaceRect(srcPart, 'base', srcFace, model, '64x32');
    if (!srcRect) return null;
    if (localX < 0 || localY < 0 || localX >= srcRect.w || localY >= srcRect.h) return null;
    const srcLocalX = srcRect.w - 1 - localX;
    return {
      x: srcRect.x + srcLocalX,
      y: srcRect.y + localY,
      faceRect: toFaceClipRect(srcRect),
      sourcePart: srcPart,
      sourceFace: srcFace,
    };
  }

  const rect = getPartFaceRect(part, layer, face, model, format);
  if (!rect) return null;
  if (localX < 0 || localY < 0 || localX >= rect.w || localY >= rect.h) return null;

  return {
    x: rect.x + localX,
    y: rect.y + localY,
    faceRect: toFaceClipRect(rect),
    sourcePart: part,
    sourceFace: face,
  };
}

function isSameTarget(a: HoverSurfaceTarget | null, b: HoverSurfaceTarget | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.part === b.part &&
    a.layer === b.layer &&
    a.face === b.face &&
    a.localX === b.localX &&
    a.localY === b.localY &&
    a.slotW === b.slotW &&
    a.slotH === b.slotH
  );
}

function isSameHoverState(a: SharedHoverState | null, b: SharedHoverState | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.source === b.source &&
    a.x === b.x &&
    a.y === b.y &&
    a.tool === b.tool &&
    a.toolMode === b.toolMode &&
    a.brushSize === b.brushSize &&
    a.colorHex === b.colorHex &&
    a.secondaryColorHex === b.secondaryColorHex &&
    isSameTarget(a.target, b.target) &&
    a.extraTargets.length === b.extraTargets.length
  );
}

type HoverListener = (state: SharedHoverState | null) => void;

/**
 * External zero-rerender pub/sub coordinator for synchronized 2D <-> 3D hover indicators.
 * Canvas views subscribe imperatively so pointer motion updates overlays directly without
 * triggering React state updates or texture rebuilds.
 */
class HoverSyncBus {
  private current: SharedHoverState | null = null;
  private listeners = new Set<HoverListener>();

  public getSnapshot(): SharedHoverState | null {
    return this.current;
  }

  public setHover(next: SharedHoverState | null): void {
    if (isSameHoverState(this.current, next)) return;
    this.current = next;
    for (const listener of this.listeners) {
      listener(this.current);
    }
  }

  public clearFromSource(source: '2d' | '3d'): void {
    if (this.current?.source === source) {
      this.setHover(null);
    }
  }

  public clearAll(): void {
    this.setHover(null);
  }

  public subscribe(listener: HoverListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export const hoverSyncBus = new HoverSyncBus();
