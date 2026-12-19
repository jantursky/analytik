/** Per-site spike and drop alert rules (a JSON list, empty for every existing site). */
export const alertRules = (): string => `
ALTER TABLE sites ADD COLUMN alert_rules TEXT NOT NULL DEFAULT '[]';
`
