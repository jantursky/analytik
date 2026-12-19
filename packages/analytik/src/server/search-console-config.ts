import type { CreateAnalytikOptions } from './types'

export interface SearchConsoleConfig {
  clientId: string
  clientSecret: string
  /** What tokens are encrypted and the OAuth state is signed with. */
  secret: string
  redirectUri: string | undefined
  fetch: typeof fetch
}

/** The report's settings, or undefined when it is off. Fails at startup when tokens could not be encrypted. */
export function searchConsoleConfig(options: CreateAnalytikOptions): SearchConsoleConfig | undefined {
  const given = options.searchConsole
  if (!given?.clientId || !given.clientSecret) return undefined
  const admin = options.admin
  const secret = given.secret ?? (admin && 'secret' in admin ? admin.secret : undefined)
  if (!secret || secret.length < 32) {
    throw new Error('analytik: searchConsole needs a secret of at least 32 characters (searchConsole.secret).')
  }
  return {
    clientId: given.clientId,
    clientSecret: given.clientSecret,
    secret,
    redirectUri: given.redirectUri,
    fetch: given.fetch ?? ((input, init) => fetch(input, init)),
  }
}
