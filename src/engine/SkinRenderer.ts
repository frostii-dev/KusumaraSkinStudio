import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type {
  AnimationMode,
  BodyPartId,
  BodyPartLayerVisibility,

  CameraViewPreset,
  CharacterPose,
  CloneSourcePoint,
  FaceId,
  LayerId,
  LightingSettings,
  SkinFormat,
  SkinModelType,
  ToolId,
  ViewportInteractionMode,
  ViewportSettings,
} from '../types/skin';
import type { Grid3dAppearance } from './viewportAppearance';
import {
  computeTransitionBlendAlpha,
  sampleAnimationRig,
  TURNTABLE_RAD_PER_SEC,
} from './animations';
import {
  ALL_FACES,
  ATLAS_SIZE,
  atlasUvToSkinPixel,
  buildLayerAtlasLayout,
  type LayerAtlasLayout,
  packLayerIntoAtlas,
} from './atlasBuilder';
import { applyLayerOpacity, getSkinHeight, upgradeLegacyToModern } from './SkinTexture';
import { findUVRectAt, getBoxFaceUvCorners, getPartDimensions } from './SkinUV';
import { computeBrushFaceOverlay } from './brushCursor';
import {
  createDefaultPartLayerVisibility,
  isPartLayerMeshVisible,
} from './partVisibility';
import {
  computeGroundedOffsetPx,
  DEFAULT_POSE_ID,
  eulerDegToRad,
  getArmMeshOffsetYPx,
  getArmPivotYPx,
  getPosePreset,
  type Vec3,
} from './poses';
import {
  type HoverSurfaceTarget,
  normalizeOpaqueHex,
  resolve3dHitTo2dPixel,
} from './hoverSync';
import {
  CAPE_DEPTH_PX,
  CAPE_HEIGHT_PX,
  CAPE_WIDTH_PX,
  computeCapePivotZPx,
  getCapeBoxFaceUvCorners,
  getCapeThreeFaceUVCoords,
  sampleCapeKinematics,
} from './capeGeometry';
import { CapeTextureCache } from './capeTextureCache';

export interface PickResult {
  x: number;
  y: number;
  part: BodyPartId;
  layer: LayerId;
  face: FaceId;
  localX: number;
  localY: number;
  slotW: number;
  slotH: number;
  sourceFaceRect?: { x: number; y: number; w: number; h: number };
  localPoint: [number, number, number];
  boxDims: [number, number, number];
  worldPoint: [number, number, number];
  worldNormal: [number, number, number];
  localNormal: [number, number, number];
}

export interface HoverCursorOptions {
  brushSize: number;
  colorHex: string;
  toolMode: 'paint' | 'erase' | 'eyedropper';
  tool?: ToolId;
}

const _basisMatrix = new THREE.Matrix4();
const _uVec = new THREE.Vector3();
const _vVec = new THREE.Vector3();
const _nVec = new THREE.Vector3();
const _localPt = new THREE.Vector3();
const _localNormal = new THREE.Vector3();

const _targetCamPos = new THREE.Vector3();
const _targetLookAt = new THREE.Vector3();
const _ndc = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();

// Minecraft scale: 1 pixel = 1/16 unit (exact IEEE 754 binary float: 0.0625)
const PX = 1 / 16;

// Distinct non-coplanar outer-layer expansions (in pixel units) so adjacent outer boxes
// (jacket vs sleeves, jacket vs pants, leftPants vs rightPants) never intersect on coplanar
// faces or trigger Z-fighting / black intersection hairlines from any angle.
const OUTER_INFLATE_PX: Record<BodyPartId, number> = {
  head: 0.5,
  body: 0.28,
  rightArm: 0.24,
  leftArm: 0.245,
  rightLeg: 0.22,
  leftLeg: 0.23,
};

function createMinecraftBoxGeometry(
  wPx: number,
  hPx: number,
  dPx: number,
  part: BodyPartId,
  layer: LayerId,
  layout: LayerAtlasLayout,
  inflatePx: number,
): THREE.BoxGeometry {
  const geom = new THREE.BoxGeometry(
    (wPx + inflatePx * 2) * PX,
    (hPx + inflatePx * 2) * PX,
    (dPx + inflatePx * 2) * PX,
    1,
    1,
    1,
  );

  const uvs = geom.attributes.uv as THREE.BufferAttribute;

  for (let faceIdx = 0; faceIdx < 6; faceIdx++) {
    const face = ALL_FACES[faceIdx];
    const slot = layout.byKey.get(`${part}:${face}`);
    const [u0, v0, u1, v1] = slot ? slot.uv : [0, 0, 0, 0];
    const corners = getBoxFaceUvCorners(face);
    const baseVertex = faceIdx * 4;
    for (let v = 0; v < 4; v++) {
      const [uNorm, vNorm] = corners[v];
      uvs.setXY(baseVertex + v, uNorm ? u1 : u0, vNorm ? v1 : v0);
    }
  }
  uvs.needsUpdate = true;

  // Verify vertex normals are exact unit length and clean
  const normals = geom.attributes.normal as THREE.BufferAttribute;
  normals.needsUpdate = true;

  geom.userData.part = part;
  geom.userData.layer = layer;
  return geom;
}

function createCapeBoxGeometry(): THREE.BoxGeometry {
  const geom = new THREE.BoxGeometry(
    CAPE_WIDTH_PX * PX,
    CAPE_HEIGHT_PX * PX,
    CAPE_DEPTH_PX * PX,
    1,
    1,
    1,
  );
  const uvs = geom.attributes.uv as THREE.BufferAttribute;
  const faceUvCoords = getCapeThreeFaceUVCoords(0.03);

  for (let faceIdx = 0; faceIdx < 6; faceIdx++) {
    const face = ALL_FACES[faceIdx];
    const [u0, v0, u1, v1] = faceUvCoords[face];
    const corners = getCapeBoxFaceUvCorners(face);
    const baseVertex = faceIdx * 4;
    for (let v = 0; v < 4; v++) {
      const [uNorm, vNorm] = corners[v];
      uvs.setXY(baseVertex + v, uNorm ? u1 : u0, vNorm ? v1 : v0);
    }
  }
  uvs.needsUpdate = true;
  (geom.attributes.normal as THREE.BufferAttribute).needsUpdate = true;
  return geom;
}

const PIXEL_GRID_EPS_PX = 0.018; // ~0.001125 world units outside mesh surface (below 0.0025 cursor offset)

function createPixelGridBoxGeometry(
  wPx: number,
  hPx: number,
  dPx: number,
  part: BodyPartId,
  layer: LayerId,
  layout: LayerAtlasLayout,
  inflatePx: number,
): THREE.BoxGeometry {
  const geom = createMinecraftBoxGeometry(
    wPx,
    hPx,
    dPx,
    part,
    layer,
    layout,
    inflatePx + PIXEL_GRID_EPS_PX,
  );

  // Per-face pixel-space UV attribute (0..slot.w x 0..slot.h) for crisp texel-aligned grid lines
  const pixelUvs = new Float32Array(24 * 2);
  for (let faceIdx = 0; faceIdx < 6; faceIdx++) {
    const face = ALL_FACES[faceIdx];
    const slot = layout.byKey.get(`${part}:${face}`);
    const w = slot ? slot.w : 1;
    const h = slot ? slot.h : 1;
    const corners = getBoxFaceUvCorners(face);
    const offset = faceIdx * 8;
    for (let v = 0; v < 4; v++) {
      const [uNorm, vNorm] = corners[v];
      pixelUvs[offset + v * 2] = uNorm ? w : 0;
      pixelUvs[offset + v * 2 + 1] = vNorm ? h : 0;
    }
  }
  geom.setAttribute('aPixelUv', new THREE.BufferAttribute(pixelUvs, 2));
  return geom;
}

const PIXEL_GRID_VERTEX_SHADER = /* glsl */ `
  in vec2 aPixelUv;
  out vec2 vUv;
  out vec2 vPixelUv;

  void main() {
    vUv = uv;
    vPixelUv = aPixelUv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const PIXEL_GRID_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform sampler2D uMap;
  uniform float uOpacity;
  uniform float uRespectAlpha;
  uniform float uThickness;
  uniform float uUseColor;
  uniform vec3 uColor;
  uniform float uAutoFade;

  in vec2 vUv;
  in vec2 vPixelUv;
  out vec4 fragColor;

  void main() {
    vec4 texel = texture(uMap, vUv);
    if (uRespectAlpha > 0.5 && texel.a < 0.05) {
      discard;
    }

    vec2 fw = max(fwidth(vPixelUv), vec2(1e-4));
    vec2 dist = abs(fract(vPixelUv - 0.5) - 0.5) / fw;
    float nearest = min(dist.x, dist.y) / uThickness;
    float line = 1.0 - smoothstep(0.0, 1.15, nearest);

    // Far-away views: texels shrink below ~2 screen pixels, so fade the grid to avoid moire
    float fade = 1.0;
    if (uAutoFade > 0.5) {
      float texelPx = min(1.0 / fw.x, 1.0 / fw.y);
      fade = smoothstep(1.0, 2.5, texelPx);
    }

    float alpha = line * uOpacity * fade;
    if (alpha < 0.02) {
      discard;
    }

    // Adaptive ink by default: dark grid on bright texels, light grid on dark texels, neutral slate on transparent base
    vec3 lineColor;
    if (uUseColor > 0.5) {
      lineColor = uColor;
    } else if (texel.a < 0.05) {
      lineColor = vec3(0.45, 0.52, 0.62);
    } else {
      float lum = dot(texel.rgb, vec3(0.299, 0.587, 0.114));
      lineColor = lum > 0.24 ? vec3(0.06, 0.08, 0.11) : vec3(0.95, 0.97, 1.0);
    }

    fragColor = vec4(lineColor, alpha);
  }
`;

function createPixelGridMaterial(
  map: THREE.DataTexture,
  respectAlpha: boolean,
  opacity: number,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: PIXEL_GRID_VERTEX_SHADER,
    fragmentShader: PIXEL_GRID_FRAGMENT_SHADER,
    uniforms: {
      uMap: { value: map },
      uOpacity: { value: opacity },
      uRespectAlpha: { value: respectAlpha ? 1.0 : 0.0 },
      uThickness: { value: 1 },
      uUseColor: { value: 0 },
      uColor: { value: new THREE.Color(1, 1, 1) },
      uAutoFade: { value: 0 },
    },
    transparent: true,
    depthTest: true,
    depthWrite: false,
    side: THREE.FrontSide,
  });
}

function createPixelDataTexture(pixels: Uint8ClampedArray): THREE.DataTexture {
  const tex = new THREE.DataTexture(pixels, ATLAS_SIZE, ATLAS_SIZE, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.anisotropy = 1; // Strictly 1 so drivers never multi-tap across neighboring texels
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.flipY = true;
  tex.premultiplyAlpha = false;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    4,
    size / 2,
    size / 2,
    size / 2,
  );
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.22)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function detectSoftwareGl(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class SkinRenderer {
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly isSoftwareGl: boolean;
  private readonly pmremGenerator: THREE.PMREMGenerator;
  private readonly envTexture: THREE.Texture;

  private readonly keyLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly ambientLight: THREE.AmbientLight;

  private readonly gridHelper: THREE.GridHelper;
  private readonly axesHelper: THREE.AxesHelper;
  private readonly shadowDisc: THREE.Mesh;
  private readonly shadowTexture: THREE.CanvasTexture;

  private readonly characterRoot: THREE.Group;
  private readonly upperBodyGroup: THREE.Group;
  private readonly headGroup: THREE.Group;
  private readonly bodyGroup: THREE.Group;
  private readonly rightArmGroup: THREE.Group;
  private readonly leftArmGroup: THREE.Group;
  private readonly rightLegGroup: THREE.Group;
  private readonly leftLegGroup: THREE.Group;

  private readonly baseAtlasPixels: Uint8ClampedArray;
  private readonly baseTexture: THREE.DataTexture;
  private readonly baseMaterial: THREE.MeshStandardMaterial;
  private readonly baseFlatMaterial: THREE.MeshBasicMaterial;
  private readonly baseGridMaterial: THREE.ShaderMaterial;
  private baseLayout: LayerAtlasLayout;

  private readonly outerAtlasPixels: Uint8ClampedArray;
  private readonly outerTexture: THREE.DataTexture;
  private readonly outerMaterial: THREE.MeshStandardMaterial;
  private readonly outerFlatMaterial: THREE.MeshBasicMaterial;
  private readonly outerGridMaterial: THREE.ShaderMaterial;
  private outerLayout: LayerAtlasLayout;

  private readonly baseMeshes: Map<BodyPartId, THREE.Mesh> = new Map();
  private readonly outerMeshes: Map<BodyPartId, THREE.Mesh> = new Map();
  private readonly gridBaseMeshes: Map<BodyPartId, THREE.Mesh> = new Map();
  private readonly gridOuterMeshes: Map<BodyPartId, THREE.Mesh> = new Map();
  private readonly cursorGroup: THREE.Group;
  private readonly cursorFill: THREE.Mesh;
  private readonly cursorFillMat: THREE.MeshBasicMaterial;
  private readonly cursorOutline: THREE.LineLoop;
  private readonly cursorOutlineMat: THREE.LineBasicMaterial;
  private readonly cursorGrid: THREE.LineSegments;
  private readonly cursorGridMat: THREE.LineBasicMaterial;
  private readonly cloneMarkerGroup: THREE.Group;
  private readonly cloneMarkerOutline: THREE.LineLoop;
  private readonly cloneMarkerCross: THREE.LineSegments;
  private currentCloneSource: CloneSourcePoint | null = null;
  private lastBrushKey = '';
  private lastBaseAlphaBuffer: Uint8ClampedArray | null = null;
  private lastOuterAlphaBuffer: Uint8ClampedArray | null = null;

  // Preview-Only 3D Cape Rig (attached to upperBodyGroup behind torso, excluded from skin raycasts/exports)
  private readonly capePivotGroup: THREE.Group;
  private readonly capeGeometry: THREE.BoxGeometry;
  private readonly capeMaterial: THREE.MeshStandardMaterial;
  private readonly capeFlatMaterial: THREE.MeshBasicMaterial;
  private readonly capeMesh: THREE.Mesh;
  private readonly capeTextureCache = new CapeTextureCache(32);
  private capeEquipped = false;
  private capeAnimated = true;
  private capeTimeSec = 0;
  private capeRequestSeq = 0;
  private currentCapePitchDeg = 7.5;
  private currentCapeRollDeg = 0;
  private currentCapeYawDeg = 0;

  private currentModel: SkinModelType = 'classic';
  private currentFormat: SkinFormat = '64x64';
  private currentInflation = 0;
  private currentActiveLayer: LayerId = 'base';
  private currentShowBase = true;
  private currentShowOuter = true;
  private currentShowPixelGrid3d = false;
  private currentLightingPreset: LightingSettings['preset'] = 'flat';
  private currentPartLayerVisibility: BodyPartLayerVisibility =
    createDefaultPartLayerVisibility();
  private currentPose: CharacterPose = DEFAULT_POSE_ID;
  private poseTransitionActive = false;
  private lastPoseTime = 0;
  private readonly targetPoseQuats = {
    upperBody: new THREE.Quaternion(),
    head: new THREE.Quaternion(),
    rightArm: new THREE.Quaternion(),
    leftArm: new THREE.Quaternion(),
    rightLeg: new THREE.Quaternion(),
    leftLeg: new THREE.Quaternion(),
  };
  private readonly targetRightArmPos = new THREE.Vector3();
  private readonly targetLeftArmPos = new THREE.Vector3();
  private targetRootY = 0;
  private readonly _tempEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly customBackgroundColor = new THREE.Color();

  private animationMode: AnimationMode = 'none';
  private animationPlaying = true;
  private animationSpeed = 1;
  private animationTimeSec = 0;
  private turntableEnabled = false;
  private turntableSuspended = false;
  private lastAnimTickMs = 0;
  private animBlendActive = false;
  private animBlendElapsedSec = 0;
  private readonly animBlendFromQuats = {
    upperBody: new THREE.Quaternion(),
    head: new THREE.Quaternion(),
    rightArm: new THREE.Quaternion(),
    leftArm: new THREE.Quaternion(),
    rightLeg: new THREE.Quaternion(),
    leftLeg: new THREE.Quaternion(),
  };
  private readonly animBlendFromRightArmPos = new THREE.Vector3();
  private readonly animBlendFromLeftArmPos = new THREE.Vector3();
  private animBlendFromRootY = 0;
  private readonly _animTargetQuats = {
    upperBody: new THREE.Quaternion(),
    head: new THREE.Quaternion(),
    rightArm: new THREE.Quaternion(),
    leftArm: new THREE.Quaternion(),
    rightLeg: new THREE.Quaternion(),
    leftLeg: new THREE.Quaternion(),
  };
  private readonly _animTargetRightArmPos = new THREE.Vector3();
  private readonly _animTargetLeftArmPos = new THREE.Vector3();

  private renderBusy = false;
  private renderDirty = false;
  private frameId = 0;
  private disposed = false;
  private lastRootYAttr = '';

  // Camera transition state
  private cameraTransitionActive = false;
  private lastTransitionTime = 0;
  private readonly desiredCamPos = new THREE.Vector3(2.65, 1.55, 4.9);
  private readonly desiredLookAt = new THREE.Vector3(0, 0.92, 0);

  private resizeObserver: ResizeObserver;

  constructor(container: HTMLElement) {
    this.container = container;
    this.isSoftwareGl = detectSoftwareGl();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setClearColor(0x121417, 1);

    const rect = container.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    this.renderer.setSize(width, height, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.setAttribute('data-testid', 'skin-3d-canvas');
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x121417);

    // Studio environment texture (disabled in Flat lighting mode for exact untinted color accuracy)
    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.envTexture = this.pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = null;
    this.scene.environmentIntensity = 0;

    this.camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 60);
    this.camera.position.set(2.65, 1.55, 4.9);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0.92, 0);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 1.15;
    this.controls.maxDistance = 10.5;
    this.controls.maxPolarAngle = Math.PI * 0.92;
    this.controls.minPolarAngle = 0.08;
    this.controls.enablePan = true;
    this.controls.addEventListener('change', () => this.requestRender());
    this.controls.addEventListener('start', () => {
      this.cameraTransitionActive = false;
    });
    this.controls.update();

    // Balanced 3-point lighting rig (warm key, cool hemisphere fill, crisp rim)
    this.hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x2a2f38, 0.78);
    this.scene.add(this.hemiLight);

    this.ambientLight = new THREE.AmbientLight(0xffffff, 0.28);
    this.scene.add(this.ambientLight);

    this.keyLight = new THREE.DirectionalLight(0xfff5e4, 1.65);
    this.keyLight.position.set(3.2, 5.2, 4.0);
    this.keyLight.castShadow = !this.isSoftwareGl;
    if (this.keyLight.castShadow) {
      this.keyLight.shadow.mapSize.width = 1024;
      this.keyLight.shadow.mapSize.height = 1024;
      this.keyLight.shadow.camera.near = 0.5;
      this.keyLight.shadow.camera.far = 16;
      const d = 2.4;
      this.keyLight.shadow.camera.left = -d;
      this.keyLight.shadow.camera.right = d;
      this.keyLight.shadow.camera.top = d;
      this.keyLight.shadow.camera.bottom = -d;
      this.keyLight.shadow.bias = -0.0008;
      this.keyLight.shadow.normalBias = 0.015;
    }
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(0xbbe6ff, 0.75);
    this.rimLight.position.set(-3.0, 2.8, -3.5);
    this.scene.add(this.rimLight);

    // Subtle ground grid and soft contact shadow disc (disjoint Y offsets prevent Z-fighting)
    this.gridHelper = new THREE.GridHelper(6, 12, 0x3b4452, 0x242a34);
    this.gridHelper.position.y = -0.002;
    this.scene.add(this.gridHelper);

    this.axesHelper = new THREE.AxesHelper(1.4);
    this.axesHelper.position.set(0, 0.015, 0);
    this.axesHelper.visible = false;
    this.scene.add(this.axesHelper);

    this.shadowTexture = createContactShadowTexture();
    const shadowGeo = new THREE.PlaneGeometry(1.85, 1.85);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: this.shadowTexture,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    });
    this.shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
    this.shadowDisc.position.y = 0.002;
    this.scene.add(this.shadowDisc);

    // Padded 128x128 DataTextures with 1-texel extruded border gutters & RGB alpha dilation
    this.baseLayout = buildLayerAtlasLayout('base', this.currentModel);
    this.outerLayout = buildLayerAtlasLayout('outer', this.currentModel);

    this.baseAtlasPixels = new Uint8ClampedArray(ATLAS_SIZE * ATLAS_SIZE * 4);
    this.baseTexture = createPixelDataTexture(this.baseAtlasPixels);
    this.baseMaterial = new THREE.MeshStandardMaterial({
      map: this.baseTexture,
      color: 0xffffff,
      roughness: 0.9,
      metalness: 0.0,
      transparent: false,
      alphaTest: 0,
      depthWrite: true,
      side: THREE.FrontSide,
    });
    this.baseFlatMaterial = new THREE.MeshBasicMaterial({
      map: this.baseTexture,
      color: 0xffffff,
      transparent: false,
      alphaTest: 0,
      depthWrite: true,
      side: THREE.FrontSide,
      toneMapped: false,
    });
    this.baseGridMaterial = createPixelGridMaterial(this.baseTexture, false, 0.4);

    this.outerAtlasPixels = new Uint8ClampedArray(ATLAS_SIZE * ATLAS_SIZE * 4);
    this.outerTexture = createPixelDataTexture(this.outerAtlasPixels);
    // No polygonOffset hack — outer boxes use non-coplanar geometric expansion.
    this.outerMaterial = new THREE.MeshStandardMaterial({
      map: this.outerTexture,
      color: 0xffffff,
      roughness: 0.85,
      metalness: 0.0,
      transparent: false,
      alphaTest: 0.5,
      depthWrite: true,
      side: THREE.DoubleSide,
    });
    this.outerFlatMaterial = new THREE.MeshBasicMaterial({
      map: this.outerTexture,
      color: 0xffffff,
      transparent: false,
      alphaTest: 0.5,
      depthWrite: true,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.outerGridMaterial = createPixelGridMaterial(this.outerTexture, true, 0.4);

    // Character skeletal hierarchy (exact Minecraft joints grounded flush at y = 0).
    // upperBodyGroup pivots at the waist (y = 12px) so torso rotation carries head and
    // both arms together naturally with zero shoulder or neck separation.
    this.characterRoot = new THREE.Group();
    this.upperBodyGroup = new THREE.Group();
    this.upperBodyGroup.position.set(0, 12 * PX, 0);
    this.upperBodyGroup.rotation.order = 'YXZ';

    this.headGroup = new THREE.Group();
    this.headGroup.position.set(0, 12 * PX, 0);
    this.headGroup.rotation.order = 'YXZ';

    this.bodyGroup = new THREE.Group();
    this.bodyGroup.position.set(0, 6 * PX, 0);
    this.bodyGroup.rotation.order = 'YXZ';

    this.rightArmGroup = new THREE.Group();
    this.rightArmGroup.rotation.order = 'YXZ';
    this.leftArmGroup = new THREE.Group();
    this.leftArmGroup.rotation.order = 'YXZ';

    this.upperBodyGroup.add(
      this.bodyGroup,
      this.headGroup,
      this.rightArmGroup,
      this.leftArmGroup,
    );

    this.rightLegGroup = new THREE.Group();
    this.rightLegGroup.position.set(-2 * PX, 12 * PX, 0);
    this.rightLegGroup.rotation.order = 'YXZ';

    this.leftLegGroup = new THREE.Group();
    this.leftLegGroup.position.set(2 * PX, 12 * PX, 0);
    this.leftLegGroup.rotation.order = 'YXZ';

    // Cape attaches to the shoulder line on upperBodyGroup (-Z is behind the character)
    this.capePivotGroup = new THREE.Group();
    this.capePivotGroup.rotation.order = 'YXZ';
    this.capeGeometry = createCapeBoxGeometry();
    this.capeMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.9,
      metalness: 0.0,
      transparent: false,
      alphaTest: 0.5,
      depthWrite: true,
      side: THREE.DoubleSide,
    });
    this.capeFlatMaterial = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: false,
      alphaTest: 0.5,
      depthWrite: true,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.capeMesh = new THREE.Mesh(this.capeGeometry, this.capeFlatMaterial);
    this.capeMesh.position.set(0, -CAPE_HEIGHT_PX * 0.5 * PX, -CAPE_DEPTH_PX * 0.5 * PX);
    this.capeMesh.renderOrder = 1;
    this.capeMesh.visible = false;
    this.capeMesh.userData = { isCapePreview: true };
    this.capePivotGroup.add(this.capeMesh);
    this.upperBodyGroup.add(this.capePivotGroup);
    this.syncCapePivotPosition();

    this.characterRoot.add(
      this.upperBodyGroup,
      this.rightLegGroup,
      this.leftLegGroup,
    );
    this.scene.add(this.characterRoot);

    // Surface-aligned flat texel brush cursor (parented to the intersected mesh so it
    // hugs the exact pixel plane with zero floating or drift as the camera rotates).
    this.cursorGroup = new THREE.Group();
    this.cursorGroup.visible = false;
    this.cursorGroup.renderOrder = 10;

    const fillGeo = new THREE.PlaneGeometry(1, 1);
    this.cursorFillMat = new THREE.MeshBasicMaterial({
      color: 0xa3e635,
      transparent: false,
      opacity: 1,
      depthTest: true,
      depthWrite: true,
      side: THREE.FrontSide,
      toneMapped: false,
    });
    this.cursorFill = new THREE.Mesh(fillGeo, this.cursorFillMat);
    this.cursorGroup.add(this.cursorFill);

    const outlinePts = [
      new THREE.Vector3(-0.5, -0.5, 0.0005),
      new THREE.Vector3(0.5, -0.5, 0.0005),
      new THREE.Vector3(0.5, 0.5, 0.0005),
      new THREE.Vector3(-0.5, 0.5, 0.0005),
    ];
    const outlineGeo = new THREE.BufferGeometry().setFromPoints(outlinePts);
    this.cursorOutlineMat = new THREE.LineBasicMaterial({
      color: 0xf8fafc,
      transparent: false,
      opacity: 1,
      depthTest: true,
      depthWrite: true,
      toneMapped: false,
    });
    this.cursorOutline = new THREE.LineLoop(outlineGeo, this.cursorOutlineMat);
    this.cursorGroup.add(this.cursorOutline);

    const gridGeo = new THREE.BufferGeometry();
    this.cursorGridMat = new THREE.LineBasicMaterial({
      color: 0x0b0e14,
      transparent: true,
      opacity: 0.45,
      depthTest: true,
      depthWrite: false,
      toneMapped: false,
    });
    this.cursorGrid = new THREE.LineSegments(gridGeo, this.cursorGridMat);
    this.cursorGrid.visible = false;
    this.cursorGroup.add(this.cursorGrid);

    this.scene.add(this.cursorGroup);

    // Non-raycastable Clone source crosshair marker
    this.cloneMarkerGroup = new THREE.Group();
    this.cloneMarkerGroup.visible = false;
    this.cloneMarkerGroup.renderOrder = 11;

    const cloneBoxGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-0.52, -0.52, 0.0006),
      new THREE.Vector3(0.52, -0.52, 0.0006),
      new THREE.Vector3(0.52, 0.52, 0.0006),
      new THREE.Vector3(-0.52, 0.52, 0.0006),
    ]);
    const cloneLineMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.96,
      depthTest: true,
      depthWrite: false,
    });
    this.cloneMarkerOutline = new THREE.LineLoop(cloneBoxGeo, cloneLineMat);
    this.cloneMarkerGroup.add(this.cloneMarkerOutline);

    const cloneCrossGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-0.8, 0, 0.0006),
      new THREE.Vector3(0.8, 0, 0.0006),
      new THREE.Vector3(0, -0.8, 0.0006),
      new THREE.Vector3(0, 0.8, 0.0006),
    ]);
    this.cloneMarkerCross = new THREE.LineSegments(cloneCrossGeo, cloneLineMat);
    this.cloneMarkerGroup.add(this.cloneMarkerCross);
    this.scene.add(this.cloneMarkerGroup);

    this.rebuildCharacterMeshes();
    this.setPoseTargets(this.currentPose, true);
    this.syncRootYDebugAttr();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored);

    this.requestRender();
  }

  private handleContextLost = (e: Event) => {
    e.preventDefault();
  };

  private handleContextRestored = () => {
    this.requestRender();
  };

  private handleResize(): void {
    if (this.disposed) return;
    const rect = this.container.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    this.renderer.render(this.scene, this.camera);
    this.requestRender();
  }

  private disposeMapMeshes(map: Map<BodyPartId, THREE.Mesh>): void {
    map.forEach((mesh) => {
      if (this.cursorGroup.parent === mesh) {
        this.scene.add(this.cursorGroup);
        this.cursorGroup.visible = false;
      }
      if (this.cloneMarkerGroup.parent === mesh) {
        this.scene.add(this.cloneMarkerGroup);
        this.cloneMarkerGroup.visible = false;
      }
      mesh.parent?.remove(mesh);
      mesh.geometry.dispose();
    });
    map.clear();
  }

  private rebuildCharacterMeshes(): void {
    this.disposeMapMeshes(this.baseMeshes);
    this.disposeMapMeshes(this.outerMeshes);
    this.disposeMapMeshes(this.gridBaseMeshes);
    this.disposeMapMeshes(this.gridOuterMeshes);

    const model = this.currentModel;
    this.baseLayout = buildLayerAtlasLayout('base', model);
    this.outerLayout = buildLayerAtlasLayout('outer', model);

    const armW = model === 'slim' ? 3 : 4;
    const armOffsetX = (4 + armW / 2) * PX;
    const armPivotY = getArmPivotYPx(model);
    const armOffsetY = getArmMeshOffsetYPx(model) * PX;
    const effectivePoseId = this.animationMode === 'none' ? this.currentPose : DEFAULT_POSE_ID;
    const preset = getPosePreset(effectivePoseId);
    const raOff = preset.rightArmOffset ?? [0, 0, 0];
    const laOff = preset.leftArmOffset ?? [0, 0, 0];
    this.targetRightArmPos.set(
      -armOffsetX + raOff[0] * PX,
      (armPivotY + raOff[1]) * PX,
      raOff[2] * PX,
    );
    this.targetLeftArmPos.set(
      armOffsetX + laOff[0] * PX,
      (armPivotY + laOff[1]) * PX,
      laOff[2] * PX,
    );
    this.rightArmGroup.position.copy(this.targetRightArmPos);
    this.leftArmGroup.position.copy(this.targetLeftArmPos);

    const extra = this.currentInflation * 0.5;
    const isFlat = this.currentLightingPreset === 'flat';
    const activeBaseMat = isFlat ? this.baseFlatMaterial : this.baseMaterial;
    const activeOuterMat = isFlat ? this.outerFlatMaterial : this.outerMaterial;

    const specs: Array<{
      part: BodyPartId;
      group: THREE.Group;
      offsetY: number;
    }> = [
      { part: 'head', group: this.headGroup, offsetY: 4 * PX },
      { part: 'body', group: this.bodyGroup, offsetY: 0 },
      { part: 'rightArm', group: this.rightArmGroup, offsetY: armOffsetY },
      { part: 'leftArm', group: this.leftArmGroup, offsetY: armOffsetY },
      { part: 'rightLeg', group: this.rightLegGroup, offsetY: -6 * PX },
      { part: 'leftLeg', group: this.leftLegGroup, offsetY: -6 * PX },
    ];

    for (const spec of specs) {
      const dims = getPartDimensions(spec.part, model);
      const baseVisible = isPartLayerMeshVisible(
        this.currentShowBase,
        this.currentPartLayerVisibility.inner[spec.part],
      );
      const outerVisible = isPartLayerMeshVisible(
        this.currentShowOuter,
        this.currentPartLayerVisibility.outer[spec.part],
      );

      const baseGeo = createMinecraftBoxGeometry(
        dims.width,
        dims.height,
        dims.depth,
        spec.part,
        'base',
        this.baseLayout,
        0,
      );
      const baseMesh = new THREE.Mesh(baseGeo, activeBaseMat);
      baseMesh.position.y = spec.offsetY;
      baseMesh.castShadow = !this.isSoftwareGl && !isFlat;
      baseMesh.receiveShadow = !this.isSoftwareGl && !isFlat;
      baseMesh.renderOrder = 0;
      baseMesh.userData = { part: spec.part, layer: 'base' };
      baseMesh.visible = baseVisible;
      spec.group.add(baseMesh);
      this.baseMeshes.set(spec.part, baseMesh);

      const outerInflate = OUTER_INFLATE_PX[spec.part] + extra;
      const outerGeo = createMinecraftBoxGeometry(
        dims.width,
        dims.height,
        dims.depth,
        spec.part,
        'outer',
        this.outerLayout,
        outerInflate,
      );
      const outerMesh = new THREE.Mesh(outerGeo, activeOuterMat);
      outerMesh.position.y = spec.offsetY;
      outerMesh.castShadow = !this.isSoftwareGl && !isFlat;
      outerMesh.receiveShadow = !this.isSoftwareGl && !isFlat;
      outerMesh.renderOrder = 1;
      outerMesh.userData = { part: spec.part, layer: 'outer' };
      outerMesh.visible = outerVisible;
      spec.group.add(outerMesh);
      this.outerMeshes.set(spec.part, outerMesh);

      // Non-raycastable UV-aligned 3D pixel grid overlays
      const baseGridGeo = createPixelGridBoxGeometry(
        dims.width,
        dims.height,
        dims.depth,
        spec.part,
        'base',
        this.baseLayout,
        0,
      );
      const baseGridMesh = new THREE.Mesh(baseGridGeo, this.baseGridMaterial);
      baseGridMesh.position.y = spec.offsetY;
      baseGridMesh.renderOrder = 2;
      baseGridMesh.visible = this.currentShowPixelGrid3d && baseVisible;
      spec.group.add(baseGridMesh);
      this.gridBaseMeshes.set(spec.part, baseGridMesh);

      const outerGridGeo = createPixelGridBoxGeometry(
        dims.width,
        dims.height,
        dims.depth,
        spec.part,
        'outer',
        this.outerLayout,
        outerInflate,
      );
      const outerGridMesh = new THREE.Mesh(outerGridGeo, this.outerGridMaterial);
      outerGridMesh.position.y = spec.offsetY;
      outerGridMesh.renderOrder = 3;
      outerGridMesh.visible = this.currentShowPixelGrid3d && outerVisible;
      spec.group.add(outerGridMesh);
      this.gridOuterMeshes.set(spec.part, outerGridMesh);
    }

    this.syncCloneSourceMarker();
    this.syncCapePivotPosition();
    this.syncCapeVisibility();
  }

  private syncCapePivotPosition(): void {
    const zPx = computeCapePivotZPx(
      this.currentShowOuter,
      this.currentInflation,
      OUTER_INFLATE_PX.body,
    );
    this.capePivotGroup.position.set(0, 12 * PX, zPx * PX);
  }

  private syncCapeVisibility(): void {
    // The cape is worn over the body's base skin, so it follows the body's inner visibility.
    this.capeMesh.visible = this.capeEquipped && this.currentPartLayerVisibility.inner.body;
  }

  private syncCapeTransform(dtSec: number, immediate: boolean): void {
    if (!this.capeEquipped) return;
    if (this.capeAnimated && dtSec > 0) {
      const speedMul = this.animationMode !== 'none' ? this.animationSpeed : 1;
      this.capeTimeSec += dtSec * speedMul;
    }
    const target = sampleCapeKinematics({
      poseId: this.currentPose,
      animationMode: this.animationMode,
      timeSec: this.animationMode !== 'none' ? this.animationTimeSec : this.capeTimeSec,
      capeAnimated: this.capeAnimated && (this.animationMode === 'none' || this.animationPlaying),
      showOuterLayer: this.currentShowOuter,
    });

    if (immediate || dtSec <= 0 || this.isSoftwareGl) {
      this.currentCapePitchDeg = target.pitchDeg;
      this.currentCapeRollDeg = target.rollDeg;
      this.currentCapeYawDeg = target.yawDeg;
    } else {
      const blend = 1 - Math.exp(-12 * dtSec);
      this.currentCapePitchDeg += (target.pitchDeg - this.currentCapePitchDeg) * blend;
      this.currentCapeRollDeg += (target.rollDeg - this.currentCapeRollDeg) * blend;
      this.currentCapeYawDeg += (target.yawDeg - this.currentCapeYawDeg) * blend;
    }

    this.capePivotGroup.rotation.set(
      THREE.MathUtils.degToRad(this.currentCapePitchDeg),
      THREE.MathUtils.degToRad(this.currentCapeYawDeg),
      THREE.MathUtils.degToRad(this.currentCapeRollDeg),
      'YXZ',
    );
  }

  public async setCapePreview(
    config:
      | { kind: 'none' }
      | { kind: 'official'; capeId: string; textureUrl: string }
      | { kind: 'custom'; name: string; width: number; height: number; pixels: Uint8ClampedArray },
    capeAnimated: boolean,
  ): Promise<void> {
    this.capeAnimated = capeAnimated;
    const seq = ++this.capeRequestSeq;

    if (config.kind === 'none') {
      this.capeEquipped = false;
      this.syncCapeVisibility();
      this.requestRender();
      return;
    }

    try {
      const entry =
        config.kind === 'custom'
          ? this.capeTextureCache.setFromPixels(
              `custom:${config.name}:${config.width}x${config.height}`,
              config.pixels,
              config.width,
              config.height,
            )
          : await this.capeTextureCache.loadFromUrl(
              `official:${config.capeId}`,
              config.textureUrl,
            );

      if (this.disposed || seq !== this.capeRequestSeq) return;

      if (this.capeMaterial.map !== entry.texture) {
        this.capeMaterial.map = entry.texture;
        this.capeMaterial.needsUpdate = true;
      }
      if (this.capeFlatMaterial.map !== entry.texture) {
        this.capeFlatMaterial.map = entry.texture;
        this.capeFlatMaterial.needsUpdate = true;
      }

      this.capeEquipped = true;
      this.syncCapePivotPosition();
      this.syncCapeVisibility();
      this.syncCapeTransform(0, true);
      this.lastAnimTickMs = performance.now();
      this.requestRender();
    } catch (err) {
      if (this.disposed || seq !== this.capeRequestSeq) return;
      console.error('Failed to load cape preview texture:', err);
      this.capeEquipped = false;
      this.syncCapeVisibility();
      this.requestRender();
      throw err;
    }
  }

  public setCapeAnimated(animated: boolean): void {
    if (this.capeAnimated === animated) return;
    this.capeAnimated = animated;
    if (!animated) {
      this.syncCapeTransform(0, true);
    } else {
      this.lastAnimTickMs = performance.now();
    }
    this.requestRender();
  }

  private applyEffectiveVisibility(): void {
    this.baseMeshes.forEach((mesh, part) => {
      const visible = isPartLayerMeshVisible(
        this.currentShowBase,
        this.currentPartLayerVisibility.inner[part],
      );
      mesh.visible = visible;
      const grid = this.gridBaseMeshes.get(part);
      if (grid) grid.visible = this.currentShowPixelGrid3d && visible;
    });
    this.outerMeshes.forEach((mesh, part) => {
      const visible = isPartLayerMeshVisible(
        this.currentShowOuter,
        this.currentPartLayerVisibility.outer[part],
      );
      mesh.visible = visible;
      const grid = this.gridOuterMeshes.get(part);
      if (grid) grid.visible = this.currentShowPixelGrid3d && visible;
    });

    this.syncCapePivotPosition();
    this.syncCapeVisibility();

    if (this.cursorGroup.parent && !this.cursorGroup.parent.visible) {
      this.cursorGroup.visible = false;
    }
    if (this.cloneMarkerGroup.parent && !this.cloneMarkerGroup.parent.visible) {
      this.cloneMarkerGroup.visible = false;
    }
  }

  /**
   * Immediately updates visibility of each body part's inner and outer geometry independently.
   * Hidden meshes are set invisible (not rendered and not raycast). Meshes are not rebuilt, the
   * skin texture is not modified, and the camera does not move.
   */
  public setPartVisibility(visibility: BodyPartLayerVisibility): void {
    this.currentPartLayerVisibility = {
      inner: { ...visibility.inner },
      outer: { ...visibility.outer },
    };
    this.applyEffectiveVisibility();
    this.lastBrushKey = '';
    this.requestRender();
  }

  private syncMaterialFlags(
    material: THREE.MeshStandardMaterial | THREE.MeshBasicMaterial,
    isOuter: boolean,
    hasAnyTransparency: boolean,
    hasSemiTransparency: boolean,
  ): void {
    let nextTransparent = false;
    let nextAlphaTest = 0;
    let nextSide: THREE.Side = THREE.FrontSide;

    if (!isOuter) {
      // Base layer: solid FrontSide when opaque (eliminates internal back-face dark seams),
      // crisp alpha cutout DoubleSide only when the user erases holes in the base skin.
      if (!hasAnyTransparency) {
        nextTransparent = false;
        nextAlphaTest = 0;
        nextSide = THREE.FrontSide;
      } else if (!hasSemiTransparency) {
        nextTransparent = false;
        nextAlphaTest = 0.5;
        nextSide = THREE.DoubleSide;
      } else {
        nextTransparent = true;
        nextAlphaTest = 0.02;
        nextSide = THREE.DoubleSide;
      }
    } else {
      // Outer layer: crisp hardware depth-tested cutout when opaque/transparent-cutout;
      // blend cleanly only when semi-transparent pixels (e.g. visor or opacity < 100%) exist.
      nextSide = THREE.DoubleSide;
      if (hasSemiTransparency) {
        nextTransparent = true;
        nextAlphaTest = 0.02;
      } else {
        nextTransparent = false;
        nextAlphaTest = 0.5;
      }
    }

    if (
      material.transparent !== nextTransparent ||
      material.alphaTest !== nextAlphaTest ||
      material.side !== nextSide
    ) {
      material.transparent = nextTransparent;
      material.alphaTest = nextAlphaTest;
      material.side = nextSide;
      material.needsUpdate = true;
    }
  }

  public updateSkinBuffers(
    baseBuffer: Uint8ClampedArray,
    outerBuffer: Uint8ClampedArray,
    format: SkinFormat,
    model: SkinModelType,
    baseVisible: boolean,
    baseOpacity: number,
    outerVisible: boolean,
    outerOpacity: number,
  ): void {
    const modelChanged = model !== this.currentModel;
    this.currentModel = model;
    this.currentFormat = format;

    if (modelChanged) {
      this.rebuildCharacterMeshes();
    }

    let renderBase = baseBuffer;
    let renderOuter = outerBuffer;

    if (format === '64x32') {
      const upgraded = upgradeLegacyToModern(baseBuffer, outerBuffer, model);
      renderBase = upgraded.base;
      renderOuter = upgraded.outer;
    }

    const prevBaseVisible = this.currentShowBase;
    const prevOuterVisible = this.currentShowOuter;
    this.currentShowBase = baseVisible;
    this.currentShowOuter = outerVisible;

    this.applyEffectiveVisibility();

    if (prevBaseVisible !== baseVisible || prevOuterVisible !== outerVisible) {
      this.lastBrushKey = '';
    }

    this.lastBaseAlphaBuffer = renderBase;
    this.lastOuterAlphaBuffer = renderOuter;

    const baseOut = applyLayerOpacity(renderBase, '64x64', baseVisible, baseOpacity);
    const outerOut = applyLayerOpacity(renderOuter, '64x64', outerVisible, outerOpacity);

    const basePacked = packLayerIntoAtlas(
      baseOut,
      '64x64',
      this.baseLayout,
      this.baseAtlasPixels,
    );
    const outerPacked = packLayerIntoAtlas(
      outerOut,
      '64x64',
      this.outerLayout,
      this.outerAtlasPixels,
    );

    this.syncMaterialFlags(
      this.baseMaterial,
      false,
      basePacked.hasAnyTransparency,
      basePacked.hasSemiTransparency,
    );
    this.syncMaterialFlags(
      this.baseFlatMaterial,
      false,
      basePacked.hasAnyTransparency,
      basePacked.hasSemiTransparency,
    );
    this.syncMaterialFlags(
      this.outerMaterial,
      true,
      outerPacked.hasAnyTransparency,
      outerPacked.hasSemiTransparency,
    );
    this.syncMaterialFlags(
      this.outerFlatMaterial,
      true,
      outerPacked.hasAnyTransparency,
      outerPacked.hasSemiTransparency,
    );

    this.baseTexture.needsUpdate = true;
    this.outerTexture.needsUpdate = true;

    this.requestRender();
  }

  /**
   * Recolors the scene background for a transient custom-background drag preview.
   * Reuses one THREE.Color so dragging does not allocate per pointer move.
   */
  public previewCustomBackground(hex: string): void {
    this.customBackgroundColor.set(hex);
    this.scene.background = this.customBackgroundColor;
    this.renderer.setClearColor(this.customBackgroundColor, 1);
    this.requestRender();
  }

  /**
   * Applies 3D pixel-grid appearance (colour, thickness, distance fade) through shader uniforms.
   * Only uniforms change: no mesh, geometry, or texture is rebuilt.
   */
  public setGrid3dAppearance(grid: Grid3dAppearance): void {
    for (const mat of [this.baseGridMaterial, this.outerGridMaterial]) {
      mat.uniforms.uThickness.value = grid.thickness;
      mat.uniforms.uAutoFade.value = grid.autoFade ? 1 : 0;
      mat.uniforms.uUseColor.value = grid.color ? 1 : 0;
      if (grid.color) (mat.uniforms.uColor.value as THREE.Color).set(grid.color);
    }
    this.requestRender();
  }

  public updateViewportSettings(settings: ViewportSettings, activeLayer: LayerId): void {
    this.gridHelper.visible = settings.showGrid;
    this.axesHelper.visible = settings.showAxes;
    this.currentActiveLayer = activeLayer;
    this.applyInteractionMode(settings.interactionMode);

    const pixelGridOpacity = Math.max(0.05, Math.min(1, settings.pixelGridOpacity3d));
    this.baseGridMaterial.uniforms.uOpacity.value = pixelGridOpacity;
    this.outerGridMaterial.uniforms.uOpacity.value = pixelGridOpacity;
    if (this.currentShowPixelGrid3d !== settings.showPixelGrid3d) {
      this.currentShowPixelGrid3d = settings.showPixelGrid3d;
      this.applyEffectiveVisibility();
    }

    if (settings.outerInflation !== this.currentInflation) {
      this.currentInflation = settings.outerInflation;
      this.rebuildCharacterMeshes();
    }

    if (settings.pose !== this.currentPose) {
      this.currentPose = settings.pose;
      // When animation is active, the animation rig owns all joint transforms
      if (this.animationMode === 'none') {
        this.setPoseTargets(settings.pose, this.isSoftwareGl);
      }
    }

    const allowShadowDisc = this.currentLightingPreset !== 'flat';
    switch (settings.backgroundPreset) {
      case 'graphite':
        this.scene.background = new THREE.Color(0x121417);
        this.renderer.setClearColor(0x121417, 1);
        this.shadowDisc.visible = allowShadowDisc;
        break;
      case 'studio':
        this.scene.background = new THREE.Color(0x23272f);
        this.renderer.setClearColor(0x23272f, 1);
        this.shadowDisc.visible = allowShadowDisc;
        break;
      case 'sky':
        this.scene.background = new THREE.Color(0x8bb8e8);
        this.renderer.setClearColor(0x8bb8e8, 1);
        this.shadowDisc.visible = allowShadowDisc;
        break;
      case 'checker':
        this.scene.background = null;
        this.renderer.setClearColor(0x000000, 0);
        this.shadowDisc.visible = false;
        break;
      case 'custom': {
        const c = new THREE.Color(settings.customBackground || '#121417');
        this.scene.background = c;
        this.renderer.setClearColor(c, 1);
        this.shadowDisc.visible = allowShadowDisc;
        break;
      }
    }

    this.requestRender();
  }

  public updateLighting(lighting: LightingSettings): void {
    const rad = (lighting.lightAngle * Math.PI) / 180;
    const radius = 5.1;
    this.keyLight.position.set(
      Math.sin(rad) * radius,
      5.0,
      Math.cos(rad) * radius,
    );

    const prevPreset = this.currentLightingPreset;
    this.currentLightingPreset = lighting.preset;
    const isFlat = lighting.preset === 'flat';

    if (isFlat) {
      // Pure uniform untinted illumination: exact 1:1 skin texture color reproduction
      this.renderer.toneMapping = THREE.NoToneMapping;
      this.renderer.toneMappingExposure = 1.0;
      this.scene.environment = null;
      this.scene.environmentIntensity = 0;
      this.keyLight.intensity = 0;
      this.ambientLight.intensity = 0;
      this.hemiLight.intensity = 0;
      this.rimLight.intensity = 0;
      this.keyLight.castShadow = false;
      this.shadowDisc.visible = false;
    } else if (lighting.preset === 'soft') {
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 0.96;
      this.scene.environment = this.envTexture;
      this.scene.environmentIntensity = 0.16;
      this.keyLight.color.setHex(0xffffff);
      this.keyLight.intensity = lighting.keyIntensity * 0.38;
      this.ambientLight.intensity = Math.max(0.45, lighting.ambientIntensity * 1.15);
      this.hemiLight.color.setHex(0xffffff);
      this.hemiLight.groundColor.setHex(0xc8cdd6);
      this.hemiLight.intensity = 0.62;
      this.rimLight.color.setHex(0xffffff);
      this.rimLight.intensity = lighting.rimIntensity * 0.18;
      this.keyLight.castShadow = false;
    } else {
      // Directional lighting
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 0.95;
      this.scene.environment = this.envTexture;
      this.scene.environmentIntensity = 0.22;
      this.keyLight.color.setHex(0xfff5e4);
      this.keyLight.intensity = lighting.keyIntensity * 0.85;
      this.ambientLight.intensity = lighting.ambientIntensity * 0.65;
      this.hemiLight.color.setHex(0xdbeafe);
      this.hemiLight.groundColor.setHex(0x2a2f38);
      this.hemiLight.intensity = 0.45;
      this.rimLight.color.setHex(0xbbe6ff);
      this.rimLight.intensity = lighting.rimIntensity * 0.5;
      this.keyLight.castShadow = !this.isSoftwareGl;
    }

    if (prevPreset !== lighting.preset || isFlat) {
      const baseMat = isFlat ? this.baseFlatMaterial : this.baseMaterial;
      const outerMat = isFlat ? this.outerFlatMaterial : this.outerMaterial;
      const capeMat = isFlat ? this.capeFlatMaterial : this.capeMaterial;
      const cast = !this.isSoftwareGl && lighting.preset === 'directional';
      this.baseMeshes.forEach((m) => {
        m.material = baseMat;
        m.castShadow = cast;
        m.receiveShadow = cast;
      });
      this.outerMeshes.forEach((m) => {
        m.material = outerMat;
        m.castShadow = cast;
        m.receiveShadow = cast;
      });
      this.capeMesh.material = capeMat;
      this.capeMesh.castShadow = cast;
      this.capeMesh.receiveShadow = cast;
    }

    this.requestRender();
  }

  private degToQuat(deg: Vec3, target: THREE.Quaternion): void {
    const [rx, ry, rz] = eulerDegToRad(deg);
    this._tempEuler.set(rx, ry, rz, 'YXZ');
    target.setFromEuler(this._tempEuler);
  }

  private setPoseTargets(poseId: CharacterPose, immediate: boolean): void {
    const preset = getPosePreset(poseId);
    const armW = this.currentModel === 'slim' ? 3 : 4;
    const armOffsetX = (4 + armW / 2) * PX;
    const armPivotY = getArmPivotYPx(this.currentModel);
    const raOff = preset.rightArmOffset ?? [0, 0, 0];
    const laOff = preset.leftArmOffset ?? [0, 0, 0];

    this.degToQuat(preset.upperBody, this.targetPoseQuats.upperBody);
    this.degToQuat(preset.head, this.targetPoseQuats.head);
    this.degToQuat(preset.rightArm, this.targetPoseQuats.rightArm);
    this.degToQuat(preset.leftArm, this.targetPoseQuats.leftArm);
    this.degToQuat(preset.rightLeg, this.targetPoseQuats.rightLeg);
    this.degToQuat(preset.leftLeg, this.targetPoseQuats.leftLeg);

    this.targetRightArmPos.set(
      -armOffsetX + raOff[0] * PX,
      (armPivotY + raOff[1]) * PX,
      raOff[2] * PX,
    );
    this.targetLeftArmPos.set(
      armOffsetX + laOff[0] * PX,
      (armPivotY + laOff[1]) * PX,
      laOff[2] * PX,
    );
    this.targetRootY = computeGroundedOffsetPx(preset.rightLeg, preset.leftLeg) * PX;

    if (immediate) {
      this.upperBodyGroup.quaternion.copy(this.targetPoseQuats.upperBody);
      this.headGroup.quaternion.copy(this.targetPoseQuats.head);
      this.rightArmGroup.quaternion.copy(this.targetPoseQuats.rightArm);
      this.leftArmGroup.quaternion.copy(this.targetPoseQuats.leftArm);
      this.rightLegGroup.quaternion.copy(this.targetPoseQuats.rightLeg);
      this.leftLegGroup.quaternion.copy(this.targetPoseQuats.leftLeg);
      this.rightArmGroup.position.copy(this.targetRightArmPos);
      this.leftArmGroup.position.copy(this.targetLeftArmPos);
      this.characterRoot.position.y = this.targetRootY;
      this.syncCapeTransform(0, true);
      this.characterRoot.updateMatrixWorld(true);
      this.poseTransitionActive = false;
    } else {
      this.poseTransitionActive = true;
      this.lastPoseTime = performance.now();
    }
  }

  private captureAnimBlendOrigin(): void {
    this.animBlendFromQuats.upperBody.copy(this.upperBodyGroup.quaternion);
    this.animBlendFromQuats.head.copy(this.headGroup.quaternion);
    this.animBlendFromQuats.rightArm.copy(this.rightArmGroup.quaternion);
    this.animBlendFromQuats.leftArm.copy(this.leftArmGroup.quaternion);
    this.animBlendFromQuats.rightLeg.copy(this.rightLegGroup.quaternion);
    this.animBlendFromQuats.leftLeg.copy(this.leftLegGroup.quaternion);
    this.animBlendFromRightArmPos.copy(this.rightArmGroup.position);
    this.animBlendFromLeftArmPos.copy(this.leftArmGroup.position);
    this.animBlendFromRootY = this.characterRoot.position.y;
  }

  private applyAnimationSample(timeSec: number, blendAlpha = 1): void {
    const sample = sampleAnimationRig(this.animationMode, timeSec);
    if (!sample) return;

    const armW = this.currentModel === 'slim' ? 3 : 4;
    const armOffsetX = (4 + armW / 2) * PX;
    const armPivotY = getArmPivotYPx(this.currentModel) * PX;

    this.degToQuat(
      [sample.upperBody.rx, sample.upperBody.ry, sample.upperBody.rz],
      this._animTargetQuats.upperBody,
    );
    this.degToQuat(
      [sample.head.rx, sample.head.ry, sample.head.rz],
      this._animTargetQuats.head,
    );
    this.degToQuat(
      [sample.rightArm.rx, sample.rightArm.ry, sample.rightArm.rz],
      this._animTargetQuats.rightArm,
    );
    this.degToQuat(
      [sample.leftArm.rx, sample.leftArm.ry, sample.leftArm.rz],
      this._animTargetQuats.leftArm,
    );
    this.degToQuat(
      [sample.rightLeg.rx, sample.rightLeg.ry, sample.rightLeg.rz],
      this._animTargetQuats.rightLeg,
    );
    this.degToQuat(
      [sample.leftLeg.rx, sample.leftLeg.ry, sample.leftLeg.rz],
      this._animTargetQuats.leftLeg,
    );

    this._animTargetRightArmPos.set(-armOffsetX, armPivotY, 0);
    this._animTargetLeftArmPos.set(armOffsetX, armPivotY, 0);
    const isIdle = this.animationMode === 'idle';
    const targetRootY = isIdle ? 0 : sample.bodyBobY * PX;

    if (blendAlpha >= 1) {
      this.upperBodyGroup.quaternion.copy(this._animTargetQuats.upperBody);
      this.headGroup.quaternion.copy(this._animTargetQuats.head);
      this.rightArmGroup.quaternion.copy(this._animTargetQuats.rightArm);
      this.leftArmGroup.quaternion.copy(this._animTargetQuats.leftArm);
      this.rightLegGroup.quaternion.copy(this._animTargetQuats.rightLeg);
      this.leftLegGroup.quaternion.copy(this._animTargetQuats.leftLeg);
      this.rightArmGroup.position.copy(this._animTargetRightArmPos);
      this.leftArmGroup.position.copy(this._animTargetLeftArmPos);
      this.characterRoot.position.y = targetRootY;
    } else {
      const a = Math.max(0, blendAlpha);
      this.upperBodyGroup.quaternion
        .copy(this.animBlendFromQuats.upperBody)
        .slerp(this._animTargetQuats.upperBody, a);
      this.headGroup.quaternion
        .copy(this.animBlendFromQuats.head)
        .slerp(this._animTargetQuats.head, a);
      this.rightArmGroup.quaternion
        .copy(this.animBlendFromQuats.rightArm)
        .slerp(this._animTargetQuats.rightArm, a);
      this.leftArmGroup.quaternion
        .copy(this.animBlendFromQuats.leftArm)
        .slerp(this._animTargetQuats.leftArm, a);
      this.rightLegGroup.quaternion
        .copy(this.animBlendFromQuats.rightLeg)
        .slerp(this._animTargetQuats.rightLeg, a);
      this.leftLegGroup.quaternion
        .copy(this.animBlendFromQuats.leftLeg)
        .slerp(this._animTargetQuats.leftLeg, a);
      this.rightArmGroup.position
        .copy(this.animBlendFromRightArmPos)
        .lerp(this._animTargetRightArmPos, a);
      this.leftArmGroup.position
        .copy(this.animBlendFromLeftArmPos)
        .lerp(this._animTargetLeftArmPos, a);
      // Idle animation locks root Y to constant ground plane height (no vertical interpolation/bob)
      this.characterRoot.position.y = isIdle
        ? 0
        : this.animBlendFromRootY + (targetRootY - this.animBlendFromRootY) * a;
    }

    this.characterRoot.updateMatrixWorld(true);
    this.syncRootYDebugAttr();
  }

  private syncRootYDebugAttr(): void {
    const val = (this.characterRoot.position.y || 0).toFixed(6);
    if (val !== this.lastRootYAttr) {
      this.lastRootYAttr = val;
      this.renderer.domElement.dataset.rootY = val;
    }
  }

  public setAnimationState(
    mode: AnimationMode,
    playing: boolean,
    speed: number,
    turntable: boolean,
  ): void {
    const modeChanged = mode !== this.animationMode;
    const turntableTurnedOff = this.turntableEnabled && !turntable;
    this.animationMode = mode;
    this.animationPlaying = playing;
    this.animationSpeed = Math.max(0.25, Math.min(3, speed));
    this.turntableEnabled = turntable;

    if (modeChanged) {
      this.animationTimeSec = 0;
      if (mode === 'none') {
        this.animBlendActive = false;
        this.setPoseTargets(this.currentPose, this.isSoftwareGl);
      } else {
        this.poseTransitionActive = false;
        if (mode === 'idle') {
          // Ensure idle begins planted cleanly on the ground plane with zero inherited root Y offset
          this.characterRoot.position.y = 0;
          this.animBlendFromRootY = 0;
          this.characterRoot.updateMatrixWorld(true);
          this.syncRootYDebugAttr();
        }
        if (this.isSoftwareGl) {
          this.animBlendActive = false;
          this.applyAnimationSample(0, 1);
        } else {
          this.captureAnimBlendOrigin();
          if (mode === 'idle') {
            this.animBlendFromRootY = 0;
          }
          this.animBlendActive = true;
          this.animBlendElapsedSec = 0;
        }
      }
    }

    if (turntableTurnedOff) {
      this.characterRoot.rotation.y = 0;
      this.characterRoot.updateMatrixWorld(true);
    }

    this.lastAnimTickMs = performance.now();
    this.requestRender();
  }

  public setTurntableSuspended(suspended: boolean): void {
    if (this.turntableSuspended === suspended) return;
    this.turntableSuspended = suspended;
    this.lastAnimTickMs = performance.now();
    if (!suspended && this.turntableEnabled) {
      this.requestRender();
    }
  }

  public setCameraPreset(preset: CameraViewPreset): void {
    _targetLookAt.set(0, 0.92, 0);
    switch (preset) {
      case 'fit': {
        this.characterRoot.updateMatrixWorld(true);
        const box = new THREE.Box3();
        let hasVisible = false;
        this.baseMeshes.forEach((m) => {
          if (m.visible) {
            box.expandByObject(m);
            hasVisible = true;
          }
        });
        this.outerMeshes.forEach((m) => {
          if (m.visible) {
            box.expandByObject(m);
            hasVisible = true;
          }
        });
        if (!hasVisible) {
          box.setFromObject(this.characterRoot);
        }
        const size = new THREE.Vector3();
        box.getCenter(_targetLookAt);
        box.getSize(size);
        const fovRad = THREE.MathUtils.degToRad(this.camera.fov);
        const aspect = Math.max(0.4, this.camera.aspect);
        const fitHeightDist = (Math.max(0.8, size.y) * 0.5) / Math.tan(fovRad * 0.5);
        const fitWidthDist = (Math.max(0.5, size.x) * 0.5) / (Math.tan(fovRad * 0.5) * aspect);
        const dist = THREE.MathUtils.clamp(
          Math.max(fitHeightDist, fitWidthDist) * 1.42 + Math.max(size.z, 0.5) * 0.5,
          this.controls.minDistance,
          this.controls.maxDistance,
        );
        const dir = this.camera.position.clone().sub(this.controls.target);
        if (dir.lengthSq() < 1e-4) {
          dir.set(2.65, 0.63, 4.9);
        }
        dir.normalize();
        _targetCamPos.copy(_targetLookAt).addScaledVector(dir, dist);
        break;
      }
      case 'front':
        _targetCamPos.set(0, 1.08, 4.6);
        break;
      case 'back':
        _targetCamPos.set(0, 1.08, -4.6);
        break;
      case 'left':
        _targetCamPos.set(4.6, 1.08, 0);
        break;
      case 'right':
        _targetCamPos.set(-4.6, 1.08, 0);
        break;
      case 'top':
        _targetCamPos.set(0, 5.2, 0.01);
        break;
      case 'bottom':
        _targetCamPos.set(0, -3.4, 0.01);
        break;
      case 'default':
      default:
        _targetCamPos.set(2.65, 1.55, 4.9);
        break;
    }

    this.desiredCamPos.copy(_targetCamPos);
    this.desiredLookAt.copy(_targetLookAt);

    if (this.isSoftwareGl) {
      this.camera.position.copy(this.desiredCamPos);
      this.controls.target.copy(this.desiredLookAt);
      this.controls.update();
      this.cameraTransitionActive = false;
      this.requestRender();
    } else {
      this.cameraTransitionActive = true;
      this.lastTransitionTime = performance.now();
      this.requestRender();
    }
  }

  public zoomBy(factor: number): void {
    const offset = this.camera.position.clone().sub(this.controls.target);
    const nextDist = THREE.MathUtils.clamp(
      offset.length() * factor,
      this.controls.minDistance,
      this.controls.maxDistance,
    );
    offset.setLength(nextDist);
    this.camera.position.copy(this.controls.target).add(offset);
    this.controls.update();
    this.requestRender();
  }

  private applyInteractionMode(mode: ViewportInteractionMode): void {
    this.controls.enableZoom = true;
    this.controls.enablePan = true;
    switch (mode) {
      case 'orbit':
        this.controls.mouseButtons = {
          LEFT: THREE.MOUSE.ROTATE,
          MIDDLE: THREE.MOUSE.DOLLY,
          RIGHT: THREE.MOUSE.PAN,
        };
        this.controls.enableRotate = true;
        break;
      case 'pan':
        this.controls.mouseButtons = {
          LEFT: THREE.MOUSE.PAN,
          MIDDLE: THREE.MOUSE.DOLLY,
          RIGHT: THREE.MOUSE.ROTATE,
        };
        this.controls.enableRotate = true;
        break;
      case 'zoom':
        this.controls.mouseButtons = {
          LEFT: THREE.MOUSE.DOLLY,
          MIDDLE: THREE.MOUSE.PAN,
          RIGHT: THREE.MOUSE.ROTATE,
        };
        this.controls.enableRotate = true;
        break;
      case 'paint':
        this.controls.mouseButtons = {
          LEFT: null,
          MIDDLE: THREE.MOUSE.DOLLY,
          RIGHT: THREE.MOUSE.ROTATE,
        };
        this.controls.enableRotate = true;
        break;
    }
  }

  public setOrbitEnabled(enabled: boolean): void {
    this.controls.enableRotate = enabled;
    this.controls.enablePan = enabled;
  }

  /**
   * Raycasts against the requested layer(s) and maps the padded-atlas UV hit back
   * to exact integer coordinates in the original 64x64 / 64x32 Minecraft skin texture.
   * When `preferActive` is false (eyedropper), samples the topmost *opaque/visible* pixel
   * across visible layers so transparent outer gaps fall through to the inner layer.
   */
  private raycastPixel(
    clientX: number,
    clientY: number,
    preferActive: boolean,
    allowLegacyMirror = false,
  ): { pick: PickResult; mesh: THREE.Mesh; localX: number; localY: number; slotW: number; slotH: number } | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    _ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    _ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    _raycaster.setFromCamera(_ndc, this.camera);

    const targets: THREE.Object3D[] = [];
    if (preferActive) {
      const map = this.currentActiveLayer === 'outer' ? this.outerMeshes : this.baseMeshes;
      map.forEach((m) => {
        if (m.visible) targets.push(m);
      });
      if (targets.length === 0) return null;
    } else {
      this.outerMeshes.forEach((m) => {
        if (m.visible) targets.push(m);
      });
      this.baseMeshes.forEach((m) => {
        if (m.visible) targets.push(m);
      });
      if (targets.length === 0) return null;
    }

    // Ensure transformed pose pivot matrices are completely up-to-date before raycasting
    this.characterRoot.updateMatrixWorld(true);
    const hits = _raycaster.intersectObjects(targets, false);
    if (hits.length === 0) return null;

    const maxY = getSkinHeight(this.currentFormat);

    for (const hit of hits) {
      if (
        !hit.uv ||
        hit.faceIndex == null ||
        !hit.face ||
        !Number.isFinite(hit.uv.x) ||
        !Number.isFinite(hit.uv.y)
      ) {
        continue;
      }
      const mesh = hit.object as THREE.Mesh;
      const boxFaceIdx = Math.floor(hit.faceIndex / 2);
      const face = ALL_FACES[boxFaceIdx];
      if (!face) continue;
      const part = mesh.userData.part as BodyPartId;
      const layer = mesh.userData.layer as LayerId;
      const layout = layer === 'outer' ? this.outerLayout : this.baseLayout;
      const slot = layout.byKey.get(`${part}:${face}`);
      if (!slot) continue;

      const pixel = atlasUvToSkinPixel(layout, part, face, hit.uv.x, hit.uv.y);
      if (!pixel) continue;

      const localX = pixel.x - slot.srcX;
      const localY = pixel.y - slot.srcY;

      let outX = pixel.x;
      let outY = pixel.y;
      let sourceFaceRect: { x: number; y: number; w: number; h: number } | undefined;

      if (pixel.y >= maxY) {
        if (!allowLegacyMirror) continue;
        const resolved = resolve3dHitTo2dPixel(
          part,
          layer,
          face,
          localX,
          localY,
          this.currentModel,
          this.currentFormat,
        );
        if (!resolved) continue;
        outX = resolved.x;
        outY = resolved.y;
        sourceFaceRect = resolved.faceRect;
      } else {
        sourceFaceRect = { x: slot.srcX, y: slot.srcY, w: slot.w, h: slot.h };
      }

      // For non-preferActive picks (eyedropper / Orbit hover across both visible layers),
      // skip completely transparent outer pixels so empty hat areas fall through to the inner head.
      if (!preferActive && layer === 'outer' && this.lastOuterAlphaBuffer) {
        const aIdx = (pixel.y * 64 + pixel.x) * 4 + 3;
        if (this.lastOuterAlphaBuffer[aIdx] === 0 && hits.length > 1) {
          continue;
        }
      }

      const dims = getPartDimensions(part, this.currentModel);
      const inflatePx =
        layer === 'outer' ? OUTER_INFLATE_PX[part] + this.currentInflation * 0.5 : 0;
      const boxW = (dims.width + inflatePx * 2) * PX;
      const boxH = (dims.height + inflatePx * 2) * PX;
      const boxD = (dims.depth + inflatePx * 2) * PX;

      // Convert intersection point into mesh-local box coords centered at (0, 0, 0)
      _localPt.copy(hit.point);
      mesh.worldToLocal(_localPt);

      // Compute world-space normal aligned toward the incoming ray (handles DoubleSide outer faces)
      _localNormal.copy(hit.face.normal);
      _nVec.copy(_localNormal).transformDirection(mesh.matrixWorld).normalize();
      if (_nVec.dot(_raycaster.ray.direction) > 0) {
        _nVec.negate();
        _localNormal.negate();
      }

      return {
        pick: {
          x: outX,
          y: outY,
          part,
          layer,
          face,
          localX,
          localY,
          slotW: slot.w,
          slotH: slot.h,
          sourceFaceRect,
          localPoint: [_localPt.x, _localPt.y, _localPt.z],
          boxDims: [boxW, boxH, boxD],
          worldPoint: [hit.point.x, hit.point.y, hit.point.z],
          worldNormal: [_nVec.x, _nVec.y, _nVec.z],
          localNormal: [_localNormal.x, _localNormal.y, _localNormal.z],
        },
        mesh,
        localX,
        localY,
        slotW: slot.w,
        slotH: slot.h,
      };
    }

    return null;
  }

  public pickPixel(clientX: number, clientY: number, preferActive = true): PickResult | null {
    const res = this.raycastPixel(clientX, clientY, preferActive, false);
    return res ? res.pick : null;
  }

  private rebuildCursorGrid(cols: number, rows: number): void {
    const key = `${cols}x${rows}`;
    if (key === this.lastBrushKey) return;
    this.lastBrushKey = key;

    if (cols <= 1 && rows <= 1) {
      this.cursorGrid.visible = false;
      return;
    }

    const verts: number[] = [];
    const z = 0.0004;
    for (let c = 1; c < cols; c++) {
      const x = -0.5 + c / cols;
      verts.push(x, -0.5, z, x, 0.5, z);
    }
    for (let r = 1; r < rows; r++) {
      const y = -0.5 + r / rows;
      verts.push(-0.5, y, z, 0.5, y, z);
    }
    this.cursorGrid.geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(verts, 3),
    );
    this.cursorGrid.visible = true;
  }

  private positionCursorOnSurface(
    part: BodyPartId,
    layer: LayerId,
    face: FaceId,
    localX: number,
    localY: number,
    slotW: number,
    slotH: number,
    opts: HoverCursorOptions,
  ): boolean {
    const mesh =
      layer === 'outer' ? this.outerMeshes.get(part) : this.baseMeshes.get(part);
    if (!mesh || !mesh.visible) {
      return false;
    }

    const dims = getPartDimensions(part, this.currentModel);
    const inflatePx =
      layer === 'outer' ? OUTER_INFLATE_PX[part] + this.currentInflation * 0.5 : 0;
    const boxW = (dims.width + inflatePx * 2) * PX;
    const boxH = (dims.height + inflatePx * 2) * PX;
    const boxD = (dims.depth + inflatePx * 2) * PX;

    const effectiveSize = opts.toolMode === 'eyedropper' ? 1 : opts.brushSize;
    const overlay = computeBrushFaceOverlay(
      boxW,
      boxH,
      boxD,
      face,
      slotW,
      slotH,
      localX,
      localY,
      effectiveSize,
      0.003,
    );

    if (this.cursorGroup.parent !== mesh) {
      mesh.add(this.cursorGroup);
    }

    _uVec.set(overlay.uAxis[0], overlay.uAxis[1], overlay.uAxis[2]);
    _vVec.set(overlay.vAxis[0], overlay.vAxis[1], overlay.vAxis[2]);
    _nVec.set(overlay.normal[0], overlay.normal[1], overlay.normal[2]);
    _basisMatrix.makeBasis(_uVec, _vVec, _nVec);

    this.cursorGroup.position.set(overlay.center[0], overlay.center[1], overlay.center[2]);
    this.cursorGroup.quaternion.setFromRotationMatrix(_basisMatrix);
    this.cursorGroup.scale.set(overlay.width, overlay.height, 1);

    // Fully opaque 3D highlight consistent with 2D brush cursor preview
    this.cursorFillMat.opacity = 1;
    this.cursorOutlineMat.opacity = 1;

    if (opts.toolMode === 'eyedropper') {
      this.cursorFill.visible = false;
      this.cursorOutlineMat.color.setHex(0xf8fafc);
    } else if (opts.toolMode === 'erase') {
      this.cursorFill.visible = true;
      this.cursorFillMat.color.setHex(0xef4444);
      this.cursorOutlineMat.color.setHex(0xf8fafc);
    } else if (opts.tool === 'clone') {
      this.cursorFill.visible = true;
      this.cursorFillMat.color.setHex(0x38bdf8);
      this.cursorOutlineMat.color.setHex(0xf8fafc);
    } else if (opts.tool === 'blend' || opts.tool === 'smudge') {
      this.cursorFill.visible = true;
      this.cursorFillMat.color.setHex(0x60a5fa);
      this.cursorOutlineMat.color.setHex(0xf8fafc);
    } else if (opts.tool === 'shading') {
      this.cursorFill.visible = true;
      this.cursorFillMat.color.setHex(0xfbbf24);
      this.cursorOutlineMat.color.setHex(0x0b0e14);
    } else if (opts.tool === 'select' || opts.tool === 'move') {
      this.cursorFill.visible = true;
      this.cursorFillMat.color.setHex(0xa3e635);
      this.cursorOutlineMat.color.setHex(0x0b0e14);
    } else {
      this.cursorFill.visible = true;
      const opaqueHex = normalizeOpaqueHex(opts.colorHex);
      this.cursorFillMat.color.set(opaqueHex);
      const lum =
        0.299 * this.cursorFillMat.color.r +
        0.587 * this.cursorFillMat.color.g +
        0.114 * this.cursorFillMat.color.b;
      this.cursorOutlineMat.color.setHex(lum > 0.68 ? 0x0b0e14 : 0xf8fafc);
    }

    this.rebuildCursorGrid(overlay.cols, overlay.rows);
    this.cursorGroup.visible = true;
    this.requestRender();
    return true;
  }

  /**
   * Raycasts the cursor and aligns the flat texel-sized surface highlight directly onto
   * the exact pixel(s) of the intersected Minecraft body part face.
   */
  public updateHoverCursor(
    clientX: number,
    clientY: number,
    opts: HoverCursorOptions,
    preferActiveLayer = opts.toolMode !== 'eyedropper',
  ): PickResult | null {
    const res = this.raycastPixel(clientX, clientY, preferActiveLayer, true);
    if (!res) {
      this.hideHoverMarker();
      return null;
    }

    const { pick, localX, localY, slotW, slotH } = res;
    const shown = this.positionCursorOnSurface(
      pick.part,
      pick.layer,
      pick.face,
      localX,
      localY,
      slotW,
      slotH,
      opts,
    );
    if (!shown) {
      this.hideHoverMarker();
      return null;
    }

    return pick;
  }

  /**
   * Highlights the 3D surface pixel/footprint corresponding to a UV coordinate hovered on the 2D canvas.
   * Respects visible parts and inner/outer visibility flags without mutating skin pixels or camera state.
   */
  public showHoverFromUvTargets(
    targets: HoverSurfaceTarget[],
    opts: HoverCursorOptions,
  ): HoverSurfaceTarget | null {
    for (const target of targets) {
      if (
        this.positionCursorOnSurface(
          target.part,
          target.layer,
          target.face,
          target.localX,
          target.localY,
          target.slotW,
          target.slotH,
          opts,
        )
      ) {
        return target;
      }
    }
    this.hideHoverMarker();
    return null;
  }

  public setCloneSourceMarker(source: CloneSourcePoint | null): void {
    this.currentCloneSource = source ? { ...source } : null;
    this.syncCloneSourceMarker();
    this.requestRender();
  }

  private syncCloneSourceMarker(): void {
    const src = this.currentCloneSource;
    if (!src) {
      this.cloneMarkerGroup.visible = false;
      return;
    }

    const rect = findUVRectAt(src.x, src.y, this.currentModel, this.currentFormat, src.layer);
    const part = src.part ?? rect?.part;
    const face = src.face ?? rect?.face;
    if (!rect || !part || !face) {
      this.cloneMarkerGroup.visible = false;
      return;
    }

    const mesh =
      src.layer === 'outer' ? this.outerMeshes.get(part) : this.baseMeshes.get(part);
    if (!mesh) {
      this.cloneMarkerGroup.visible = false;
      return;
    }

    const dims = getPartDimensions(part, this.currentModel);
    const inflatePx =
      src.layer === 'outer' ? OUTER_INFLATE_PX[part] + this.currentInflation * 0.5 : 0;
    const boxW = (dims.width + inflatePx * 2) * PX;
    const boxH = (dims.height + inflatePx * 2) * PX;
    const boxD = (dims.depth + inflatePx * 2) * PX;

    const overlay = computeBrushFaceOverlay(
      boxW,
      boxH,
      boxD,
      face,
      rect.w,
      rect.h,
      src.x - rect.x,
      src.y - rect.y,
      1,
      0.0032,
    );

    if (this.cloneMarkerGroup.parent !== mesh) {
      mesh.add(this.cloneMarkerGroup);
    }

    _uVec.set(overlay.uAxis[0], overlay.uAxis[1], overlay.uAxis[2]);
    _vVec.set(overlay.vAxis[0], overlay.vAxis[1], overlay.vAxis[2]);
    _nVec.set(overlay.normal[0], overlay.normal[1], overlay.normal[2]);
    _basisMatrix.makeBasis(_uVec, _vVec, _nVec);

    this.cloneMarkerGroup.position.set(overlay.center[0], overlay.center[1], overlay.center[2]);
    this.cloneMarkerGroup.quaternion.setFromRotationMatrix(_basisMatrix);
    this.cloneMarkerGroup.scale.set(overlay.width, overlay.height, 1);
    this.cloneMarkerGroup.visible = mesh.visible;
  }

  public hideHoverMarker(): void {
    if (this.cursorGroup.visible) {
      this.cursorGroup.visible = false;
      this.requestRender();
    }
  }

  public getDomElement(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  public requestRender(): void {
    if (this.disposed) return;
    if (this.renderBusy) {
      this.renderDirty = true;
      return;
    }
    this.renderBusy = true;
    this.frameId = requestAnimationFrame(() => {
      if (this.disposed) return;
      this.renderDirty = false;

      if (this.cameraTransitionActive) {
        const now = performance.now();
        const dt = Math.min(0.1, (now - this.lastTransitionTime) / 1000);
        this.lastTransitionTime = now;
        const alpha = 1 - Math.exp(-9 * dt);
        this.camera.position.lerp(this.desiredCamPos, alpha);
        this.controls.target.lerp(this.desiredLookAt, alpha);

        if (
          this.camera.position.distanceTo(this.desiredCamPos) < 0.015 &&
          this.controls.target.distanceTo(this.desiredLookAt) < 0.015
        ) {
          this.camera.position.copy(this.desiredCamPos);
          this.controls.target.copy(this.desiredLookAt);
          this.cameraTransitionActive = false;
        } else {
          this.renderDirty = true;
        }
      }

      const nowMs = performance.now();
      const rawDt = this.lastAnimTickMs > 0 ? (nowMs - this.lastAnimTickMs) / 1000 : 0;
      const animDt = Math.max(0, Math.min(0.1, rawDt));
      this.lastAnimTickMs = nowMs;

      if (this.animationMode !== 'none') {
        if (this.animationPlaying) {
          this.animationTimeSec += animDt * this.animationSpeed;
          this.renderDirty = true;
        }
        let blendAlpha = 1;
        if (this.animBlendActive) {
          this.animBlendElapsedSec += animDt;
          blendAlpha = computeTransitionBlendAlpha(this.animBlendElapsedSec);
          if (blendAlpha >= 1) {
            this.animBlendActive = false;
          } else {
            this.renderDirty = true;
          }
        }
        this.applyAnimationSample(this.animationTimeSec, blendAlpha);
      } else if (this.poseTransitionActive) {
        const dt = Math.min(0.08, (nowMs - this.lastPoseTime) / 1000);
        this.lastPoseTime = nowMs;
        const alpha = 1 - Math.exp(-12 * dt);

        this.upperBodyGroup.quaternion.slerp(this.targetPoseQuats.upperBody, alpha);
        this.headGroup.quaternion.slerp(this.targetPoseQuats.head, alpha);
        this.rightArmGroup.quaternion.slerp(this.targetPoseQuats.rightArm, alpha);
        this.leftArmGroup.quaternion.slerp(this.targetPoseQuats.leftArm, alpha);
        this.rightLegGroup.quaternion.slerp(this.targetPoseQuats.rightLeg, alpha);
        this.leftLegGroup.quaternion.slerp(this.targetPoseQuats.leftLeg, alpha);
        this.rightArmGroup.position.lerp(this.targetRightArmPos, alpha);
        this.leftArmGroup.position.lerp(this.targetLeftArmPos, alpha);
        this.characterRoot.position.y +=
          (this.targetRootY - this.characterRoot.position.y) * alpha;

        const maxAngle = Math.max(
          this.upperBodyGroup.quaternion.angleTo(this.targetPoseQuats.upperBody),
          this.headGroup.quaternion.angleTo(this.targetPoseQuats.head),
          this.rightArmGroup.quaternion.angleTo(this.targetPoseQuats.rightArm),
          this.leftArmGroup.quaternion.angleTo(this.targetPoseQuats.leftArm),
          this.rightLegGroup.quaternion.angleTo(this.targetPoseQuats.rightLeg),
          this.leftLegGroup.quaternion.angleTo(this.targetPoseQuats.leftLeg),
        );
        const maxPos = Math.max(
          this.rightArmGroup.position.distanceTo(this.targetRightArmPos),
          this.leftArmGroup.position.distanceTo(this.targetLeftArmPos),
          Math.abs(this.targetRootY - this.characterRoot.position.y),
        );

        if (maxAngle < 0.004 && maxPos < 0.001) {
          this.upperBodyGroup.quaternion.copy(this.targetPoseQuats.upperBody);
          this.headGroup.quaternion.copy(this.targetPoseQuats.head);
          this.rightArmGroup.quaternion.copy(this.targetPoseQuats.rightArm);
          this.leftArmGroup.quaternion.copy(this.targetPoseQuats.leftArm);
          this.rightLegGroup.quaternion.copy(this.targetPoseQuats.rightLeg);
          this.leftLegGroup.quaternion.copy(this.targetPoseQuats.leftLeg);
          this.rightArmGroup.position.copy(this.targetRightArmPos);
          this.leftArmGroup.position.copy(this.targetLeftArmPos);
          this.characterRoot.position.y = this.targetRootY;
          this.poseTransitionActive = false;
        } else {
          this.renderDirty = true;
        }
      }

      if (this.turntableEnabled && !this.turntableSuspended) {
        this.characterRoot.rotation.y =
          (this.characterRoot.rotation.y + animDt * TURNTABLE_RAD_PER_SEC) % (Math.PI * 2);
        this.characterRoot.updateMatrixWorld(true);
        this.renderDirty = true;
      }

      if (this.capeEquipped && this.capeMesh.visible) {
        const shouldAnimateCape =
          this.capeAnimated && (this.animationMode === 'none' || this.animationPlaying);
        this.syncCapeTransform(animDt, this.isSoftwareGl && !shouldAnimateCape);
        if (shouldAnimateCape) {
          this.renderDirty = true;
        }
      }

      this.syncRootYDebugAttr();
      this.controls.update();
      this.renderer.render(this.scene, this.camera);

      const done = () => {
        this.renderBusy = false;
        if (this.renderDirty && !this.disposed) {
          this.requestRender();
        }
      };

      if (this.isSoftwareGl) {
        this.afterDraw(done);
      } else {
        done();
      }
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    this.controls.dispose();

    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.disposeMapMeshes(this.baseMeshes);
    this.disposeMapMeshes(this.outerMeshes);
    this.disposeMapMeshes(this.gridBaseMeshes);
    this.disposeMapMeshes(this.gridOuterMeshes);
    this.baseTexture.dispose();
    this.outerTexture.dispose();
    this.baseMaterial.dispose();
    this.baseFlatMaterial.dispose();
    this.baseGridMaterial.dispose();
    this.outerMaterial.dispose();
    this.outerFlatMaterial.dispose();
    this.outerGridMaterial.dispose();
    this.capeGeometry.dispose();
    this.capeMaterial.dispose();
    this.capeFlatMaterial.dispose();
    this.capeTextureCache.dispose();
    this.shadowTexture.dispose();
    this.shadowDisc.geometry.dispose();
    (this.shadowDisc.material as THREE.Material).dispose();
    this.cursorFill.geometry.dispose();
    this.cursorFillMat.dispose();
    this.cursorOutline.geometry.dispose();
    this.cursorOutlineMat.dispose();
    this.cursorGrid.geometry.dispose();
    this.cursorGridMat.dispose();
    this.cloneMarkerOutline.geometry.dispose();
    (this.cloneMarkerOutline.material as THREE.Material).dispose();
    this.cloneMarkerCross.geometry.dispose();
    this.envTexture.dispose();
    this.pmremGenerator.dispose();
    this.renderer.dispose();

    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
