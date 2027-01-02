export type SkinModelType = 'classic' | 'slim';

export type SkinFormat = '64x64' | '64x32';

export type LayerId = 'base' | 'outer';

export type BodyPartId =
  | 'head'
  | 'body'
  | 'rightArm'
  | 'leftArm'
  | 'rightLeg'
  | 'leftLeg';

export type BodyPartVisibility = Record<BodyPartId, boolean>;

/** Independent visibility for each body part's inner (base) and outer (overlay) layer. */
export interface BodyPartLayerVisibility {
  inner: BodyPartVisibility;
  outer: BodyPartVisibility;
}

export type FaceId = 'top' | 'bottom' | 'right' | 'front' | 'left' | 'back';

export type ToolId =
  | 'pencil'
  | 'brush'
  | 'eraser'
  | 'bucket'
  | 'eyedropper'
  | 'line'
  | 'rectangle'
  | 'select'
  | 'move'
  | 'blend'
  | 'shading'
  | 'clone'
  | 'pixelPerfect'
  | 'dither'
  | 'texture'
  | 'selectFill'
  | 'replaceColor'
  | 'gradient'
  | 'smudge'
  | 'noise'
  | 'outline'
  | 'cluster'
  | 'edgeHighlight'
  | 'scatter'
  | 'paletteRemap';

export type BlendBrushMode = 'normal' | 'smooth' | 'colorMix' | 'softenEdges';

export type ShadingMode = 'dodge' | 'burn' | 'highlight' | 'shadow' | 'midtone';

export type ShadingDirection = 'none' | 'top' | 'bottom' | 'left' | 'right' | 'custom';

export type CloneOrientationMode =
  | 'fixed'
  | 'rotate90'
  | 'rotate180'
  | 'rotate270'
  | 'flipH'
  | 'flipV'
  | 'followSurface'
  | 'manual';

export type DitherPatternId = 'checkerboard' | 'density25' | 'density50' | 'density75' | 'custom';

export type TexturePatternId =
  | 'stripes'
  | 'checkerboard'
  | 'checker-2'
  | 'checker-4'
  | 'checker-8'
  | 'dots'
  | 'crosses'
  | 'diamond'
  | 'bricks'
  | 'weave'
  | 'scales'
  | 'bark'
  | 'custom';

export interface TextureCustomStamp {
  width: number;
  height: number;
  /** Flat RGBA byte array (width * height * 4) preserving transparency */
  pixels: number[];
}

export type OutlinePlacement = 'inside' | 'outside' | 'centered';

export type ClusterShapeId = 'square' | 'diagonal' | 'stepped' | 'diamond' | 'cross' | 'custom';

export type EdgeHighlightMode = 'inner' | 'outer';

export type EdgeHighlightDirection =
  | 'all'
  | 'top'
  | 'bottom'
  | 'left'
  | 'right'
  | 'topLeft'
  | 'topRight';

export interface PaletteRemapRule {
  id: string;
  source: string;
  target: string;
  enabled: boolean;
}

export type GradientType = 'linear' | 'radial';

export type GradientColorMode = 'fgToBg' | 'fgToTransparent';

export type SelectionShapeMode = 'rect' | 'freehand' | 'ellipse' | 'wand';

export type SelectionCombineMode = 'replace' | 'add' | 'subtract';

export type BrushOrientationMode =
  | 'fixed'
  | 'horizontal'
  | 'vertical'
  | 'followStroke'
  | 'followSurface'
  | 'manual';

export interface GradientStop {
  offset: number; // 0 to 1
  color: string;  // #RRGGBB
}

export interface CloneSourcePoint {
  x: number;
  y: number;
  layer: LayerId;
  layerId?: string;
  part?: BodyPartId;
  face?: FaceId;
}

export type CameraViewPreset =
  | 'default'
  | 'fit'
  | 'front'
  | 'back'
  | 'left'
  | 'right'
  | 'top'
  | 'bottom';

export type ViewportInteractionMode = 'orbit' | 'pan' | 'zoom' | 'paint';

export type Viewport2dMode = 'tool' | 'pan';

export type WorkspacePaneId = '2d' | '3d';

export type WorkspaceLayout = 'split' | '3d' | '2d';

export type BackgroundPreset = 'graphite' | 'studio' | 'sky' | 'checker' | 'custom';

export type LightingPreset = 'flat' | 'soft' | 'directional';

export type PoseCategory = 'masculine' | 'feminine' | 'neutral';

export type CharacterPose =
  // Masculine-inspired
  | 'hero'
  | 'confident_m'
  | 'strong'
  | 'casual'
  | 'action'
  // Feminine-inspired
  | 'elegant'
  | 'cute'
  | 'playful'
  | 'confident_f'
  | 'dynamic'
  // Neutral
  | 'default'
  | 'relaxed'
  | 'tpose'
  | 'apose';

export type AnimationMode = 'none' | 'idle' | 'walk' | 'run';

export interface UVRect {
  x: number;
  y: number;
  w: number;
  h: number;
  part: BodyPartId;
  layer: LayerId;
  face: FaceId;
  label: string;
}

export interface PartDimensions {
  width: number;
  height: number;
  depth: number;
}

export type LayerBlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'darken'
  | 'lighten'
  | 'additive';

export type ImportSkinMode =
  | 'new-layer'
  | 'replace-base'
  | 'replace-layer'
  | 'replace-project';

export type AdjustmentType = 'recolor' | 'curves' | 'hsv' | 'tone' | 'alpha';

export interface RecolorParams {
  sourceColor: string;
  targetColor: string;
  hueShift: number;
  saturation: number;
  lightness: number;
  tolerance: number;
  preserveLuminance: boolean;
  strength: number;
  /** When true (default), limits recolor to colors near sourceColor; when false, recolors all pixels inside the mask while preserving shading. */
  selective?: boolean;
}

export interface CurvesPoint {
  x: number;
  y: number;
}

export interface CurvesParams {
  channel: 'rgb' | 'r' | 'g' | 'b';
  pointsRgb: CurvesPoint[];
  pointsR: CurvesPoint[];
  pointsG: CurvesPoint[];
  pointsB: CurvesPoint[];
}

export interface HsvParams {
  hue: number;
  saturation: number;
  vibrance: number;
  lightness: number;
  colorize: boolean;
  colorizeColor: string;
  strength: number;
}

/** Parameters for a non-destructive "Tone & Color" adjustment layer. */
export interface ToneParams {
  /** Exposure in stops: -3 .. +3 (0 = unchanged). */
  exposure: number;
  /** Brightness: -100 .. +100. */
  brightness: number;
  /** Contrast: -100 .. +100. */
  contrast: number;
  /** Gamma: 0.1 .. 3 (1 = unchanged). Values above 1 brighten midtones. */
  gamma: number;
  /** Temperature: -100 (cool/blue) .. +100 (warm/orange). */
  temperature: number;
  /** Tint: -100 (green) .. +100 (magenta). */
  tint: number;
  /** Convert to grayscale (Rec. 709 luma). */
  grayscale: boolean;
  /** Posterize level count: 0 = off, otherwise 2 .. 32. */
  posterize: number;
  /** Invert RGB channels. */
  invert: boolean;
}

export interface SkinLayer {
  id: string;
  name: string;
  visible: boolean;
  opacity: number; // 0 to 1
  blendMode: LayerBlendMode;
  locked: boolean;
  isBase?: boolean;
  /** Tracks whether a Base Skin layer has been edited/replaced since blank creation. */
  isModified?: boolean;
  /** Layer kind — omitted or 'paint' for standard raster layers, 'adjustment' for non-destructive adjustment layers. */
  type?: 'paint' | 'adjustment';
  adjustmentType?: AdjustmentType;
  recolor?: RecolorParams;
  curves?: CurvesParams;
  hsv?: HsvParams;
  tone?: ToneParams;
  /** Whether the layer mask is active (defaults to true when omitted). */
  maskEnabled?: boolean;
  /** Whether the grayscale mask overlay preview is shown in the 2D canvas. */
  maskVisible?: boolean;
  /** Whether the layer mask is inverted during evaluation. */
  maskInverted?: boolean;
}

export interface AdjustmentLayerMeta extends SkinLayer {
  type: 'adjustment';
  adjustmentType: AdjustmentType;
}

export interface LayerSnapshot {
  layer: SkinLayer;
  buffer: Uint8ClampedArray;
  maskBuffer?: Uint8ClampedArray;
}

export interface LayerState {
  id: LayerId;
  name: string;
  visible: boolean;
  opacity: number; // 0 to 1
  locked: boolean;
}

export interface SelectionRect {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Optional arbitrary pixel mask (width 64 * height, 1 = selected) for freehand & boolean selections */
  mask?: Uint8Array;
}

export interface RGBA {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface PixelChange {
  index: number; // flat pixel index (y * width + x)
  oldR: number;
  oldG: number;
  oldB: number;
  oldA: number;
  newR: number;
  newG: number;
  newB: number;
  newA: number;
}

export interface PixelBatchPart {
  layerId: string;
  changes: PixelChange[];
  prevIsModified?: boolean;
  nextIsModified?: boolean;
}

export type HistoryEntry =
  | {
      /** One undo step covering pixel changes on several layers (e.g. all visible raster layers). */
      kind: 'pixels-batch';
      id: number;
      label: string;
      parts: PixelBatchPart[];
    }
  | {
      kind: 'pixels';
      id: number;
      label: string;
      layerId: string;
      changes: PixelChange[];
      prevIsModified?: boolean;
      nextIsModified?: boolean;
      isMask?: boolean;
    }
  | {
      kind: 'layer-add';
      id: number;
      label: string;
      index: number;
      snapshot: LayerSnapshot;
      prevSelectedLayerId: string;
      nextSelectedLayerId: string;
    }
  | {
      kind: 'layer-delete';
      id: number;
      label: string;
      index: number;
      snapshot: LayerSnapshot;
      prevSelectedLayerId: string;
      nextSelectedLayerId: string;
    }
  | {
      kind: 'layer-meta';
      id: number;
      label: string;
      layerId: string;
      before: Partial<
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
      after: Partial<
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
    }
  | {
      kind: 'layer-reorder';
      id: number;
      label: string;
      beforeOrder: string[];
      afterOrder: string[];
    }
  | {
      kind: 'layer-replace';
      id: number;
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
      id: number;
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
      id: number;
      label: string;
      layerId: string;
      beforeMask?: Uint8ClampedArray;
      afterMask?: Uint8ClampedArray;
      beforeMeta: Partial<Pick<SkinLayer, 'maskEnabled' | 'maskVisible' | 'maskInverted'>>;
      afterMeta: Partial<Pick<SkinLayer, 'maskEnabled' | 'maskVisible' | 'maskInverted'>>;
      beforeActiveMaskLayerId: string | null;
      afterActiveMaskLayerId: string | null;
    };

export interface MirrorSettings {
  enabled: boolean;
  horizontal: boolean; // Left <-> Right body symmetry
  vertical: boolean;   // Top <-> Bottom within same UV face
}

export interface ToolSettings {
  brushSize: number;      // 1 to 8 px
  brushOpacity: number;   // 0.05 to 1
  brushHardness: number;  // 0.1 to 1
  brushStrength: number;  // 0.05 to 1 (blend, smudge)
  brushSpacing: number;   // 1 to 8 px (texture, stamp spacing)
  brushRotation: number;  // 0 to 360 deg (texture / manual)
  bucketTolerance: number;// 0 to 100
  rectFilled: boolean;
  mirror: MirrorSettings;

  // Shared brush orientation system
  brushOrientation: BrushOrientationMode;
  orientationOverrides: Partial<Record<ToolId, BrushOrientationMode>>;

  // Blending brush
  blendMode: BlendBrushMode;

  // Shading brush
  shadingMode: ShadingMode;
  shadingIntensity: number; // 0.05 to 1
  shadingDirection: ShadingDirection;
  shadingAngle: number;     // 0 to 360 deg when direction === 'custom'

  // Clone brush
  cloneOrientation: CloneOrientationMode;
  cloneManualRotation: 0 | 90 | 180 | 270;

  // Dithering brush
  ditherPattern: DitherPatternId;
  ditherCustomMatrix: number[]; // 4x4 (16 entries of 0 | 1)

  // Texture / Pattern Stamp brush
  texturePattern: TexturePatternId;
  textureScale: number;         // 1 to 3
  textureFlipH: boolean;
  textureFlipV: boolean;
  textureCustomMatrix: number[]; // 5x5 (25 entries of 0 | 1)
  textureCustomStamp: TextureCustomStamp | null;

  // Outline brush
  outlineUseFg: boolean;
  outlineColor: string;
  outlineThickness: number;     // 1 to 3
  outlinePlacement: OutlinePlacement;
  outlineAlphaThreshold: number; // 1 to 255

  // Cluster brush
  clusterShape: ClusterShapeId;
  clusterSize: number;          // 2 to 7
  clusterCustomMatrix: number[]; // 5x5 (25 entries of 0 | 1)

  // Edge Highlight brush
  edgeHighlightMode: EdgeHighlightMode;
  edgeHighlightDirection: EdgeHighlightDirection;
  edgeHighlightIntensity: number; // 0.05 to 1
  edgeHighlightThreshold: number; // 10 to 200

  // Pixel Scatter brush
  scatterDensity: number;        // 0.1 to 1
  scatterSpacing: number;        // 1 to 6
  scatterFragmentSize: 1 | 2 | 3;
  scatterRandomness: number;     // 0 to 1
  scatterColorVariation: number; // 0 to 1
  scatterSeed: number;

  // Palette Remap brush
  paletteRemapRules: PaletteRemapRule[];
  paletteRemapTolerance: number; // 0 to 100
  paletteRemapPreserveLuminance: boolean;

  // Selection & Fill brush
  selectionShape: SelectionShapeMode;
  selectionCombine: SelectionCombineMode;
  // Magic Wand
  wandTolerance: number;       // 0 to 100
  wandContiguous: boolean;

  // Replace color brush
  replaceTolerance: number;     // 0 to 100
  replaceBodyPartOnly: boolean;

  // Gradient brush
  gradientType: GradientType;
  gradientColorMode: GradientColorMode;
  gradientStops: GradientStop[];

  // Noise brush
  noiseIntensity: number;       // 0.05 to 1
  noiseDensity: number;         // 0.1 to 1
  noisePreserveColor: boolean;
}

export interface BrushPreset {
  id: string;
  name: string;
  tool: ToolId;
  settings: Partial<ToolSettings>;
  updatedAt: number;
}

export interface LightingSettings {
  preset: LightingPreset;
  keyIntensity: number;
  ambientIntensity: number;
  rimIntensity: number;
  lightAngle: number; // degrees 0-360
}

export interface ViewportSettings {
  showGrid: boolean;
  showAxes: boolean;
  showPixelGrid3d: boolean;
  pixelGridOpacity3d: number; // 0.05 to 1
  backgroundPreset: BackgroundPreset;
  customBackground: string;
  interactionMode: ViewportInteractionMode;
  pose: CharacterPose;
  outerInflation: number; // 0 = exact MC, up to 1.5 exploded preview
}

export interface EditorStateConfig {
  zoom2d: number;
  showPixelGrid2d: boolean;
  showRegionOutlines2d: boolean;
  showRegionLabels2d: boolean;
  activeBodyPart: BodyPartId | null;
  layout: WorkspaceLayout;
  showNewSkinDialog: boolean;
  showImportDialog: boolean;
  showExportDialog: boolean;
}
