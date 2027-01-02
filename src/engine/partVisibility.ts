import type {
  BodyPartId,
  BodyPartLayerVisibility,
  BodyPartVisibility,
} from '../types/skin';

export const ALL_PART_IDS: BodyPartId[] = [
  'head',
  'body',
  'leftArm',
  'rightArm',
  'leftLeg',
  'rightLeg',
];

export type BodyPartLayerKind = 'inner' | 'outer';

export function createDefaultPartVisibility(): BodyPartVisibility {
  return createAllPartsVisibility(true);
}

export function createAllPartsVisibility(visible: boolean): BodyPartVisibility {
  return {
    head: visible,
    body: visible,
    leftArm: visible,
    rightArm: visible,
    leftLeg: visible,
    rightLeg: visible,
  };
}

export function createDefaultPartLayerVisibility(): BodyPartLayerVisibility {
  return {
    inner: createDefaultPartVisibility(),
    outer: createDefaultPartVisibility(),
  };
}

/** Returns a copy with every part of one layer kind set to `visible`; the other kind is untouched. */
export function setLayerKindForAllParts(
  visibility: BodyPartLayerVisibility,
  kind: BodyPartLayerKind,
  visible: boolean,
): BodyPartLayerVisibility {
  return { ...visibility, [kind]: createAllPartsVisibility(visible) };
}

/** Returns a copy with one part of one layer kind changed; everything else is unchanged. */
export function setPartLayerVisibility(
  visibility: BodyPartLayerVisibility,
  kind: BodyPartLayerKind,
  part: BodyPartId,
  visible: boolean,
): BodyPartLayerVisibility {
  return {
    ...visibility,
    [kind]: { ...visibility[kind], [part]: visible },
  };
}

/** True when the part is visible on at least one of its layers. */
export function getPartAnyLayerVisible(
  visibility: BodyPartLayerVisibility,
  part: BodyPartId,
): boolean {
  return visibility.inner[part] || visibility.outer[part];
}

export function getAnyLayerVisibility(visibility: BodyPartLayerVisibility): BodyPartVisibility {
  const out = createAllPartsVisibility(false);
  for (const part of ALL_PART_IDS) out[part] = getPartAnyLayerVisible(visibility, part);
  return out;
}

export function isPartLayerMeshVisible(
  layerVisible: boolean,
  partVisible: boolean,
): boolean {
  return Boolean(layerVisible && partVisible);
}

/** Number of body parts with at least one visible layer (0..6). */
export function countVisibleParts(visibility: BodyPartVisibility): number {
  let count = 0;
  for (const part of ALL_PART_IDS) {
    if (visibility[part]) count++;
  }
  return count;
}

/** Number of visible layer surfaces for one kind (0..6). */
export function countVisibleLayerKind(
  visibility: BodyPartLayerVisibility,
  kind: BodyPartLayerKind,
): number {
  return countVisibleParts(visibility[kind]);
}
