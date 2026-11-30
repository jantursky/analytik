import type { ColumnTypes } from './0001_init'

/**
 * Crawler requests as counts per 15-minute slot, site, crawler and page, instead of one row per request. The slot is
 * the UTC start of the 15 minutes, in milliseconds; every time-zone offset in use is a whole multiple of 15 minutes, so a
 * slot never straddles a local day. Existing `bot_requests` rows are folded into their slots, so totals stay exact.
 */
export const botCounts = ({ big }: Pick<ColumnTypes, 'big'>): string => `
CREATE TABLE bot_counts (site_id TEXT NOT NULL, slot ${big} NOT NULL, crawler TEXT NOT NULL, category TEXT NOT NULL, path TEXT NOT NULL, requests ${big} NOT NULL, PRIMARY KEY (site_id, slot, crawler, path));
INSERT INTO bot_counts SELECT site_id, ts/900000*900000, crawler, MIN(category), path, COUNT(*) FROM bot_requests GROUP BY 1, 2, 3, 5;
DROP TABLE bot_requests;
`
