/** Per-site channel rules (a JSON list that maps a host or a tag to a channel, empty for every existing site). */
export const channelRules = (): string => `
ALTER TABLE sites ADD COLUMN channel_rules TEXT NOT NULL DEFAULT '[]';
`
