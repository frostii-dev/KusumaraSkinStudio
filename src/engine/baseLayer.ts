import type { SkinLayer } from '../types/skin';

/**
 * Finds the project's designated Base Skin layer strictly by metadata (`isBase === true`),
 * never by display name — so renaming the Base Skin preserves its identity and naming
 * an ordinary overlay layer "Base Skin" never misclassifies it.
 */
export function findBaseLayer(layers: SkinLayer[]): SkinLayer | null {
  for (const layer of layers) {
    if (layer.isBase === true) return layer;
  }
  return null;
}

export function findBaseLayerIndex(layers: SkinLayer[]): number {
  return layers.findIndex((l) => l.isBase === true);
}

export function hasBaseLayer(layers: SkinLayer[]): boolean {
  return findBaseLayer(layers) !== null;
}

/**
 * Guarantees at most one layer in a stack holds `isBase: true`, prioritizing
 * `preferredBaseId` when provided and otherwise the earliest flagged layer.
 */
export function normalizeSingleBaseLayer(
  layers: SkinLayer[],
  preferredBaseId?: string | null,
): SkinLayer[] {
  let chosenId: string | null = null;
  if (preferredBaseId && layers.some((l) => l.id === preferredBaseId)) {
    chosenId = preferredBaseId;
  } else {
    const first = findBaseLayer(layers);
    chosenId = first ? first.id : null;
  }

  return layers.map((layer) => {
    const shouldBeBase = chosenId !== null && layer.id === chosenId;
    if (shouldBeBase) {
      return layer.isBase === true ? layer : { ...layer, isBase: true };
    }
    if (!layer.isBase) return layer;
    const copy = { ...layer };
    delete copy.isBase;
    return copy;
  });
}

/**
 * Creates a clean Base Skin metadata object with explicit base semantics and
 * `isModified: false` until edited by the user or replaced with an imported skin.
 */
export function createBaseLayerMeta(
  id: string,
  name = 'Base Skin',
  isModified = false,
): SkinLayer {
  return {
    id,
    name: name.trim() || 'Base Skin',
    visible: true,
    opacity: 1,
    blendMode: 'normal',
    locked: false,
    isBase: true,
    isModified,
  };
}
