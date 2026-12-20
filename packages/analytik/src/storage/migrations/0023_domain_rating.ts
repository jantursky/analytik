/**
 * The site's Ahrefs Domain Rating and when it was read (`domain_rating_at`), plus the dark-theme icon of a site. The
 * light icon stays in `site_icons`; `site_icons_dark` holds the one the page offers for a dark theme, when it differs.
 */
export const domainRating = (): string => `
ALTER TABLE sites ADD COLUMN domain_rating REAL;
ALTER TABLE sites ADD COLUMN domain_rating_at BIGINT;
ALTER TABLE sites ADD COLUMN domain_rating_previous REAL;
ALTER TABLE sites ADD COLUMN domain_rating_changed_at BIGINT;
CREATE TABLE IF NOT EXISTS site_icons_dark (
  site_id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  data TEXT NOT NULL,
  hash TEXT NOT NULL,
  fetched_at BIGINT NOT NULL
);
`
