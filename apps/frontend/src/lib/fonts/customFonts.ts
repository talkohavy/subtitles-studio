import { createId } from '@src/common/utils/createId';
import { customFontDatabase, type StoredFontFace } from './customFontDatabase';
import {
  customFontRegistry,
  getCustomFontCssFamily,
  getCustomFontId,
  getFontFaceKey,
  type CustomFontFace,
  type CustomFontId,
} from './customFontRegistry';
import { readFontInfo } from './readFontInfo';

export const ACCEPTED_FONT_TYPES = '.ttf,.otf,.woff,.woff2';

const FONT_FILE_PATTERN = /\.(ttf|otf|woff2?)$/i;
const WOFF2_FILE_PATTERN = /\.woff2$/i;
const MAC_METADATA_FILE_PREFIX = '._';

export type SkippedFontFile = {
  fileName: string;
  /**
   * Reads after the file name, e.g. `“a.eot” isn’t a TTF, OTF, WOFF or WOFF2 font`.
   */
  reason: string;
};

export type AddCustomFontFilesResult = {
  families: Array<string>;
  skipped: Array<SkippedFontFile>;
  /**
   * False when the browser wouldn't store the files, so they're gone after a reload.
   */
  isSaved: boolean;
};

type LoadedFontFace = {
  face: CustomFontFace;
  fontFace: FontFace;
};

type ReadFontFace = LoadedFontFace & {
  data: ArrayBuffer;
};

const loadedFaces = new Map<string, LoadedFontFace>();

/**
 * Registers the fonts added in earlier visits.
 */
export async function restoreCustomFonts(): Promise<void> {
  const storedFaces = await getStoredFaces();

  await Promise.all(
    storedFaces.map(async (storedFace) => {
      const { data, ...face } = storedFace;

      try {
        const fontFace = await loadFontFace({ face, data });
        registerFace({ face, fontFace });
      } catch {
        // The browser can no longer read the file; it's left out.
      }
    }),
  );

  publishFaces();
}

/**
 * Adds font files for captions. A file with the same family and weight as one already added replaces it.
 */
export async function addCustomFontFiles(files: ReadonlyArray<File>): Promise<AddCustomFontFilesResult> {
  const fontFiles = dropRedundantFiles(files);
  const readings = await Promise.all(fontFiles.map(readFontFile));

  const skipped: Array<SkippedFontFile> = [];
  const newFacesByKey = new Map<string, ReadFontFace>();

  readings.forEach((reading) => {
    if ('reason' in reading) {
      skipped.push(reading);
      return;
    }

    const key = getFontFaceKey(reading.face);

    if (!newFacesByKey.has(key)) newFacesByKey.set(key, reading);
  });

  const newFaces = [...newFacesByKey.values()];
  const replacedFaces = [...loadedFaces.values()].filter(({ face }) => newFacesByKey.has(getFontFaceKey(face)));

  replacedFaces.forEach(unregisterFace);
  newFaces.forEach(registerFace);
  publishFaces();

  const storedFaces = newFaces.map(({ face, data }) => ({ ...face, data }));
  const replacedIds = replacedFaces.map(({ face }) => face.id);
  const isSaved = await saveFaces({ storedFaces, replacedIds });

  const families = [...new Set(newFaces.map(({ face }) => face.family))];

  return { families, skipped, isSaved };
}

export async function removeCustomFont(fontId: CustomFontId): Promise<void> {
  const removedFaces = [...loadedFaces.values()].filter(({ face }) => getCustomFontId(face.family) === fontId);

  removedFaces.forEach(unregisterFace);
  publishFaces();

  try {
    const removedIds = removedFaces.map(({ face }) => face.id);
    await customFontDatabase.delete(removedIds);
  } catch {
    // The font comes back after a reload, and can be removed again.
  }
}

/**
 * Skips macOS metadata files, and WOFF2 copies of fonts also given in another format: WOFF2 names are guessed from
 * the file name, so they could end up as a second family.
 */
function dropRedundantFiles(files: ReadonlyArray<File>): Array<File> {
  const fontFiles = files.filter((file) => !file.name.startsWith(MAC_METADATA_FILE_PREFIX));
  const otherFormatStems = new Set(
    fontFiles.filter((file) => !WOFF2_FILE_PATTERN.test(file.name)).map((file) => getFileStem(file.name)),
  );

  const neededFiles = fontFiles.filter(
    (file) => !WOFF2_FILE_PATTERN.test(file.name) || !otherFormatStems.has(getFileStem(file.name)),
  );

  return neededFiles;
}

async function readFontFile(file: File): Promise<ReadFontFace | SkippedFontFile> {
  const fileName = file.name;

  if (!FONT_FILE_PATTERN.test(fileName)) return { fileName, reason: 'isn’t a TTF, OTF, WOFF or WOFF2 font' };

  const data = await file.arrayBuffer();
  const info = await readFontInfo({ data, fileName });

  if (!info) return { fileName, reason: 'isn’t a font file' };

  if (info.isItalic) return { fileName, reason: 'is italic, and captions use upright styles' };

  const face: CustomFontFace = {
    id: createId(),
    family: info.family,
    minWeight: info.minWeight,
    maxWeight: info.maxWeight,
    fileName,
  };

  try {
    const fontFace = await loadFontFace({ face, data });

    return { face, fontFace, data };
  } catch {
    return { fileName, reason: 'couldn’t be read by the browser' };
  }
}

async function loadFontFace(props: { face: CustomFontFace; data: ArrayBuffer }): Promise<FontFace> {
  const { face, data } = props;

  const weight = face.minWeight === face.maxWeight ? String(face.minWeight) : `${face.minWeight} ${face.maxWeight}`;
  const family = getCustomFontCssFamily(face.family);
  const fontFace = new FontFace(family, data, { weight });
  const loadedFontFace = await fontFace.load();

  return loadedFontFace;
}

function registerFace(loadedFace: LoadedFontFace) {
  document.fonts.add(loadedFace.fontFace);
  loadedFaces.set(loadedFace.face.id, loadedFace);
}

function unregisterFace(loadedFace: LoadedFontFace) {
  document.fonts.delete(loadedFace.fontFace);
  loadedFaces.delete(loadedFace.face.id);
}

function publishFaces() {
  const faces = [...loadedFaces.values()].map(({ face }) => face);

  customFontRegistry.setFaces(faces);
}

async function getStoredFaces(): Promise<Array<StoredFontFace>> {
  try {
    const storedFaces = await customFontDatabase.getAll();

    return storedFaces;
  } catch {
    return [];
  }
}

async function saveFaces(props: { storedFaces: Array<StoredFontFace>; replacedIds: Array<string> }): Promise<boolean> {
  const { storedFaces, replacedIds } = props;

  try {
    await customFontDatabase.delete(replacedIds);
    await customFontDatabase.put(storedFaces);

    return true;
  } catch {
    return false;
  }
}

function getFileStem(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '').toLowerCase();
}
