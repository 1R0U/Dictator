const memory = new Map<string, string | null>();

function storage() {
  try { return typeof window !== 'undefined' ? window.localStorage : null; }
  catch { return null; }
}

const AsyncStorage = {
  async getItem(key: string) {
    if (memory.has(key)) return memory.get(key) ?? null;
    try { return storage()?.getItem(key) ?? null; }
    catch { return memory.get(key) ?? null; }
  },
  async setItem(key: string, value: string) {
    const target = storage();
    try { target?.setItem(key, value); } catch { /* use memory fallback */ }
    memory.set(key, value);
  },
  async getDurableItem(key: string) {
    const target = storage();
    if (!target) throw new Error('Durable browser storage is unavailable');
    return target.getItem(key);
  },
  async updateDurableItem<T>(key: string, update: (current: string | null) => { value?: string, result: T }): Promise<T> {
    const write = () => {
      const target = storage();
      if (!target) throw new Error('Durable browser storage is unavailable');
      const { value, result } = update(target.getItem(key));
      if (value !== undefined) {
        target.setItem(key, value);
        memory.set(key, value);
      }
      return result;
    };
    // Serialize archive updates across tabs on browsers that support Web Locks.
    const locks = typeof window !== 'undefined' ? window.navigator?.locks : undefined;
    return locks ? locks.request(key, write) : write();
  },
  async removeItem(key: string) {
    try { storage()?.removeItem(key); } catch { /* memory is still cleared */ }
    memory.set(key, null);
  },
};

export default AsyncStorage;
