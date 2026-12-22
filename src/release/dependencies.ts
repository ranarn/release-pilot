/**
 * Dependency update grouping.
 *
 * Recognizes dependency update commits, such as Dependabot's, and collapses them
 * into one update per package.
 */

import { parseCommit } from './commits.js'

export interface DependencyUpdate {
  name: string
  from: string
  to: string
  count: number
}

type PackageChange = Omit<DependencyUpdate, 'count'>

// Names and versions exclude <, > and backticks so they cannot carry HTML tags or code spans into the changelog
const TOKEN = '[^\\s<>`]+'
// Dependabot wraps commit SHA versions in backticks, which stripBackticks() removes
const VERSION = `\`${TOKEN}\`|${TOKEN}`
const UPDATES_LINE_REGEX = new RegExp(`^Updates \`(${TOKEN})\` from (${VERSION}) to (${VERSION})$`)
const SUBJECT_REGEX = new RegExp(`^bump (${TOKEN}) from (${VERSION}) to (${VERSION})(?: in (?:/\\S*|the \\S+ directory))?$`, 'i')

/**
 * Split commits into the dependency update commits, with their updates per package,
 * and the remaining commits. Expects the newest commit first, as git log lists them.
 */
export function groupDependencyUpdates<T extends { message: string }>(commits: T[]): { updates: DependencyUpdate[]; grouped: T[]; remaining: T[] } {
  const byName = new Map<string, DependencyUpdate>()
  const grouped: T[] = []
  const remaining: T[] = []

  // Oldest first, so the first change seen holds the old version and the last one the new
  for (const commit of [...commits].reverse()) {
    const changes = packageChanges(commit.message)

    if (changes.length === 0) {
      remaining.unshift(commit)
      continue
    }

    grouped.unshift(commit)

    for (const { name, from, to } of changes) {
      const update = byName.get(name)
      if (update) {
        update.to = to
        update.count++
      } else {
        byName.set(name, { name, from, to, count: 1 })
      }
    }
  }

  const updates = [...byName.values()].sort((a, b) => a.name.localeCompare(b.name, 'en'))
  return { updates, grouped, remaining }
}

/**
 * The packages a commit updates, or none when it is not a groupable dependency update.
 */
function packageChanges(message: string): PackageChange[] {
  // A subject without a Conventional Commits prefix is read as a chore, so both kinds share the footer parsing
  const commit = parseCommit(message) ?? parseCommit(`chore: ${message.trim()}`)
  if (!commit || commit.breaking) return []

  const isDependencyCommit = ['build', 'chore', 'deps'].includes(commit.type) || commit.scope === 'deps' || commit.scope === 'deps-dev'
  if (!isDependencyCommit || !/^bump\b/i.test(commit.description)) return []

  const lines = new Set(
    message
      .split('\n')
      .map(line => line.trim())
      .filter(line => line.startsWith('Updates `'))
  )
  const matches = lines.size > 0 ? [...lines].map(line => line.match(UPDATES_LINE_REGEX)) : [commit.description.match(SUBJECT_REGEX)]
  const changes = matches.flatMap(match => {
    const [, name, from, to] = match ?? []
    return name && from && to ? [{ name, from: stripBackticks(from), to: stripBackticks(to) }] : []
  })

  // Grouping a partly parsed commit would drop the unparsed packages from the changelog
  return changes.length === matches.length ? changes : []
}

function stripBackticks(version: string): string {
  return version.replaceAll('`', '')
}
