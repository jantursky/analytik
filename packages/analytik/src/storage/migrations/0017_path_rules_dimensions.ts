/**
 * Per-site path rules (a JSON list of exclude and rewrite rules, empty for every existing site), and the language and
 * screen size bucket of a session. Sessions stored before this have neither, and report them as unknown.
 */
export const pathRulesAndDimensions = (): string => `
ALTER TABLE sites ADD COLUMN path_rules TEXT NOT NULL DEFAULT '[]';
ALTER TABLE sessions ADD COLUMN language TEXT;
ALTER TABLE sessions ADD COLUMN screen_bucket TEXT;
`
