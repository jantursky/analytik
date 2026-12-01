import { createContext, type ReactNode, useEffect, useState } from 'react'

import { createClient } from '../client/index'
import { noopEngine } from '../tracker/engine'
import type { Analytik, AnalytikOptions } from '../tracker/types'
import { createDeferred } from './deferred'

const warned = new Set<string>()

function inDevelopment(): boolean {
  try {
    // Bundlers replace this expression; where nothing does and `process` does not exist, there is no warning.
    return process.env.NODE_ENV !== 'production'
  } catch {
    return false
  }
}

/** Options travel as JSON, so a function or a value JSON cannot hold is lost; say so once, while developing. */
function warnUnserializable(options: object): void {
  if (!inDevelopment()) return
  for (const [name, value] of Object.entries(options)) {
    if (typeof value !== 'function' && typeof value !== 'bigint' && typeof value !== 'symbol') continue
    if (warned.has(name)) continue
    warned.add(name)
    console.warn(
      `analytik: the option "${name}" is a ${typeof value} and is ignored; options of <AnalytikProvider> must be plain data (or pass a client).`,
    )
  }
}

export const AnalytikContext = createContext<Analytik>(noopEngine)

export type AnalytikProviderProps = { children?: ReactNode } & (
  | { /** A client you created with `createClient()`; the provider does not destroy it. */ client: Analytik }
  | (AnalytikOptions & { client?: undefined })
)

/** Provides a client to `useAnalytik()`: the one passed in, or one created from the options (in an effect). */
export function AnalytikProvider({ children, client, ...options }: AnalytikProviderProps) {
  const [deferred] = useState(createDeferred)
  // Options are plain data, so a serialized key recreates the client only when they really change.
  if (!client) warnUnserializable(options)
  const optionsKey = client ? '' : JSON.stringify(options)

  useEffect(() => {
    if (optionsKey) return deferred.attach(createClient(JSON.parse(optionsKey) as AnalytikOptions))
  }, [deferred, optionsKey])

  return <AnalytikContext value={client ?? deferred}>{children}</AnalytikContext>
}
