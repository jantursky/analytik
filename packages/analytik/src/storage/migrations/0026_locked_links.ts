/**
 * A share link may carry a filter that everything read through it is limited to, and a site may leave out the traffic
 * of chosen countries.
 */
export const lockedLinks = (): string => `
ALTER TABLE share_links ADD COLUMN filter TEXT;
ALTER TABLE sites ADD COLUMN blocked_countries TEXT NOT NULL DEFAULT '[]';
`
