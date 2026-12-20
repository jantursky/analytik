import type { CreateAnalytikOptions } from './types'

export interface AhrefsConfig {
  apiKey: string
  fetch: typeof fetch
}

/** The Domain Rating settings, or undefined when it is off. */
export function ahrefsConfig(options: CreateAnalytikOptions): AhrefsConfig | undefined {
  const given = options.ahrefs
  if (!given?.apiKey) return undefined
  return { apiKey: given.apiKey, fetch: given.fetch ?? ((input, init) => fetch(input, init)) }
}
