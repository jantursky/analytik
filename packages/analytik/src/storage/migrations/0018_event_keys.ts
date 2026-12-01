import type { ColumnTypes } from './0001_init'

/**
 * Idempotency keys of events a backend sends to `POST /v1/events`, so a retried request records nothing twice. A key
 * counts for a day; older rows are deleted as new keys arrive.
 */
export const eventKeys = ({ big }: Pick<ColumnTypes, 'big'>): string => `
CREATE TABLE event_keys (site_id TEXT NOT NULL, key TEXT NOT NULL, ts ${big} NOT NULL, PRIMARY KEY (site_id, key));
`
