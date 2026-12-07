declare module 'virtual:analytik-standalone' {
  /** The dashboard app, its stylesheet, the tracker script and its opt-in vitals and extras scripts, built into strings at package build time. */
  const assets: { js: string; css: string; tracker: string; vitals: string; extras: string }
  export default assets
}

declare module '*.svg?raw' {
  const source: string
  export default source
}
