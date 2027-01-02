import { isCheckerPattern } from './checkerPatterns';
import type {
  CloneSourcePoint,
  FaceId,
  PixelChange,
  RGBA,
  ToolId,
  ToolSettings,
} from '../types/skin';
import { hexToRgba } from './colorUtils';
import {
  applyPixelsToBuffer,
  expandWithSymmetry,
  type PaintContext,
} from './PaintingEngine';
import { SKIN_WIDTH } from './SkinTexture';
import { findUVRectAt } from './SkinUV';
import {
  applyBlendBrush,
  applyCloneBrush,
  applyDitherBrush,
  applyGradientBrush,
  applyNoiseBrush,
  applyReplaceColorBrush,
  applySelectionFillBrush,
  applyShadingBrush,
  applySmudgeBrush,
  applyTextureBrush,
  PixelPerfectStrokeFilter,
  SmudgeCarryState,
  type RegionRect,
} from './advancedBrushes';
import {
  applyClusterBrush,
  applyEdgeHighlightBrush,
  applyOutlineBrush,
  applyPaletteRemapBrush,
  applyScatterBrush,
} from './skinDesignBrushes';
import { resolveBrushOrientation } from './brushOrientation';

export interface BrushStrokeSessionInit {
  tool: ToolId;
  startX: number;
  startY: number;
  primaryColorHex: string;
  secondaryColorHex: string;
  settings: ToolSettings;
  paintCtx: PaintContext;
  changeMap: Map<number, PixelChange>;
  cloneSource?: CloneSourcePoint | null;
  cloneSourceBuffer?: Uint8ClampedArray | null;
  face?: FaceId;
}

/**
 * Shared stateful stroke runner used identically by both the 2D TextureEditor
 * and the 3D SkinViewport so every brush behaves consistently across views.
 */
export class BrushStrokeSession {
  private readonly tool: ToolId;
  private readonly fgRgba: RGBA;
  private readonly bgRgba: RGBA;
  private readonly settings: ToolSettings;
  private readonly paintCtx: PaintContext;
  private readonly changeMap: Map<number, PixelChange>;

  private readonly originDest: { x: number; y: number };
  private lastPoint: { x: number; y: number };

  private readonly pixelPerfectFilter = new PixelPerfectStrokeFilter();
  private readonly smudgeState = new SmudgeCarryState();

  private readonly cloneSource: CloneSourcePoint | null;
  private readonly cloneSourceBufferCopy: Uint8ClampedArray | null;

  private readonly replaceTargetColor: RGBA | null = null;
  private readonly replaceAnchorPart: ReturnType<typeof findUVRectAt> = null;

  private lastTextureStampPt: { x: number; y: number } | null = null;
  private lastClusterStampPt: { x: number; y: number } | null = null;
  private lastScatterStampPt: { x: number; y: number } | null = null;
  private scatterStepIndex = 0;
  private readonly strokeInitialSnapshot: Uint8ClampedArray | null = null;

  constructor(init: BrushStrokeSessionInit) {
    this.tool = init.tool;
    this.fgRgba = hexToRgba(init.primaryColorHex, 255);
    this.bgRgba = hexToRgba(init.secondaryColorHex, 255);
    this.settings = init.settings;
    this.paintCtx = init.paintCtx;
    this.changeMap = init.changeMap;
    this.originDest = { x: Math.round(init.startX), y: Math.round(init.startY) };
    this.lastPoint = { ...this.originDest };

    this.cloneSource = init.cloneSource ?? null;
    this.cloneSourceBufferCopy = init.cloneSourceBuffer
      ? new Uint8ClampedArray(init.cloneSourceBuffer)
      : null;

    if (
      this.tool === 'outline' ||
      this.tool === 'edgeHighlight' ||
      this.tool === 'paletteRemap'
    ) {
      this.strokeInitialSnapshot = new Uint8ClampedArray(this.paintCtx.buffer);
    }

    if (this.tool === 'replaceColor') {
      const idx = (this.originDest.y * SKIN_WIDTH + this.originDest.x) * 4;
      if (idx >= 0 && idx + 3 < this.paintCtx.buffer.length) {
        this.replaceTargetColor = {
          r: this.paintCtx.buffer[idx],
          g: this.paintCtx.buffer[idx + 1],
          b: this.paintCtx.buffer[idx + 2],
          a: this.paintCtx.buffer[idx + 3],
        };
      }
      this.replaceAnchorPart = findUVRectAt(
        this.originDest.x,
        this.originDest.y,
        this.paintCtx.model,
        this.paintCtx.format,
        this.paintCtx.layer,
      );
    }
  }

  public step(
    centers: Array<{ x: number; y: number }>,
    clipRect?: RegionRect,
    face?: FaceId,
  ): boolean {
    if (centers.length === 0) return false;

    const latest = centers[centers.length - 1];
    const strokeDx = latest.x - this.lastPoint.x;
    const strokeDy = latest.y - this.lastPoint.y;
    this.lastPoint = { x: latest.x, y: latest.y };

    const orientation = resolveBrushOrientation(this.tool, this.settings, {
      strokeDx,
      strokeDy,
      face,
    });

    switch (this.tool) {
      case 'pixelPerfect': {
        let mutated = false;
        for (const c of centers) {
          const emitted = this.pixelPerfectFilter.push(c);
          for (const ep of emitted) {
            const pts = expandWithSymmetry(ep.x, ep.y, 1, this.paintCtx, clipRect);
            if (
              applyPixelsToBuffer(
                pts,
                this.fgRgba,
                this.settings.brushOpacity,
                false,
                this.paintCtx,
                this.changeMap,
              )
            ) {
              mutated = true;
            }
          }
        }
        return mutated;
      }

      case 'pencil':
      case 'brush':
      case 'eraser': {
        const erase = this.tool === 'eraser';
        const color = erase ? { r: 0, g: 0, b: 0, a: 0 } : this.fgRgba;
        let mutated = false;
        const batch: Array<{ x: number; y: number }> = [];
        for (const c of centers) {
          batch.push(
            ...expandWithSymmetry(c.x, c.y, this.settings.brushSize, this.paintCtx, clipRect),
          );
        }
        if (
          applyPixelsToBuffer(
            batch,
            color,
            this.settings.brushOpacity,
            erase,
            this.paintCtx,
            this.changeMap,
          )
        ) {
          mutated = true;
        }
        return mutated;
      }

      case 'blend':
        return applyBlendBrush(
          centers,
          this.fgRgba,
          this.settings.blendMode,
          this.settings.brushStrength,
          this.settings.brushOpacity,
          this.settings.brushSize,
          this.paintCtx,
          this.changeMap,
          clipRect,
        );

      case 'shading':
        return applyShadingBrush(
          centers,
          this.settings.shadingMode,
          this.settings.shadingIntensity,
          this.settings.brushOpacity,
          this.settings.brushSize,
          this.settings.shadingDirection,
          this.settings.shadingAngle,
          this.paintCtx,
          this.changeMap,
          clipRect,
        );

      case 'smudge':
        return applySmudgeBrush(
          centers,
          this.smudgeState,
          this.settings.brushStrength,
          this.settings.brushOpacity,
          this.settings.brushSize,
          this.paintCtx,
          this.changeMap,
          clipRect,
        );

      case 'clone': {
        if (!this.cloneSource || !this.cloneSourceBufferCopy) return false;
        return applyCloneBrush(
          centers,
          {
            sourcePoint: this.cloneSource,
            strokeOriginDest: this.originDest,
            sourceBuffer: this.cloneSourceBufferCopy,
            sourceLayer: this.cloneSource.layer,
            destFace: face,
            brushSize: this.settings.brushSize,
            opacity: this.settings.brushOpacity,
            hardness: this.settings.brushHardness,
            cloneOrientation: this.settings.cloneOrientation,
            cloneManualRotation: this.settings.cloneManualRotation,
            globalOrientation: orientation,
          },
          this.paintCtx,
          this.changeMap,
          clipRect,
        );
      }

      case 'dither':
        return applyDitherBrush(
          centers,
          this.fgRgba,
          this.bgRgba,
          this.settings.brushOpacity,
          this.settings.brushSize,
          this.settings.ditherPattern,
          this.settings.ditherCustomMatrix,
          orientation.angleDeg,
          this.paintCtx,
          this.changeMap,
          clipRect,
        );

      case 'texture': {
        const spacing = Math.max(1, this.settings.brushSpacing);
        const filtered: Array<{ x: number; y: number }> = [];
        for (const c of centers) {
          if (!this.lastTextureStampPt) {
            filtered.push(c);
            this.lastTextureStampPt = { x: c.x, y: c.y };
            continue;
          }
          const dist = Math.hypot(
            c.x - this.lastTextureStampPt.x,
            c.y - this.lastTextureStampPt.y,
          );
          if (spacing <= 1 || dist >= spacing) {
            filtered.push(c);
            this.lastTextureStampPt = { x: c.x, y: c.y };
          }
        }
        if (filtered.length === 0) return false;

        // Checkerboard presets use the fixed brush rotation only: surface orientation would
        // change the absolute phase mid-stroke on 3D surfaces.
        const rotDeg =
          isCheckerPattern(this.settings.texturePattern) || orientation.mode === 'fixed'
            ? this.settings.brushRotation
            : (orientation.angleDeg + this.settings.brushRotation) % 360;

        return applyTextureBrush(
          filtered,
          this.fgRgba,
          this.settings.brushOpacity,
          this.settings.brushSize,
          this.settings.texturePattern,
          this.settings.textureCustomMatrix,
          this.settings.textureScale,
          rotDeg,
          this.paintCtx,
          this.changeMap,
          clipRect,
          this.settings.textureFlipH,
          this.settings.textureFlipV,
          this.settings.textureCustomStamp,
        );
      }

      case 'selectFill':
        return applySelectionFillBrush(
          centers,
          this.fgRgba,
          this.settings.brushOpacity,
          this.settings.brushSize,
          this.paintCtx,
          this.changeMap,
          clipRect,
        );

      case 'replaceColor': {
        if (!this.replaceTargetColor) return false;
        return applyReplaceColorBrush(
          centers,
          this.replaceTargetColor,
          this.fgRgba,
          this.settings.replaceTolerance,
          this.settings.brushOpacity,
          this.settings.brushSize,
          this.settings.replaceBodyPartOnly,
          this.replaceAnchorPart,
          this.paintCtx,
          this.changeMap,
          clipRect,
        );
      }

      case 'noise':
        return applyNoiseBrush(
          centers,
          this.fgRgba,
          this.settings.noiseIntensity,
          this.settings.noiseDensity,
          this.settings.brushOpacity,
          this.settings.noisePreserveColor,
          this.settings.brushSize,
          this.paintCtx,
          this.changeMap,
          clipRect,
        );

      case 'outline': {
        const snapshot = this.strokeInitialSnapshot ?? this.paintCtx.buffer;
        const outlineRgba = this.settings.outlineUseFg
          ? this.fgRgba
          : hexToRgba(this.settings.outlineColor, 255);
        return applyOutlineBrush(
          centers,
          snapshot,
          {
            color: outlineRgba,
            thickness: this.settings.outlineThickness,
            placement: this.settings.outlinePlacement,
            alphaThreshold: this.settings.outlineAlphaThreshold,
            opacity: this.settings.brushOpacity,
            brushSize: this.settings.brushSize,
          },
          this.paintCtx,
          this.changeMap,
          clipRect,
        );
      }

      case 'cluster': {
        const spacing = Math.max(1, this.settings.brushSpacing);
        const filtered: Array<{ x: number; y: number }> = [];
        for (const c of centers) {
          if (!this.lastClusterStampPt) {
            filtered.push(c);
            this.lastClusterStampPt = { x: c.x, y: c.y };
            continue;
          }
          const dist = Math.hypot(
            c.x - this.lastClusterStampPt.x,
            c.y - this.lastClusterStampPt.y,
          );
          if (spacing <= 1 || dist >= spacing) {
            filtered.push(c);
            this.lastClusterStampPt = { x: c.x, y: c.y };
          }
        }
        if (filtered.length === 0) return false;

        const rotDeg =
          orientation.mode === 'fixed'
            ? this.settings.brushRotation
            : (orientation.angleDeg + this.settings.brushRotation) % 360;

        return applyClusterBrush(
          filtered,
          this.fgRgba,
          this.settings.brushOpacity,
          this.settings.clusterShape,
          this.settings.clusterSize,
          this.settings.clusterCustomMatrix,
          rotDeg,
          this.paintCtx,
          this.changeMap,
          clipRect,
        );
      }

      case 'edgeHighlight': {
        const snapshot = this.strokeInitialSnapshot ?? this.paintCtx.buffer;
        return applyEdgeHighlightBrush(
          centers,
          snapshot,
          this.fgRgba,
          this.settings.edgeHighlightMode,
          this.settings.edgeHighlightDirection,
          this.settings.edgeHighlightIntensity,
          this.settings.edgeHighlightThreshold,
          this.settings.brushOpacity,
          this.settings.brushSize,
          this.paintCtx,
          this.changeMap,
          clipRect,
        );
      }

      case 'scatter': {
        const spacing = Math.max(1, this.settings.scatterSpacing);
        const filtered: Array<{ x: number; y: number }> = [];
        for (const c of centers) {
          if (!this.lastScatterStampPt) {
            filtered.push(c);
            this.lastScatterStampPt = { x: c.x, y: c.y };
            continue;
          }
          const dist = Math.hypot(
            c.x - this.lastScatterStampPt.x,
            c.y - this.lastScatterStampPt.y,
          );
          if (spacing <= 1 || dist >= spacing) {
            filtered.push(c);
            this.lastScatterStampPt = { x: c.x, y: c.y };
          }
        }
        if (filtered.length === 0) return false;

        const stepIdx = this.scatterStepIndex;
        this.scatterStepIndex += filtered.length;

        return applyScatterBrush(
          filtered,
          {
            fgColor: this.fgRgba,
            opacity: this.settings.brushOpacity,
            brushSize: this.settings.brushSize,
            density: this.settings.scatterDensity,
            fragmentSize: this.settings.scatterFragmentSize,
            randomness: this.settings.scatterRandomness,
            colorVariation: this.settings.scatterColorVariation,
            seed: this.settings.scatterSeed,
            stepIndex: stepIdx,
          },
          this.paintCtx,
          this.changeMap,
          clipRect,
        );
      }

      case 'paletteRemap': {
        const snapshot = this.strokeInitialSnapshot ?? this.paintCtx.buffer;
        return applyPaletteRemapBrush(
          centers,
          snapshot,
          this.settings.paletteRemapRules,
          this.settings.paletteRemapTolerance,
          this.settings.paletteRemapPreserveLuminance,
          this.settings.brushOpacity,
          this.settings.brushSize,
          this.paintCtx,
          this.changeMap,
          clipRect,
        );
      }

      default:
        return false;
    }
  }

  public finish(clipRect?: RegionRect): boolean {
    if (this.tool === 'pixelPerfect') {
      const remaining = this.pixelPerfectFilter.flush();
      let mutated = false;
      for (const pt of remaining) {
        const expanded = expandWithSymmetry(pt.x, pt.y, 1, this.paintCtx, clipRect);
        if (
          applyPixelsToBuffer(
            expanded,
            this.fgRgba,
            this.settings.brushOpacity,
            false,
            this.paintCtx,
            this.changeMap,
          )
        ) {
          mutated = true;
        }
      }
      return mutated;
    }
    return false;
  }

  public getChanges(): PixelChange[] {
    return Array.from(this.changeMap.values()).filter(
      (c) =>
        c.oldR !== c.newR ||
        c.oldG !== c.newG ||
        c.oldB !== c.newB ||
        c.oldA !== c.newA,
    );
  }
}

export function runGradientBrushCommit(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  primaryColorHex: string,
  secondaryColorHex: string,
  settings: ToolSettings,
  paintCtx: PaintContext,
  clipRect?: RegionRect,
): PixelChange[] {
  const changeMap = new Map<number, PixelChange>();
  applyGradientBrush(
    x0,
    y0,
    x1,
    y1,
    settings.gradientType,
    settings.gradientColorMode,
    settings.gradientStops,
    primaryColorHex,
    secondaryColorHex,
    settings.brushOpacity,
    paintCtx,
    changeMap,
    clipRect,
  );
  return Array.from(changeMap.values()).filter(
    (c) =>
      c.oldR !== c.newR ||
      c.oldG !== c.newG ||
      c.oldB !== c.newB ||
      c.oldA !== c.newA,
  );
}
