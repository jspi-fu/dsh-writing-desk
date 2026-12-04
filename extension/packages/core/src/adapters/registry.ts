import type { PlatformAdapter, AdapterRegistryEntry, PreprocessConfig } from './types'
import { DEFAULT_PREPROCESS_CONFIG } from './types'
import type { RuntimeInterface } from '../runtime/interface'
import type { PlatformMeta } from '../types'

class AdapterRegistry {
  private adapters: Map<string, AdapterRegistryEntry> = new Map()
  private instances: Map<string, PlatformAdapter> = new Map()
  private runtime?: RuntimeInterface

  setRuntime(runtime: RuntimeInterface): void {
    this.runtime = runtime
    this.instances.clear()
  }

  register(entry: AdapterRegistryEntry): void {
    this.adapters.set(entry.meta.id, entry)
  }

  registerAll(entries: AdapterRegistryEntry[]): void {
    entries.forEach(entry => this.register(entry))
  }

  async get(platformId: string): Promise<PlatformAdapter | null> {
    if (this.instances.has(platformId)) {
      return this.instances.get(platformId)!
    }

    const entry = this.adapters.get(platformId)
    if (!entry) {
      return null
    }

    if (!this.runtime) {
      throw new Error('Runtime not set. Call setRuntime() first.')
    }

    const adapter = entry.factory(this.runtime)
    await adapter.init(this.runtime)
    this.instances.set(platformId, adapter)

    return adapter
  }

  getAllMeta(): PlatformMeta[] {
    return Array.from(this.adapters.values()).map(entry => entry.meta)
  }

  has(platformId: string): boolean {
    return this.adapters.has(platformId)
  }

  getRegisteredIds(): string[] {
    return Array.from(this.adapters.keys())
  }

  clear(): void {
    this.adapters.clear()
    this.instances.clear()
  }

  getPreprocessConfig(platformId: string): PreprocessConfig {
    const entry = this.adapters.get(platformId)
    return {
      ...DEFAULT_PREPROCESS_CONFIG,
      ...(entry?.preprocessConfig || {}),
    }
  }

  getPreprocessConfigs(platformIds: string[]): Record<string, PreprocessConfig> {
    const configs: Record<string, PreprocessConfig> = {}
    for (const id of platformIds) {
      configs[id] = this.getPreprocessConfig(id)
    }
    return configs
  }
}

export const adapterRegistry = new AdapterRegistry()

export function registerAdapter(entry: AdapterRegistryEntry): void {
  adapterRegistry.register(entry)
}

export async function getAdapter(platformId: string): Promise<PlatformAdapter | null> {
  return adapterRegistry.get(platformId)
}

export function getPreprocessConfig(platformId: string): PreprocessConfig {
  return adapterRegistry.getPreprocessConfig(platformId)
}

export function getPreprocessConfigs(platformIds: string[]): Record<string, PreprocessConfig> {
  return adapterRegistry.getPreprocessConfigs(platformIds)
}
