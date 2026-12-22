/**
 * Rolling draft release.
 *
 * Selects the tags and the draft a rolling draft release is built from, and
 * builds its body within the size limit.
 */

import type { CommitMessage, ReleaseRule, ReleaseSummary, TagInfo } from '../core/types.js'

import * as semver from 'semver'

import { generateChangelog } from './changelog.js'
import { listNonConventionalCommits, parseCommits } from './commits.js'
import { groupDependencyUpdates } from './dependencies.js'
import { findLatestTag } from './tags.js'

export const ROLLING_DRAFT_MARKER = '<!-- release-pilot:rolling-draft -->'

export const MAX_RELEASE_BODY_LENGTH = 125_000

/**
 * Return the highest tag that is a stable semver version.
 */
export function findStableTag(tags: TagInfo[]): TagInfo | null {
  return findLatestTag(tags.filter(t => isSemver(t.version) && semver.prerelease(t.version) === null))
}

/**
 * Return the highest stable tag that has a published, non-prerelease release.
 */
export function findBaselineTag(tags: TagInfo[], releases: ReleaseSummary[]): TagInfo | null {
  const published = new Set(releases.filter(r => !r.draft && !r.prerelease).map(r => r.tag))
  return findStableTag(tags.filter(t => published.has(t.name)))
}

/**
 * Return the rolling drafts for the tag prefix, newest first.
 */
export function findRollingDrafts(releases: ReleaseSummary[], prefix: string): ReleaseSummary[] {
  return releases.filter(r => r.draft && hasMarkerLine(r.body) && r.tag.startsWith(prefix) && isSemver(r.tag.slice(prefix.length))).sort((a, b) => b.id - a.id)
}

/**
 * Build the changelog and body of a rolling draft from the commits it covers, newest first.
 * A body over the limit loses dependency lines first, then the oldest entries.
 */
export function buildDraftBody(
  commits: CommitMessage[],
  rules: ReleaseRule[],
  options: {
    repositoryUrl?: string
    includeBody?: boolean
    compareUrl?: string
    otherSectionTitle: string
    groupDependencies: boolean
    maxLength?: number
  }
): { changelog: string; body: string } {
  const { groupDependencies, maxLength = MAX_RELEASE_BODY_LENGTH, ...changelogOptions } = options
  const dependencyCommits = groupDependencies ? commits : []
  const { updates, grouped } = groupDependencyUpdates(dependencyCommits)
  const groupedHashes = new Set(grouped.map(c => c.hash))
  const conventional = parseCommits(commits)
  const nonConventional = listNonConventionalCommits(commits)
  const listedHashes = new Set([...conventional, ...nonConventional].map(c => c.hash))
  const oldestFirst = commits
    .map(c => c.hash)
    .filter(hash => listedHashes.has(hash) && !groupedHashes.has(hash))
    .reverse()

  const render = (omitted: number): { changelog: string; body: string } => {
    const dropped = new Set(oldestFirst.slice(0, Math.max(0, omitted - updates.length)))
    const changelog = generateChangelog(
      conventional.filter(c => !dropped.has(c.hash)),
      rules,
      {
        ...changelogOptions,
        nonConventionalCommits: nonConventional.filter(c => !dropped.has(c.hash)),
        dependencyCommits,
        dependencyLineLimit: Math.max(0, updates.length - omitted),
        omittedEntries: omitted,
      }
    )
    return { changelog, body: [changelog, ROLLING_DRAFT_MARKER].filter(Boolean).join('\n\n') }
  }

  const full = render(0)
  if (full.body.length <= maxLength) return full

  // Fewest omissions that fit; a binary search because a long history has thousands of entries
  let low = 1
  let high = updates.length + oldestFirst.length
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    if (render(middle).body.length <= maxLength) high = middle
    else low = middle + 1
  }
  return render(low)
}

// A whole line, so a changelog quoting the marker in a commit subject does not claim a draft.
// Text added after the marker is allowed.
function hasMarkerLine(body: string): boolean {
  return body.split('\n').some(line => line.trimEnd() === ROLLING_DRAFT_MARKER)
}

// semver.valid also accepts a leading "v", which would let a tag of another prefix through
function isSemver(version: string): boolean {
  return /^\d/.test(version) && semver.valid(version) !== null
}
