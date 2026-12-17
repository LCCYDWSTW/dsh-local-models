/**
 * Small path / revision validators shared by the catalog and download layers.
 * Repository file paths are untrusted input: never join them to a local root
 * without validating them first.
 */

/** True for a positive-length relative path with no traversal or drive prefix. */
export function isSafeRelativePath(rel: string): boolean {
  if (typeof rel !== 'string') return false
  if (rel.length === 0 || rel.length > 1024) return false
  if (rel.includes('\0')) return false
  const normalized = rel.replace(/\\/g, '/')
  if (normalized.startsWith('/')) return false
  if (/^[A-Za-z]:/.test(normalized)) return false
  const parts = normalized.split('/')
  return parts.every(part => part !== '' && part !== '.' && part !== '..')
}

/** Normalize separators and reject unsafe relative paths. */
export function normalizeRelativePath(rel: string): string {
  if (!isSafeRelativePath(rel)) throw new Error('不安全的相对路径')
  return rel.replace(/\\/g, '/').replace(/\/+/g, '/')
}

export function isCommitSha(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{40}$/i.test(value)
}

export function isSha256Hex(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/i.test(value)
}

/** Encode a repository-relative path segment by segment (slashes kept). */
export function encodePathSegments(rel: string): string {
  return rel.split('/').map(segment => encodeURIComponent(segment)).join('/')
}

/** ModelScope owner / repo names are slightly more permissive than HF. */
export function isValidRepoId(repoId: unknown): repoId is string {
  if (typeof repoId !== 'string') return false
  const trimmed = repoId.trim()
  if (trimmed.length < 3 || trimmed.length > 160) return false
  return /^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}\/[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(trimmed)
}
