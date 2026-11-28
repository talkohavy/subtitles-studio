import type { FontDefinition } from './fontCatalog';

export type CustomFontId = `custom:${string}`;

export type CustomFontDefinition = FontDefinition & {
  id: CustomFontId;
};

/**
 * One font file the user added: a single weight, or a range of weights for a variable font.
 */
export type CustomFontFace = {
  id: string;
  family: string;
  minWeight: number;
  maxWeight: number;
  fileName: string;
};

let definitions: ReadonlyArray<CustomFontDefinition> = [];
const listeners = new Set<() => void>();

/**
 * The fonts the user added, kept out of Redux so the renderer can look them up the same way as the built-in ones.
 */
export const customFontRegistry = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);

    return () => listeners.delete(listener);
  },

  getSnapshot(): ReadonlyArray<CustomFontDefinition> {
    return definitions;
  },

  find(fontId: string): CustomFontDefinition | undefined {
    return definitions.find((definition) => definition.id === fontId);
  },

  setFaces(faces: ReadonlyArray<CustomFontFace>) {
    definitions = buildCustomFontDefinitions(faces);
    listeners.forEach((listener) => listener());
  },
};

export function getCustomFontId(family: string): CustomFontId {
  return `custom:${family}`;
}

/**
 * The name the font is registered under, so it can't clash with a built-in or installed font of the same name.
 */
export function getCustomFontCssFamily(family: string): string {
  const safeFamily = family.replace(/["\\]/g, '');

  return `Custom ${safeFamily}`;
}

export function getFontFaceKey(face: Pick<CustomFontFace, 'family' | 'minWeight' | 'maxWeight'>): string {
  return `${face.family}|${face.minWeight}|${face.maxWeight}`;
}

/**
 * Groups the faces into one font per family, with every whole-hundred weight the faces cover.
 */
export function buildCustomFontDefinitions(faces: ReadonlyArray<CustomFontFace>): Array<CustomFontDefinition> {
  const weightsByFamily = new Map<string, Set<number>>();

  faces.forEach((face) => {
    const weights = weightsByFamily.get(face.family) ?? new Set<number>();
    const firstWeight = Math.ceil(face.minWeight / 100) * 100;

    for (let weight = firstWeight; weight <= face.maxWeight; weight += 100) weights.add(weight);

    if (weights.size === 0) weights.add(face.minWeight);

    weightsByFamily.set(face.family, weights);
  });

  const families = [...weightsByFamily.keys()].sort((a, b) => a.localeCompare(b));

  const fontDefinitions = families.map((family) => {
    const weights = [...(weightsByFamily.get(family) ?? [])].sort((a, b) => a - b);

    return {
      id: getCustomFontId(family),
      label: family,
      family: getCustomFontCssFamily(family),
      weights,
    };
  });

  return fontDefinitions;
}
