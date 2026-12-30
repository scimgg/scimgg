/** The parts of the browser's CacheStorage the offline code uses; Node has none. */
export function createFakeCaches() {
  const stores = new Map<string, Map<string, Blob>>();
  const pathOf = (key: string | Request) => (typeof key === 'string' ? key : new URL(key.url).pathname);
  const open = async (name: string) => {
    const entries = stores.get(name) ?? new Map<string, Blob>();
    stores.set(name, entries);
    return {
      put: async (key: string | Request, response: Response) => {
        entries.set(pathOf(key), await response.blob());
      },
      match: async (key: string | Request) => {
        const blob = entries.get(pathOf(key));
        return blob && new Response(blob);
      },
      delete: async (key: string | Request) => entries.delete(pathOf(key)),
      keys: async () => [...entries.keys()].map((path) => new Request(`http://localhost${path}`)),
    };
  };
  return { open, has: async (name: string) => stores.has(name), delete: async (name: string) => stores.delete(name) };
}
