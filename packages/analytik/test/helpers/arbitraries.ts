import fc from 'fast-check'

/**
 * Property tests run from a fixed seed, so a run is the same everywhere; a failure prints the seed, the path and the
 * shrunk input, and `ANALYTIK_FC_SEED=<seed>` replays another one. Runs are few, because each can start a server.
 */
export const SEED = Number(process.env.ANALYTIK_FC_SEED ?? 20260101)

export const params = (numRuns = 100): fc.Parameters<unknown> => ({
  seed: SEED,
  numRuns,
  verbose: fc.VerbosityLevel.Verbose,
})

/** Text with the characters that matter: separators, wildcards, quotes, control characters and non-Latin letters. */
export const nasty = fc.oneof(
  fc.string({ maxLength: 60 }),
  fc.stringMatching(/^[|!*/:?#&=%.\-_'" \\é中]{0,40}$/),
  fc.constantFrom('', '!', '|', '*', '**', '!*', '*x*', '||', '%', '_', "'; DROP TABLE sessions; --", 'a\u0000b'),
)

/** Anything JSON can hold, with a bounded depth. */
export const json: fc.Arbitrary<unknown> = fc.jsonValue({ maxDepth: 3 })

/** A URL-ish string: mostly parseable, sometimes not. */
export const urlish = fc.oneof(
  fc.webUrl({ withQueryParameters: true, withFragments: true }),
  fc.constantFrom('https://example.com/', 'https://example.com/a?b=c#d', 'not a url', '//x', 'javascript:alert(1)', ''),
  nasty,
)
