/**
 * Subscriptions that started without a payment, such as a free trial, with the visitor named at the start. The first
 * payment of one is a new customer, not a renewal.
 */
export const subscriptionStarts = (big: string): string => `
CREATE TABLE IF NOT EXISTS subscription_starts (
  site_id TEXT NOT NULL,
  subscription_id TEXT NOT NULL,
  visitor_id TEXT,
  session_id TEXT,
  ts ${big} NOT NULL,
  PRIMARY KEY (site_id, subscription_id)
);
CREATE INDEX IF NOT EXISTS subscription_starts_ts ON subscription_starts (site_id, ts);
`
