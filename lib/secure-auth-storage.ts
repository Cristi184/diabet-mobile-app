type Store = { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<void>; removeItem(key: string): Promise<void> };
type Manifest = { version: 1; generation: string; count: number };
const manifestKey = (key: string) => `${key}.secure-manifest`;
const chunkKey = (key: string, manifest: Manifest, index: number) => `${key}.${manifest.generation}.${index}`;
function readManifest(raw: string): Manifest {
  const value = JSON.parse(raw) as Manifest;
  if (value.version !== 1 || !/^[a-z0-9-]+$/.test(value.generation) || !Number.isInteger(value.count) || value.count < 1 || value.count > 10000) throw new Error('Stocarea securizată este invalidă.');
  return value;
}
/** ASCII chunks stay below historical native value limits; manifest commits after all chunks. */
export function createSecureAuthStorage(secure: Store, legacy: Store): Store {
  async function eraseChunks(key: string, manifest: Manifest) {
    await Promise.all(Array.from({ length: manifest.count }, (_, i) => secure.removeItem(chunkKey(key, manifest, i))));
  }
  const adapter: Store = {
    async getItem(key) {
      const raw = await secure.getItem(manifestKey(key));
      if (!raw) {
        const previous = await legacy.getItem(key);
        if (previous !== null) await adapter.setItem(key, previous);
        return previous;
      }
      const manifest = readManifest(raw);
      const chunks = await Promise.all(Array.from({ length: manifest.count }, (_, i) => secure.getItem(chunkKey(key, manifest, i))));
      if (chunks.some(chunk => chunk === null)) throw new Error('Sesiunea securizată nu mai este disponibilă.');
      await legacy.removeItem(key);
      return JSON.parse(chunks.join('')) as string;
    },
    async setItem(key, value) {
      const previous = await secure.getItem(manifestKey(key));
      const encoded = JSON.stringify(value).replace(/[\u007f-\uffff]/g, char => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
      const chunks = encoded.match(/.{1,1500}/g) ?? ['""'];
      const manifest: Manifest = { version: 1, generation: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`, count: chunks.length };
      try {
        for (let i = 0; i < chunks.length; i++) await secure.setItem(chunkKey(key, manifest, i), chunks[i]);
        await secure.setItem(manifestKey(key), JSON.stringify(manifest));
      } catch (error) {
        await eraseChunks(key, manifest).catch(() => {});
        throw error; // Never fall back to plaintext.
      }
      await legacy.removeItem(key);
      if (previous) await eraseChunks(key, readManifest(previous));
    },
    async removeItem(key) {
      const raw = await secure.getItem(manifestKey(key));
      await secure.removeItem(manifestKey(key));
      await legacy.removeItem(key);
      if (raw) await eraseChunks(key, readManifest(raw));
    },
  };
  return adapter;
}

type BrowserStore = { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void };
/** Persist only the PKCE verifier; web tokens are memory-only. SSR never touches browser APIs. */
export function createWebAuthStorage(browserStore: () => BrowserStore | null, legacy: Store): Store {
  const memory = new Map<string, string>();
  return {
    async getItem(key) {
      const browser = browserStore();
      if (!browser) return null;
      await legacy.removeItem(key);
      return key.endsWith('-code-verifier') ? browser.getItem(key) : memory.get(key) ?? null;
    },
    async setItem(key, value) {
      const browser = browserStore();
      if (!browser) return;
      if (key.endsWith('-code-verifier')) browser.setItem(key, value);
      else memory.set(key, value);
      await legacy.removeItem(key);
    },
    async removeItem(key) {
      const browser = browserStore();
      if (!browser) return;
      memory.delete(key);
      browser.removeItem(key);
      await legacy.removeItem(key);
    },
  };
}
