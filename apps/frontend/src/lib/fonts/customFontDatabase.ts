import type { CustomFontFace } from './customFontRegistry';

export type StoredFontFace = CustomFontFace & {
  data: ArrayBuffer;
};

const DATABASE_NAME = 'subtitles-studio';
const DATABASE_VERSION = 1;
const STORE_NAME = 'custom-fonts';

/**
 * Keeps the font files the user added in this browser, so they're still there after a reload.
 */
export const customFontDatabase = {
  async getAll(): Promise<Array<StoredFontFace>> {
    const database = await openDatabase();
    const store = database.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME);
    const faces = await requestToPromise<Array<StoredFontFace>>(store.getAll());

    return faces;
  },

  async put(faces: ReadonlyArray<StoredFontFace>): Promise<void> {
    const database = await openDatabase();
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);

    faces.forEach((face) => store.put(face));

    await transactionToPromise(transaction);
  },

  async delete(ids: ReadonlyArray<string>): Promise<void> {
    const database = await openDatabase();
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);

    ids.forEach((id) => store.delete(id));

    await transactionToPromise(transaction);
  },
};

let databasePromise: Promise<IDBDatabase> | null = null;

async function openDatabase(): Promise<IDBDatabase> {
  databasePromise ??= createDatabaseConnection();

  try {
    const database = await databasePromise;

    return database;
  } catch (error) {
    databasePromise = null;
    throw error;
  }
}

async function createDatabaseConnection(): Promise<IDBDatabase> {
  const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);

  request.onupgradeneeded = () => {
    request.result.createObjectStore(STORE_NAME, { keyPath: 'id' });
  };

  const database = await requestToPromise(request);

  return database;
}

async function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  const result = await new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  return result;
}

async function transactionToPromise(transaction: IDBTransaction): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}
