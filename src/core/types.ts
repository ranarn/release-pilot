/**
 * Type definitions for Release Pilot.
 */

/** Supported SemVer bump types. */
export type BumpType = 'major' | 'minor' | 'patch' | 'none'

/** A parsed conventional commit. */
export interface ConventionalCommit {
  /** The raw commit message (full). */
  raw: string
  /** The commit type (e.g., feat, fix, chore). */
  type: string
  /** Optional scope (e.g., "api" in "feat(api): ..."). */
  scope: string | null
  /** Whether this commit has a breaking change indicator. */
  breaking: boolean
  /** The commit description (subject line after the colon). */
  description: string
  /** The commit body (if any). */
  body: string | null
  /** Footer key-value pairs. */
  footers: Footer[]
  /** The commit SHA. */
  hash: string
}

/** A commit as read from git. */
export interface CommitMessage {
  message: string
  hash: string
}

/** A commit that does not follow Conventional Commits, as listed in a changelog. */
export interface NonConventionalCommit {
  /** The subject line, without a trailing squash PR number. */
  subject: string
  /** The commit SHA. */
  hash: string
}

/** A footer entry from a conventional commit. */
export interface Footer {
  key: string
  value: string
}

/** A git tag with its associated metadata. */
export interface TagInfo {
  name: string
  sha: string
  version: string
}

/** A release rule mapping commit types to bump types. */
export interface ReleaseRule {
  type: string
  bump: BumpType
  section: string
}

/** The result of the version calculation. */
export interface VersionResult {
  /** The new version string (without prefix). */
  version: string
  /** The new tag (with prefix). */
  tag: string
  /** The previous version (without prefix), or null if first release. */
  previousVersion: string | null
  /** The previous tag (with prefix), or null if first release. */
  previousTag: string | null
  /** The bump type applied. */
  bump: BumpType
  /** Whether this is the initial release. */
  isInitial: boolean
}

/** Configuration parsed from action inputs. */
export interface ActionConfig {
  token: string
  prefix: string
  defaultBump: BumpType | 'false'
  initialVersion: string
  prerelease: boolean
  prereleaseSuffix: string
  branches: string[]
  createRelease: boolean
  releaseDraft: boolean
  releaseTitle: string
  annotated: boolean
  commitSha: string
  dryRun: boolean
  customRules: ReleaseRule[]
  includeBodyInChangelog: boolean
  /** Title of the changelog section for commits no other section covers; empty disables it. */
  changelogOtherSection: string
  /** Collapse dependency updates into one changelog line per package; undefined when the input is unset. */
  groupDependencyUpdates: boolean | undefined
  /** Keep one draft release covering every change since the last published release. */
  rollingDraft: boolean
  /** Below 1.0.0, turn major bumps (e.g. breaking changes) into minor bumps. */
  bumpMinorPreMajor: boolean
  /** When false, fail before tagging instead of releasing a new major version. */
  allowMajor: boolean
  /** Create/update a floating major version tag (e.g., v2 → latest v2.x.x). */
  majorTag: boolean
  /** Create/update a floating minor version tag (e.g., v2.3 → latest v2.3.x). */
  minorTag: boolean
  /** Newline-separated glob patterns of files to upload to the GitHub Release. */
  releaseFiles: string
}

/** A GitHub Release as listed, for selecting the rolling draft and its baseline. */
export interface ReleaseSummary {
  id: number
  tag: string
  draft: boolean
  prerelease: boolean
  body: string
}

/** A GitHub Release as needed to upload assets and publish it. */
export interface ReleaseInfo {
  id: number
  draft: boolean
  htmlUrl: string
  /** RFC 6570 URL template for asset uploads, as returned by the API. */
  uploadUrl: string
}
