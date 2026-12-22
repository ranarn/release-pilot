/**
 * Changelog generator.
 *
 * Generates beautiful, categorized markdown changelogs from conventional commits.
 */

import type { ConventionalCommit, NonConventionalCommit, ReleaseRule } from '../core/types.js'

interface ChangelogSection {
  title: string
  commits: ConventionalCommit[]
}

/**
 * Generate a markdown changelog from parsed conventional commits.
 */
export function generateChangelog(
  commits: ConventionalCommit[],
  rules: ReleaseRule[],
  options: {
    repositoryUrl?: string
    includeBody?: boolean
    /** Appended as a "Full Changelog" link, e.g. https://github.com/o/r/compare/v1.0.0...v1.1.0 */
    compareUrl?: string
    /** When set, a last section of this title lists commits with an unmapped type and nonConventionalCommits. */
    otherSectionTitle?: string
    nonConventionalCommits?: NonConventionalCommit[]
  } = {}
): string {
  const { repositoryUrl, includeBody = false, compareUrl, otherSectionTitle, nonConventionalCommits = [] } = options
  const otherNonConventional = otherSectionTitle ? nonConventionalCommits : []

  if (commits.length === 0 && otherNonConventional.length === 0 && !compareUrl) {
    return ''
  }

  // Build section map from rules
  const sectionMap = new Map<string, string>()
  for (const rule of rules) {
    if (rule.section) {
      sectionMap.set(rule.type, rule.section)
    }
  }

  // Group commits into sections
  const sections = groupCommits(commits, sectionMap)

  // Collect breaking changes
  const breakingChanges = commits.filter(c => c.breaking)

  // Build the markdown
  const parts: string[] = []

  const pushCommit = (commit: ConventionalCommit): void => {
    parts.push(formatCommitLine(commit, repositoryUrl))

    if (includeBody && commit.body) {
      parts.push(formatBody(commit.body))
    }
  }

  // Breaking changes section (always first if present)
  if (breakingChanges.length > 0) {
    parts.push('### 💥 Breaking Changes\n')
    for (const commit of breakingChanges) {
      pushCommit(commit)

      // Include breaking change details from footer
      const breakingFooter = commit.footers.find(f => f.key === 'BREAKING CHANGE' || f.key === 'BREAKING-CHANGE')
      if (breakingFooter) {
        parts.push(`  > ${breakingFooter.value}\n`)
      }
    }
    parts.push('')
  }

  // Regular sections
  for (const section of sections) {
    // Skip if all commits in this section are already listed as breaking
    const nonBreaking = section.commits.filter(c => !c.breaking)
    if (nonBreaking.length === 0) continue

    parts.push(`### ${section.title}\n`)
    for (const commit of nonBreaking) {
      pushCommit(commit)
    }
    parts.push('')
  }

  if (otherSectionTitle) {
    const unmapped = commits.filter(c => !c.breaking && !sectionMap.has(c.type))
    if (unmapped.length > 0 || otherNonConventional.length > 0) {
      parts.push(`### ${otherSectionTitle}\n`)
      for (const commit of unmapped) {
        pushCommit(commit)
      }
      for (const commit of otherNonConventional) {
        parts.push(`- ${commit.subject}${formatHash(commit.hash, repositoryUrl)}`)
      }
      parts.push('')
    }
  }

  if (compareUrl) {
    parts.push(`**Full Changelog**: ${compareUrl}`)
  }

  return parts.join('\n').trim()
}

/**
 * Format a single commit as a markdown list item.
 */
function formatCommitLine(commit: ConventionalCommit, repositoryUrl?: string): string {
  const scope = commit.scope ? `**${commit.scope}:** ` : ''

  return `- ${scope}${commit.description}${formatHash(commit.hash, repositoryUrl)}`
}

/**
 * Format the short hash suffix of a changelog line, linked when the repository is known.
 */
function formatHash(hash: string, repositoryUrl?: string): string {
  if (!hash) return ''

  const short = hash.slice(0, 7)
  return repositoryUrl ? ` ([${short}](${repositoryUrl}/commit/${hash}))` : ` (${short})`
}

/**
 * Indent a commit body so it renders under its list item.
 */
function formatBody(body: string): string {
  const bodyLines = body
    .split('\n')
    .map(line => `  ${line}`)
    .join('\n')
  return `${bodyLines}\n`
}

/**
 * Group commits into changelog sections based on their type.
 */
function groupCommits(commits: ConventionalCommit[], sectionMap: Map<string, string>): ChangelogSection[] {
  const groups = new Map<string, ConventionalCommit[]>()

  for (const commit of commits) {
    const sectionTitle = sectionMap.get(commit.type)
    if (!sectionTitle) continue // Skip types without a section

    const existing = groups.get(sectionTitle) || []
    existing.push(commit)
    groups.set(sectionTitle, existing)
  }

  // Preserve the order defined by the rules
  const orderedSections: ChangelogSection[] = []
  const seenTitles = new Set<string>()

  for (const [, title] of sectionMap) {
    if (seenTitles.has(title)) continue
    seenTitles.add(title)

    const sectionCommits = groups.get(title)
    if (sectionCommits && sectionCommits.length > 0) {
      orderedSections.push({ title, commits: sectionCommits })
    }
  }

  return orderedSections
}
