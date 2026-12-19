/** The Search Console property linked to a site and the encrypted refresh token that reads it. */
export const searchConsole = (big: string): string => `
CREATE TABLE IF NOT EXISTS search_console (
  site_id TEXT PRIMARY KEY,
  property TEXT NOT NULL DEFAULT '',
  token TEXT NOT NULL,
  linked_at ${big} NOT NULL
);
`
