import type { BodyPartId, BodyPartVisibility } from '../types/skin';

export const ALL_PART_IDS: BodyPartId[] = [
  'head',
  'body',
  'leftArm',
  'rightArm',
  'leftLeg',
  'rightLeg',
];

export function createDefaultPartVisibility(): BodyPartVisibility {
  return {
    head: true,
    body: true,
    leftArm: true,
    rightArm: true,
    leftLeg: true,
    rightLeg: true,
  };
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

export function isPartLayerMeshVisible(
  layerVisible: boolean,
  partVisible: boolean,
): boolean {
  return Boolean(layerVisible && partVisible);
}

export function countVisibleParts(visibility: BodyPartVisibility): number {
  let count = 0;
  for (const part of ALL_PART_IDS) {
    if (visibility[part]) count++;
  }
  return count;
}
