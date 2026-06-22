import type { PersistAdapter, PersistedState } from './types.js'

export const memoryStorage = (): PersistAdapter => {
  const store = new Map<string, string>()
  return {
    get: (key) => store.get(key) ?? null,
    set: (key, value) => {
      store.set(key, value)
    },
    remove: (key) => {
      store.delete(key)
    },
  }
}

export const localStorageAdapter = (): PersistAdapter | null => {
  if (typeof globalThis === 'undefined' || typeof globalThis.localStorage === 'undefined') {
    return null
  }
  const ls = globalThis.localStorage
  return {
    get: (key) => {
      try { return ls.getItem(key) } catch { return null }
    },
    set: (key, value) => {
      try { ls.setItem(key, value) } catch { /* quota or privacy mode */ }
    },
    remove: (key) => {
      try { ls.removeItem(key) } catch { /* ignore */ }
    },
  }
}

const PREFIX = 'rcu:'

export class PersistenceManager {
  constructor(
    private adapter: PersistAdapter,
    private namespace: string,
  ) {}

  private k(id: string): string {
    return `${PREFIX}${this.namespace}:${id}`
  }

  async load(id: string): Promise<PersistedState | null> {
    const raw = await this.adapter.get(this.k(id))
    if (!raw) return null
    try {
      return JSON.parse(raw) as PersistedState
    } catch {
      return null
    }
  }

  async save(state: PersistedState): Promise<void> {
    await this.adapter.set(this.k(state.id), JSON.stringify(state))
  }

  async clear(id: string): Promise<void> {
    await this.adapter.remove(this.k(id))
  }
}
