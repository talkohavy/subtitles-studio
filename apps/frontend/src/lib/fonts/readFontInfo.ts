export type FontInfo = {
  family: string;
  /**
   * A static font has one weight, so `minWeight` equals `maxWeight`. A variable font covers the range.
   */
  minWeight: number;
  maxWeight: number;
  isItalic: boolean;
};

type ReadFontInfoProps = {
  data: ArrayBuffer;
  fileName: string;
};

type NameRecord = {
  platformId: number;
  languageId: number;
  nameId: number;
  length: number;
  offset: number;
};

const SFNT_SIGNATURES = new Set(['\0\u0001\0\0', 'true', 'OTTO']);
const WOFF_SIGNATURE = 'wOFF';
const WOFF2_SIGNATURE = 'wOF2';
const NEEDED_TABLES = new Set(['name', 'OS/2', 'fvar']);

const NameIds = {
  Family: 1,
  TypographicFamily: 16,
} as const;

const PlatformIds = {
  Unicode: 0,
  Macintosh: 1,
  Windows: 3,
} as const;

const WINDOWS_ENGLISH_US = 0x0409;
const DEFAULT_WEIGHT = 400;

const WEIGHT_WORDS: Record<string, number> = {
  thin: 100,
  hairline: 100,
  extralight: 200,
  ultralight: 200,
  light: 300,
  regular: 400,
  normal: 400,
  book: 400,
  medium: 500,
  semibold: 600,
  demibold: 600,
  bold: 700,
  extrabold: 800,
  ultrabold: 800,
  black: 900,
  heavy: 900,
};

const ITALIC_WORDS = new Set(['italic', 'oblique']);
const IGNORED_FILE_NAME_WORDS = new Set(['webfont']);

/**
 * Reads a font file's family name, weight and style from its tables (TTF, OTF or WOFF). WOFF2 tables are
 * Brotli-compressed, so for WOFF2 (and any file whose tables can't be read) they are guessed from the file name.
 * Returns null when the file isn't a font.
 */
export async function readFontInfo(props: ReadFontInfoProps): Promise<FontInfo | null> {
  const { data, fileName } = props;

  const signature = data.byteLength >= 4 ? readTag({ view: new DataView(data), offset: 0 }) : '';

  if (!SFNT_SIGNATURES.has(signature) && signature !== WOFF_SIGNATURE && signature !== WOFF2_SIGNATURE) return null;

  const fileNameInfo = readFontInfoFromFileName(fileName);

  try {
    const tables = await readTables(data);

    if (!tables) return fileNameInfo;

    const tableInfo = readFontInfoFromTables({ tables, fileNameInfo });

    return tableInfo;
  } catch {
    return fileNameInfo;
  }
}

/**
 * Guesses from names like `Assistant-ExtraBold.woff2` or `ganclm_bold-webfont.ttf`.
 */
export function readFontInfoFromFileName(fileName: string): FontInfo {
  const stem = fileName.replace(/\.[^.]+$/, '');
  const words = stem
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .split(/[\s_-]+/)
    .filter(Boolean);

  const familyWords: Array<string> = [];
  let weight = DEFAULT_WEIGHT;
  let isItalic = false;
  let pendingPrefix = '';

  words.forEach((word) => {
    const lowerWord = word.toLowerCase();
    const prefixedWord = pendingPrefix + lowerWord;

    if (WEIGHT_WORDS[prefixedWord] !== undefined) {
      weight = WEIGHT_WORDS[prefixedWord];
      pendingPrefix = '';
    } else if (lowerWord === 'extra' || lowerWord === 'semi' || lowerWord === 'ultra' || lowerWord === 'demi') {
      pendingPrefix = lowerWord;
    } else if (ITALIC_WORDS.has(lowerWord)) {
      isItalic = true;
    } else if (!IGNORED_FILE_NAME_WORDS.has(lowerWord)) {
      familyWords.push(word);
    }
  });

  return {
    family: familyWords.join(' ') || stem,
    minWeight: weight,
    maxWeight: weight,
    isItalic,
  };
}

type ReadFontInfoFromTablesProps = {
  tables: Map<string, DataView<ArrayBuffer>>;
  /**
   * Fills in what the tables don't have.
   */
  fileNameInfo: FontInfo;
};

function readFontInfoFromTables(props: ReadFontInfoFromTablesProps): FontInfo {
  const { tables, fileNameInfo } = props;

  const nameTable = tables.get('name');
  const os2Table = tables.get('OS/2');
  const fvarTable = tables.get('fvar');

  const family = nameTable ? readFamilyName(nameTable) : null;
  const weight = os2Table && os2Table.byteLength >= 6 ? normalizeWeight(os2Table.getUint16(4)) : fileNameInfo.minWeight;
  const isItalic = os2Table && os2Table.byteLength >= 64 ? (os2Table.getUint16(62) & 1) === 1 : fileNameInfo.isItalic;
  const weightRange = fvarTable ? readWeightAxis(fvarTable) : null;

  return {
    family: family || fileNameInfo.family,
    minWeight: weightRange?.minWeight ?? weight,
    maxWeight: weightRange?.maxWeight ?? weight,
    isItalic,
  };
}

async function readTables(data: ArrayBuffer): Promise<Map<string, DataView<ArrayBuffer>> | null> {
  const view = new DataView(data);

  if (view.byteLength < 12) return null;

  const signature = readTag({ view, offset: 0 });

  if (SFNT_SIGNATURES.has(signature)) return readSfntTables(view);

  if (signature === WOFF_SIGNATURE) {
    const woffTables = await readWoffTables(view);

    return woffTables;
  }

  return null;
}

function readSfntTables(view: DataView<ArrayBuffer>): Map<string, DataView<ArrayBuffer>> {
  const tableCount = view.getUint16(4);
  const tables = new Map<string, DataView<ArrayBuffer>>();

  Array.from({ length: tableCount }).forEach((_, index) => {
    const recordOffset = 12 + index * 16;
    const tag = readTag({ view, offset: recordOffset });
    const offset = view.getUint32(recordOffset + 8);
    const length = view.getUint32(recordOffset + 12);

    if (!NEEDED_TABLES.has(tag) || offset + length > view.byteLength) return;

    tables.set(tag, new DataView(view.buffer, view.byteOffset + offset, length));
  });

  return tables;
}

async function readWoffTables(view: DataView<ArrayBuffer>): Promise<Map<string, DataView<ArrayBuffer>>> {
  const tableCount = view.getUint16(12);

  const entries = Array.from({ length: tableCount }, (_, index) => {
    const recordOffset = 44 + index * 20;

    return {
      tag: readTag({ view, offset: recordOffset }),
      offset: view.getUint32(recordOffset + 4),
      compressedLength: view.getUint32(recordOffset + 8),
      length: view.getUint32(recordOffset + 12),
    };
  });

  const neededEntries = entries.filter(
    (entry) => NEEDED_TABLES.has(entry.tag) && entry.offset + entry.compressedLength <= view.byteLength,
  );

  const tableEntries = await Promise.all(
    neededEntries.map(async (entry) => {
      const bytes = new Uint8Array(view.buffer, view.byteOffset + entry.offset, entry.compressedLength);
      const tableBytes = entry.compressedLength < entry.length ? await inflate(bytes) : bytes;
      const table = new DataView(tableBytes.buffer, tableBytes.byteOffset, tableBytes.byteLength);

      return [entry.tag, table] as const;
    }),
  );

  const tables = new Map(tableEntries);

  return tables;
}

async function inflate(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const compressed = new Response(bytes);
  const stream = compressed.body?.pipeThrough(new DecompressionStream('deflate'));
  const buffer = await new Response(stream).arrayBuffer();
  const inflated = new Uint8Array(buffer);

  return inflated;
}

function readFamilyName(nameTable: DataView<ArrayBuffer>): string | null {
  const count = nameTable.getUint16(2);
  const stringsOffset = nameTable.getUint16(4);

  const records: Array<NameRecord> = Array.from({ length: count }, (_, index) => {
    const recordOffset = 6 + index * 12;

    return {
      platformId: nameTable.getUint16(recordOffset),
      languageId: nameTable.getUint16(recordOffset + 4),
      nameId: nameTable.getUint16(recordOffset + 6),
      length: nameTable.getUint16(recordOffset + 8),
      offset: nameTable.getUint16(recordOffset + 10),
    };
  });

  const familyNames = [NameIds.TypographicFamily, NameIds.Family].map((nameId) => {
    const candidates = records
      .filter((record) => record.nameId === nameId)
      .sort((a, b) => getNameRecordRank(a) - getNameRecordRank(b));

    const names = candidates.map((record) => decodeNameRecord({ nameTable, stringsOffset, record }).trim());

    return names.find(Boolean);
  });

  const familyName = familyNames.find(Boolean) ?? null;

  return familyName;
}

/**
 * Prefers the English name, so the label matches what the font is usually called.
 */
function getNameRecordRank(record: NameRecord): number {
  if (record.platformId === PlatformIds.Windows && record.languageId === WINDOWS_ENGLISH_US) return 0;

  if (record.platformId === PlatformIds.Macintosh && record.languageId === 0) return 1;

  if (record.platformId === PlatformIds.Windows || record.platformId === PlatformIds.Unicode) return 2;

  return 3;
}

type DecodeNameRecordProps = {
  nameTable: DataView<ArrayBuffer>;
  stringsOffset: number;
  record: NameRecord;
};

function decodeNameRecord(props: DecodeNameRecordProps): string {
  const { nameTable, stringsOffset, record } = props;

  const start = stringsOffset + record.offset;

  if (start + record.length > nameTable.byteLength) return '';

  const isUtf16 = record.platformId === PlatformIds.Windows || record.platformId === PlatformIds.Unicode;
  const charCodes = isUtf16
    ? Array.from({ length: Math.floor(record.length / 2) }, (_, index) => nameTable.getUint16(start + index * 2))
    : Array.from({ length: record.length }, (_, index) => nameTable.getUint8(start + index));

  const decoded = String.fromCharCode(...charCodes);

  return decoded;
}

function readWeightAxis(fvarTable: DataView<ArrayBuffer>): { minWeight: number; maxWeight: number } | null {
  if (fvarTable.byteLength < 16) return null;

  const axesOffset = fvarTable.getUint16(4);
  const axisCount = fvarTable.getUint16(8);
  const axisSize = fvarTable.getUint16(10);

  const axisOffsets = Array.from({ length: axisCount }, (_, index) => axesOffset + index * axisSize);
  const weightAxisOffset = axisOffsets.find(
    (offset) => offset + 20 <= fvarTable.byteLength && readTag({ view: fvarTable, offset }) === 'wght',
  );

  if (weightAxisOffset === undefined) return null;

  const minWeight = Math.round(fvarTable.getInt32(weightAxisOffset + 4) / 65536);
  const maxWeight = Math.round(fvarTable.getInt32(weightAxisOffset + 12) / 65536);

  return { minWeight, maxWeight };
}

/**
 * The weight menu lists whole hundreds. In-between weights round away from 400, since fonts declare e.g. 250 for
 * Extra Light so it doesn't collide with a 300 Light.
 */
function normalizeWeight(weight: number): number {
  const round = weight < DEFAULT_WEIGHT ? Math.floor : Math.ceil;
  const roundedWeight = round(weight / 100) * 100;
  const clampedWeight = Math.min(900, Math.max(100, roundedWeight));

  return clampedWeight;
}

function readTag(props: { view: DataView; offset: number }): string {
  const { view, offset } = props;

  const charCodes = [0, 1, 2, 3].map((index) => view.getUint8(offset + index));
  const tag = String.fromCharCode(...charCodes);

  return tag;
}
