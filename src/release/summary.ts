/**
 * GitHub Actions Job Summary generator.
 *
 * Creates a beautiful summary table in the Actions UI.
 */

import type { ConventionalCommit, VersionResult } from '../core/types.js'

import * as core from '@actions/core'

/** The outcome of a rolling draft refresh; releaseUrl is null in a dry run. */
export interface DraftRefresh {
  tag: string
  baselineTag: string | null
  changelog: string
  releaseUrl: string | null
}

// addTable emits an HTML table, inside which Markdown is not parsed
function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

function code(text: string): string {
  return `<code>${escapeHtml(text)}</code>`
}

function link(text: string, url: string): string {
  return `<a href="${escapeHtml(url)}">${text}</a>`
}

/**
 * Write the job summary of a run that only refreshed the rolling draft.
 */
export async function writeDraftSummary(draft: DraftRefresh): Promise<void> {
  const { tag, baselineTag, changelog, releaseUrl } = draft

  core.summary.addRaw(releaseUrl ? '# ✈️ Release Pilot — Draft Release\n\n' : '# ✈️ Release Pilot — Dry Run\n\n')
  core.summary.addTable([
    [
      { data: 'Item', header: true },
      { data: 'Value', header: true },
    ],
    ['🏷️ Draft Tag', code(tag)],
    ['⏮️ Published Baseline', baselineTag ? code(baselineTag) : 'None'],
    ...(releaseUrl ? [['🔗 Release', link('View Draft', releaseUrl)]] : []),
  ])

  if (changelog) {
    core.summary.addRaw('\n## 📋 Changelog\n\n')
    core.summary.addRaw(changelog)
  }

  await core.summary.write()
}

/**
 * Write a rich summary to the GitHub Actions Job Summary.
 */
export async function writeSummary(options: {
  result: VersionResult
  commits: ConventionalCommit[]
  changelog: string
  releaseUrl: string | null
  releaseFiles: string[]
  dryRun: boolean
}): Promise<void> {
  const { result, commits, changelog, releaseUrl, releaseFiles, dryRun } = options

  const summary = core.summary

  // Header
  if (dryRun) {
    summary.addRaw('# ✈️ Release Pilot — Dry Run\n\n')
  } else if (result.bump === 'none') {
    summary.addRaw('# ✈️ Release Pilot — No Release\n\n')
  } else {
    summary.addRaw('# ✈️ Release Pilot\n\n')
  }

  // Version info table
  const rows: [string, string][] = []

  if (result.version) {
    rows.push(['🏷️ New Tag', code(result.tag)])
    rows.push(['📦 Version', code(result.version)])
  }

  if (result.previousTag) {
    rows.push(['⏮️ Previous Tag', code(result.previousTag)])
  }

  rows.push(['📈 Bump', result.bump === 'none' ? 'No bump' : `<strong>${result.bump}</strong>`])
  rows.push(['📝 Commits Analyzed', `${commits.length}`])

  if (result.isInitial) {
    rows.push(['🆕 Initial Release', 'Yes'])
  }

  if (releaseUrl) {
    rows.push(['🔗 Release', link('View Release', releaseUrl)])
  }

  if (releaseFiles.length > 0) {
    rows.push(['📎 Release Files', releaseFiles.map(code).join(', ')])
  }

  summary.addTable([
    [
      { data: 'Item', header: true },
      { data: 'Value', header: true },
    ],
    ...rows,
  ])

  // Changelog
  if (changelog) {
    summary.addRaw('\n## 📋 Changelog\n\n')
    summary.addRaw(changelog)
  }

  // Commit breakdown
  if (commits.length > 0) {
    const typeCounts = new Map<string, number>()
    for (const c of commits) {
      typeCounts.set(c.type, (typeCounts.get(c.type) || 0) + 1)
    }

    summary.addRaw('\n\n## 📊 Commit Breakdown\n\n')
    const breakdownRows: string[][] = []
    for (const [type, count] of typeCounts) {
      breakdownRows.push([type, String(count)])
    }
    summary.addTable([
      [
        { data: 'Type', header: true },
        { data: 'Count', header: true },
      ],
      ...breakdownRows,
    ])
  }

  await summary.write()
}
