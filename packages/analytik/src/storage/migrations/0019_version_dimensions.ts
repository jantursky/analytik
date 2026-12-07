/**
 * The browser and system of a session with their major version (`Chrome 131`, `Android 14`). Sessions stored before
 * this have neither, and still count under their browser and system.
 */
export const versionDimensions = (): string => `
ALTER TABLE sessions ADD COLUMN browser_version TEXT;
ALTER TABLE sessions ADD COLUMN os_version TEXT;
`
