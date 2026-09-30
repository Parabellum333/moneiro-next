/**
 * Shared helpers for structural source scans. Comments describe the rules a
 * boundary test enforces, and string literals carry copy; neither executes,
 * so scans strip them before looking for banned primitives.
 */

/** Removes block comments and `//` line comments (keeping `://` in URLs). */
export const stripComments = (s: string): string =>
  s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

/** Replaces every single-, double- and back-quoted literal with `''`. */
export const stripStrings = (s: string): string =>
  s.replace(/'[^']*'|"[^"]*"|`[^`]*`/g, "''")
