// Reads one version's section out of CHANGELOG.md; used by scripts/release.js.

/** The text of `## [version]` up to the next `## ` heading, or null when the version has no section. */
export function changelogSection(changelog, version) {
  const start = changelog.indexOf(`## [${version}]`)
  if (start === -1) return null
  const rest = changelog.slice(start + 1)
  const next = rest.search(/^## /m)
  return next === -1 ? rest : rest.slice(0, next)
}

/** Whether a section lists at least one entry. */
export function hasEntries(section) {
  return section !== null && /^\s*[-*] \S/m.test(section)
}
