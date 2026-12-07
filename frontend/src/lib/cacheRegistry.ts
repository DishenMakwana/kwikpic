import type { GlobalCacheRegistry } from "@/types/cache";

declare global {
  var __appCacheRegistry: GlobalCacheRegistry | undefined;
}

export class BoundedMap<K, V> extends Map<K, V> {
  constructor(private readonly maxSize = 200) {
    super();
  }

  override get(key: K): V | undefined {
    const value = super.get(key);
    if (value !== undefined) {
      super.delete(key);
      super.set(key, value);
    }
    return value;
  }

  override set(key: K, value: V): this {
    if (super.has(key)) {
      super.delete(key);
    } else if (super.size >= this.maxSize) {
      const oldestKey = super.keys().next().value;
      if (oldestKey !== undefined) {
        super.delete(oldestKey);
      }
    }
    return super.set(key, value);
  }
}

function getRegistry(): GlobalCacheRegistry {
  if (!globalThis.__appCacheRegistry) {
    globalThis.__appCacheRegistry = new Map<string, Map<unknown, unknown>>();
  }
  return globalThis.__appCacheRegistry;
}

export function getGlobalCache<K, V>(
  cacheKey: string,
  maxSize = 200
): Map<K, V> {
  const registry = getRegistry();
  let existing = registry.get(cacheKey);
  if (!existing) {
    existing = new BoundedMap<unknown, unknown>(maxSize);
    registry.set(cacheKey, existing);
  }
  return existing as unknown as Map<K, V>;
}

export function clearAllGlobalCaches(): void {
  const registry = getRegistry();
  for (const cacheMap of registry.values()) {
    cacheMap.clear();
  }
}
