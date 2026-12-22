import type { ReleaseSummary, TagInfo } from '../../src/core/types.js'

import { describe, expect, it } from 'vitest'

import { buildDraftBody, findBaselineTag, findRollingDrafts, findStableTag, MAX_RELEASE_BODY_LENGTH, ROLLING_DRAFT_MARKER } from '../../src/release/draft.js'
import { DEFAULT_RULES } from '../../src/release/rules.js'

function tag(version: string): TagInfo {
  return { name: `v${version}`, version, sha: `sha-${version}` }
}

function release(tagName: string, options: Partial<ReleaseSummary> = {}): ReleaseSummary {
  return { id: 1, tag: tagName, draft: false, prerelease: false, body: '', ...options }
}

describe('findStableTag', () => {
  it('should return the highest stable tag, ignoring prereleases and floating tags', () => {
    expect(findStableTag([tag('1'), tag('1.2.0'), tag('1.10.0'), tag('2.0.0-beta.0')])?.name).toBe('v1.10.0')
  })

  it('should return null when no tag is stable', () => {
    expect(findStableTag([tag('1'), tag('1.0.0-rc.0')])).toBeNull()
  })
})

describe('findBaselineTag', () => {
  const tags = [tag('1.0.0'), tag('1.1.0'), tag('1.2.0')]

  it('should return the highest tag with a published release', () => {
    expect(findBaselineTag(tags, [release('v1.0.0'), release('v1.1.0'), release('v1.2.0', { draft: true })])?.name).toBe('v1.1.0')
  })

  it('should ignore releases marked as prerelease', () => {
    expect(findBaselineTag(tags, [release('v1.0.0'), release('v1.1.0', { prerelease: true })])?.name).toBe('v1.0.0')
  })

  it('should ignore published releases whose tag does not exist locally', () => {
    expect(findBaselineTag(tags, [release('v9.0.0')])).toBeNull()
  })

  it('should ignore prerelease tags with a release not marked as prerelease', () => {
    expect(findBaselineTag([...tags, tag('2.0.0-beta.0')], [release('v2.0.0-beta.0')])).toBeNull()
  })
})

describe('findRollingDrafts', () => {
  const draft = (tagName: string, id: number): ReleaseSummary => release(tagName, { id, draft: true, body: `Notes\n\n${ROLLING_DRAFT_MARKER}` })

  it('should return the marked drafts of the prefix, newest first', () => {
    expect(findRollingDrafts([draft('v1.1.0', 5), draft('v1.2.0', 9)], 'v').map(r => r.id)).toEqual([9, 5])
  })

  it('should leave out drafts without the marker and published releases', () => {
    const releases = [release('v1.1.0', { draft: true, body: 'Hand written' }), release('v1.0.0', { body: ROLLING_DRAFT_MARKER })]

    expect(findRollingDrafts(releases, 'v')).toEqual([])
  })

  it('should leave out a draft that only mentions the marker within a line', () => {
    const quoted = release('v1.1.0', { draft: true, body: `- fix: keep \`${ROLLING_DRAFT_MARKER}\` in drafts` })

    expect(findRollingDrafts([quoted], 'v')).toEqual([])
  })

  it('should find the marker line with CRLF endings and text added after it', () => {
    const edited = release('v1.1.0', { draft: true, body: `Notes\r\n\r\n${ROLLING_DRAFT_MARKER}  \r\n\r\nAdded by hand` })

    expect(findRollingDrafts([edited], 'v')).toHaveLength(1)
  })

  it('should leave out drafts of another tag prefix', () => {
    expect(findRollingDrafts([draft('api-v1.0.0', 1), draft('v2', 2), draft('untagged', 3)], 'v')).toEqual([])
    expect(findRollingDrafts([draft('v1.0.0', 1)], '')).toEqual([])
    expect(findRollingDrafts([draft('1.0.0', 1)], '')).toHaveLength(1)
  })
})

describe('buildDraftBody', () => {
  const compareUrl = 'https://github.com/o/r/compare/v1.0.0...v1.4.0'
  const options = { otherSectionTitle: 'Other', groupDependencies: true, compareUrl }
  const commit = (message: string, id: number) => ({ message, hash: `${id}`.padStart(40, '0') })
  // Newest first, as git log lists them
  const commits = [
    commit('feat: newest feature', 5),
    commit('build(deps): bump vite from 1.0.0 to 1.1.0', 4),
    commit('Tweak the docs', 3),
    commit('build(deps): bump semver from 7.0.0 to 7.1.0', 2),
    commit('fix: oldest fix', 1),
  ]
  const build = (maxLength?: number) => buildDraftBody(commits, DEFAULT_RULES, { ...options, maxLength })

  it('should end a body within the limit with the compare link and the marker', () => {
    const { changelog, body } = build()

    expect(changelog.endsWith(`**Full Changelog**: ${compareUrl}`)).toBe(true)
    expect(body).toBe(`${changelog}\n\n${ROLLING_DRAFT_MARKER}`)
    expect(changelog).not.toContain('left out')
  })

  it('should be the marker alone when there is nothing to list', () => {
    expect(buildDraftBody([], DEFAULT_RULES, { otherSectionTitle: 'Other', groupDependencies: true })).toEqual({ changelog: '', body: ROLLING_DRAFT_MARKER })
  })

  it('should remove dependency lines before any entry', () => {
    const packages = Array.from({ length: 10 }, (_, i) => commit(`build(deps): bump package-${i} from 1.0.0 to 2.0.0`, 10 + i))
    const all = [...packages, commit('fix: oldest fix', 1)]
    const maxLength = buildDraftBody(all, DEFAULT_RULES, options).body.length - 1
    const { body } = buildDraftBody(all, DEFAULT_RULES, { ...options, maxLength })

    expect(body.length).toBeLessThanOrEqual(maxLength)
    expect(body).toContain('oldest fix')
    expect(body).toContain('- package-0 ')
    expect(body).not.toContain('- package-9 ')
    expect(body).toContain('<summary>10 updates across 10 packages</summary>')
    expect(body).toContain('</details>')
    expect(body).toContain('left out to fit the release size limit')
  })

  it('should then remove the oldest entries and count everything left out', () => {
    const { body } = build(220)

    expect(body.length).toBeLessThanOrEqual(220)
    expect(body).toContain('newest feature')
    expect(body).not.toContain('oldest fix')
    expect(body).not.toContain('Tweak the docs')
    expect(body).not.toContain('<details>')
    expect(body).toContain('_4 entries left out')
    expect(body.endsWith(`**Full Changelog**: ${compareUrl}\n\n${ROLLING_DRAFT_MARKER}`)).toBe(true)
  })

  it('should keep the compare link and the marker when every entry is removed', () => {
    const { body } = build(0)

    expect(body).toContain('_5 entries left out')
    expect(body).toContain(compareUrl)
    expect(body).toContain(ROLLING_DRAFT_MARKER)
    expect(body).not.toContain('###')
  })

  it('should say how many entries were left out without a compare link', () => {
    const { body } = buildDraftBody(commits, DEFAULT_RULES, { otherSectionTitle: 'Other', groupDependencies: false, maxLength: 0 })

    expect(body).toBe(`_5 entries left out to fit the release size limit._\n\n${ROLLING_DRAFT_MARKER}`)
  })

  it('should fit a long history within the release body limit', () => {
    const history = Array.from({ length: 3000 }, (_, i) => commit(`feat: change number ${i} ${'x'.repeat(40)}`, 3000 - i))
    const { body } = buildDraftBody(history, DEFAULT_RULES, options)
    const listed = body.split('\n').filter(line => line.startsWith('- ')).length

    expect(body.length).toBeLessThanOrEqual(MAX_RELEASE_BODY_LENGTH)
    expect(body.length).toBeGreaterThan(MAX_RELEASE_BODY_LENGTH - 200)
    expect(body).toContain(`_${3000 - listed} entries left out`)
    expect(body).toContain('change number 0 ')
  })
})
