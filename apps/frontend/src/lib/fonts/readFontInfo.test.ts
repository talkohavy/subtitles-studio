import { describe, expect, it } from 'vite-plus/test';
import { readFontInfo, readFontInfoFromFileName } from './readFontInfo';

type NameRecordInput = {
  nameId: number;
  text: string;
  platformId?: number;
  languageId?: number;
};

type TestFontProps = {
  names?: Array<NameRecordInput>;
  weight?: number;
  isItalic?: boolean;
  weightAxis?: { min: number; max: number };
};

type Table = { tag: string; bytes: Uint8Array<ArrayBuffer> };

function writeTag(props: { view: DataView; offset: number; tag: string }) {
  const { view, offset, tag } = props;

  [...tag].forEach((character, index) => view.setUint8(offset + index, character.charCodeAt(0)));
}

function encodeName(record: NameRecordInput): Uint8Array<ArrayBuffer> {
  const isMacintosh = record.platformId === 1;
  const bytes = new Uint8Array(isMacintosh ? record.text.length : record.text.length * 2);
  const view = new DataView(bytes.buffer);

  [...record.text].forEach((character, index) => {
    if (isMacintosh) view.setUint8(index, character.charCodeAt(0));
    else view.setUint16(index * 2, character.charCodeAt(0));
  });

  return bytes;
}

function buildNameTable(records: Array<NameRecordInput>): Table {
  const encodedNames = records.map(encodeName);
  const stringsOffset = 6 + records.length * 12;
  const stringsLength = encodedNames.reduce((total, bytes) => total + bytes.length, 0);
  const bytes = new Uint8Array(stringsOffset + stringsLength);
  const view = new DataView(bytes.buffer);

  view.setUint16(2, records.length);
  view.setUint16(4, stringsOffset);

  let stringOffset = 0;

  records.forEach((record, index) => {
    const recordOffset = 6 + index * 12;
    const encodedName = encodedNames[index]!;

    view.setUint16(recordOffset, record.platformId ?? 3);
    view.setUint16(recordOffset + 2, record.platformId === 1 ? 0 : 1);
    view.setUint16(recordOffset + 4, record.languageId ?? 0x0409);
    view.setUint16(recordOffset + 6, record.nameId);
    view.setUint16(recordOffset + 8, encodedName.length);
    view.setUint16(recordOffset + 10, stringOffset);
    bytes.set(encodedName, stringsOffset + stringOffset);
    stringOffset += encodedName.length;
  });

  return { tag: 'name', bytes };
}

function buildOs2Table(props: { weight: number; isItalic: boolean }): Table {
  const { weight, isItalic } = props;

  const bytes = new Uint8Array(96);
  const view = new DataView(bytes.buffer);

  view.setUint16(4, weight);
  view.setUint16(62, isItalic ? 1 : 0);

  return { tag: 'OS/2', bytes };
}

function buildFvarTable(weightAxis: { min: number; max: number }): Table {
  const bytes = new Uint8Array(36);
  const view = new DataView(bytes.buffer);

  view.setUint16(0, 1);
  view.setUint16(4, 16);
  view.setUint16(8, 1);
  view.setUint16(10, 20);
  writeTag({ view, offset: 16, tag: 'wght' });
  view.setInt32(20, weightAxis.min * 65536);
  view.setInt32(24, 400 * 65536);
  view.setInt32(28, weightAxis.max * 65536);

  return { tag: 'fvar', bytes };
}

function buildTables(props: TestFontProps): Array<Table> {
  const { names = [{ nameId: 1, text: 'Test Sans' }], weight = 400, isItalic = false, weightAxis } = props;

  const tables = [buildNameTable(names), buildOs2Table({ weight, isItalic })];

  if (weightAxis) tables.push(buildFvarTable(weightAxis));

  return tables;
}

function buildTtf(props: TestFontProps = {}): ArrayBuffer {
  const tables = buildTables(props);
  const headerLength = 12 + tables.length * 16;
  const dataLength = tables.reduce((total, table) => total + table.bytes.length, 0);
  const bytes = new Uint8Array(headerLength + dataLength);
  const view = new DataView(bytes.buffer);

  view.setUint32(0, 0x00010000);
  view.setUint16(4, tables.length);

  let dataOffset = headerLength;

  tables.forEach((table, index) => {
    const recordOffset = 12 + index * 16;

    writeTag({ view, offset: recordOffset, tag: table.tag });
    view.setUint32(recordOffset + 8, dataOffset);
    view.setUint32(recordOffset + 12, table.bytes.length);
    bytes.set(table.bytes, dataOffset);
    dataOffset += table.bytes.length;
  });

  return bytes.buffer;
}

async function deflate(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Response(bytes).body?.pipeThrough(new CompressionStream('deflate'));
  const buffer = await new Response(stream).arrayBuffer();
  const compressed = new Uint8Array(buffer);

  return compressed;
}

/**
 * Like real WOFF files, a table is stored as is when compressing doesn't make it smaller.
 */
async function buildWoff(props: TestFontProps = {}): Promise<ArrayBuffer> {
  const tables = buildTables(props);
  const compressedTables = await Promise.all(
    tables.map(async (table) => {
      const compressedBytes = await deflate(table.bytes);

      return compressedBytes.length < table.bytes.length ? compressedBytes : table.bytes;
    }),
  );
  const headerLength = 44 + tables.length * 20;
  const dataLength = compressedTables.reduce((total, bytes) => total + bytes.length, 0);
  const bytes = new Uint8Array(headerLength + dataLength);
  const view = new DataView(bytes.buffer);

  writeTag({ view, offset: 0, tag: 'wOFF' });
  view.setUint32(4, 0x00010000);
  view.setUint32(8, bytes.length);
  view.setUint16(12, tables.length);

  let dataOffset = headerLength;

  tables.forEach((table, index) => {
    const recordOffset = 44 + index * 20;
    const compressedBytes = compressedTables[index]!;

    writeTag({ view, offset: recordOffset, tag: table.tag });
    view.setUint32(recordOffset + 4, dataOffset);
    view.setUint32(recordOffset + 8, compressedBytes.length);
    view.setUint32(recordOffset + 12, table.bytes.length);
    bytes.set(compressedBytes, dataOffset);
    dataOffset += compressedBytes.length;
  });

  return bytes.buffer;
}

describe('readFontInfo', () => {
  it('should read the family, weight and style of a TTF', async () => {
    const data = buildTtf({ names: [{ nameId: 1, text: 'Gan CLM' }], weight: 700 });

    const actualResult = await readFontInfo({ data, fileName: 'ganclm_bold-webfont.ttf' });

    const expectedResult = { family: 'Gan CLM', minWeight: 700, maxWeight: 700, isItalic: false };
    expect(actualResult).toEqual(expectedResult);
  });

  it('should prefer the typographic family, so every weight lands in one family', async () => {
    const names = [
      { nameId: 1, text: 'Assistant ExtraBold' },
      { nameId: 16, text: 'Assistant' },
    ];
    const data = buildTtf({ names, weight: 800 });

    const actualResult = await readFontInfo({ data, fileName: 'Assistant-ExtraBold.ttf' });

    expect(actualResult?.family).toBe('Assistant');
  });

  it('should prefer the English name over other languages', async () => {
    const names = [
      { nameId: 1, text: 'גן', languageId: 0x040d },
      { nameId: 1, text: 'Gan', languageId: 0x0409 },
    ];
    const data = buildTtf({ names });

    const actualResult = await readFontInfo({ data, fileName: 'gan.ttf' });

    expect(actualResult?.family).toBe('Gan');
  });

  it('should read a Macintosh name when there is no Windows one', async () => {
    const data = buildTtf({ names: [{ nameId: 1, text: 'Carmelit', platformId: 1, languageId: 0 }] });

    const actualResult = await readFontInfo({ data, fileName: 'carmelit.ttf' });

    expect(actualResult?.family).toBe('Carmelit');
  });

  it('should round an in-between light weight down, so it does not collide with the next lighter weight', async () => {
    const data = buildTtf({ weight: 250 });

    const actualResult = await readFontInfo({ data, fileName: 'Assistant-ExtraLight.ttf' });

    expect(actualResult?.minWeight).toBe(200);
  });

  it('should round an in-between heavy weight up', async () => {
    const data = buildTtf({ weight: 450 });

    const actualResult = await readFontInfo({ data, fileName: 'a.ttf' });

    expect(actualResult?.minWeight).toBe(500);
  });

  it('should detect an italic font', async () => {
    const data = buildTtf({ isItalic: true });

    const actualResult = await readFontInfo({ data, fileName: 'Rubik-Italic.ttf' });

    expect(actualResult?.isItalic).toBe(true);
  });

  it('should read the weight range of a variable font', async () => {
    const data = buildTtf({ weightAxis: { min: 300, max: 900 } });

    const actualResult = await readFontInfo({ data, fileName: 'Rubik-VariableFont_wght.ttf' });

    const expectedResult = { family: 'Test Sans', minWeight: 300, maxWeight: 900, isItalic: false };
    expect(actualResult).toEqual(expectedResult);
  });

  it('should read the compressed tables of a WOFF', async () => {
    const longName = 'Hillel CLM Hillel CLM Hillel CLM Hillel CLM';
    const data = await buildWoff({ names: [{ nameId: 1, text: longName }], weight: 500 });

    const actualResult = await readFontInfo({ data, fileName: 'hillelclm-medium-webfont.woff' });

    const expectedResult = { family: longName, minWeight: 500, maxWeight: 500, isItalic: false };
    expect(actualResult).toEqual(expectedResult);
  });

  it('should fall back to the file name when a table is malformed', async () => {
    const data = buildTtf();
    const nameTableOffset = 12 + 2 * 16;
    new DataView(data).setUint16(nameTableOffset + 2, 999);

    const actualResult = await readFontInfo({ data, fileName: 'Broken-Bold.ttf' });

    expect(actualResult?.family).toBe('Broken');
  });

  it('should guess a WOFF2 font from its file name', async () => {
    const data = new Uint8Array([0x77, 0x4f, 0x46, 0x32, 0, 0, 0, 0, 0, 0, 0, 0]).buffer;

    const actualResult = await readFontInfo({ data, fileName: 'Assistant-SemiBold.woff2' });

    const expectedResult = { family: 'Assistant', minWeight: 600, maxWeight: 600, isItalic: false };
    expect(actualResult).toEqual(expectedResult);
  });

  it('should return null for a file that is not a font', async () => {
    const data = new TextEncoder().encode('not a font at all').buffer;

    const actualResult = await readFontInfo({ data, fileName: '._Assistant-Bold.ttf' });

    expect(actualResult).toBeNull();
  });
});

describe('readFontInfoFromFileName', () => {
  it('should split a camel-cased name and read its weight', () => {
    const actualResult = readFontInfoFromFileName('DavidLibre-Medium.woff2');

    const expectedResult = { family: 'David Libre', minWeight: 500, maxWeight: 500, isItalic: false };
    expect(actualResult).toEqual(expectedResult);
  });

  it('should read a weight written as two words, and italics', () => {
    const actualResult = readFontInfoFromFileName('Rubik_Extra_Bold_Italic.woff2');

    const expectedResult = { family: 'Rubik', minWeight: 800, maxWeight: 800, isItalic: true };
    expect(actualResult).toEqual(expectedResult);
  });

  it('should leave out web font generator suffixes', () => {
    const actualResult = readFontInfoFromFileName('yehudaclm-light-webfont.woff2');

    const expectedResult = { family: 'yehudaclm', minWeight: 300, maxWeight: 300, isItalic: false };
    expect(actualResult).toEqual(expectedResult);
  });
});
