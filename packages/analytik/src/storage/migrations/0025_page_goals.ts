/**
 * Goals that are a page: a JSON list of `{ name, path }` per site, applied when reports are read. Funnels gain a mode
 * in which each step must directly follow the one before.
 */
export const pageGoals = (): string => `
ALTER TABLE sites ADD COLUMN page_goals TEXT NOT NULL DEFAULT '[]';
ALTER TABLE funnels ADD COLUMN strict INTEGER NOT NULL DEFAULT 0;
`
