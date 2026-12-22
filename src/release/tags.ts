/**
 * Tag selection.
 *
 * Picks the relevant semver tags out of the repository's tag list.
 */

import type { TagInfo } from '../core/types.js'

import * as semver from 'semver'

/**
 * Return the tags that count as versions: those with a valid semver version. With an empty
 * prefix, `v` tags count only when no tag is valid semver starting with a digit.
 */
function versionTags(tags: TagInfo[]): TagInfo[] {
  const valid = tags.filter(t => semver.valid(t.version))
  // The version is the whole tag name only for an empty prefix, so other prefixes never match
  const unprefixed = valid.filter(t => t.version === t.name && /^\d/.test(t.name))
  return unprefixed.length > 0 ? unprefixed : valid
}

/**
 * Return the highest tag that counts as a version (see `versionTags`), or null when none does.
 */
export function findLatestTag(tags: TagInfo[]): TagInfo | null {
  const sorted = versionTags(tags).sort((a, b) => semver.rcompare(a.version, b.version))
  return sorted[0] ?? null
}

/**
 * Return the highest tag that counts as a version (see `versionTags`) among the stable ones.
 */
export function findLatestStableTag(tags: TagInfo[]): TagInfo | null {
  return findLatestTag(tags.filter(t => semver.valid(t.version) && semver.prerelease(t.version) === null))
}

/**
 * Return the highest tag that counts as a version (see `versionTags`) among those strictly
 * below the given tag's version.
 */
export function findPreviousTag(tags: TagInfo[], current: TagInfo): TagInfo | null {
  return findLatestTag(tags.filter(t => semver.valid(t.version) && semver.lt(t.version, current.version)))
}

/**
 * Return the highest tag that counts as a version (see `versionTags`) pointing at the given commit,
 * or null when the commit carries none.
 */
export function findTagOnCommit(tags: TagInfo[], sha: string): TagInfo | null {
  const commit = sha.toLowerCase()
  // Narrowed to the commit only afterwards: which tags count is decided by the whole repository
  return findLatestTag(versionTags(tags).filter(t => t.sha.toLowerCase() === commit))
}
