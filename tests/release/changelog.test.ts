import type { ConventionalCommit } from '../../src/core/types.js'

import { describe, expect, it } from 'vitest'

import { generateChangelog } from '../../src/release/changelog.js'
import { DEFAULT_RULES } from '../../src/release/rules.js'

function makeCommit(overrides: Partial<ConventionalCommit> = {}): ConventionalCommit {
  return {
    raw: '',
    type: 'feat',
    scope: null,
    breaking: false,
    description: 'test commit',
    body: null,
    footers: [],
    hash: 'abc1234567890',
    ...overrides,
  }
}

describe('generateChangelog', () => {
  it('should generate changelog with features and fixes', () => {
    const commits = [makeCommit({ type: 'feat', description: 'add login', hash: 'aaa1111' }), makeCommit({ type: 'fix', description: 'fix crash', hash: 'bbb2222' })]
    const changelog = generateChangelog(commits, DEFAULT_RULES)
    expect(changelog).toContain('🚀 Features')
    expect(changelog).toContain('add login')
    expect(changelog).toContain('🐛 Bug Fixes')
    expect(changelog).toContain('fix crash')
  })

  it('should include breaking changes section', () => {
    const commits = [
      makeCommit({
        type: 'feat',
        description: 'remove old API',
        breaking: true,
        footers: [{ key: 'BREAKING CHANGE', value: 'The old API is gone.' }],
      }),
    ]
    const changelog = generateChangelog(commits, DEFAULT_RULES)
    expect(changelog).toContain('💥 Breaking Changes')
    expect(changelog).toContain('remove old API')
    expect(changelog).toContain('The old API is gone.')
  })

  it('should include breaking change footer using BREAKING-CHANGE (hyphen variant)', () => {
    const commits = [
      makeCommit({
        type: 'feat',
        description: 'drop legacy format',
        breaking: true,
        footers: [{ key: 'BREAKING-CHANGE', value: 'Legacy format removed.' }],
      }),
    ]
    const changelog = generateChangelog(commits, DEFAULT_RULES)
    expect(changelog).toContain('Legacy format removed.')
  })

  it('should not duplicate breaking commits in their own type section', () => {
    const commits = [
      makeCommit({
        type: 'feat',
        description: 'new API',
        breaking: true,
      }),
    ]
    const changelog = generateChangelog(commits, DEFAULT_RULES)
    // Should appear once in Breaking Changes, not again under Features
    const featSectionIdx = changelog.indexOf('🚀 Features')
    expect(featSectionIdx).toBe(-1)
  })

  it('should include scope in commit line', () => {
    const commits = [makeCommit({ type: 'feat', scope: 'auth', description: 'add OAuth' })]
    const changelog = generateChangelog(commits, DEFAULT_RULES)
    expect(changelog).toContain('**auth:**')
  })

  it('should include commit hash links when repository URL is provided', () => {
    const commits = [makeCommit({ hash: 'abc1234567890' })]
    const changelog = generateChangelog(commits, DEFAULT_RULES, {
      repositoryUrl: 'https://github.com/owner/repo',
    })
    expect(changelog).toContain('[abc1234](https://github.com/owner/repo/commit/abc1234567890)')
  })

  it('should include plain short hash when no repository URL', () => {
    const commits = [makeCommit({ hash: 'abc1234567890' })]
    const changelog = generateChangelog(commits, DEFAULT_RULES)
    expect(changelog).toContain('(abc1234)')
    expect(changelog).not.toContain('](')
  })

  it('should omit hash when commit has no hash', () => {
    const commits = [makeCommit({ hash: '' })]
    const changelog = generateChangelog(commits, DEFAULT_RULES)
    expect(changelog).not.toContain('(')
  })

  it('should return empty string for no commits', () => {
    expect(generateChangelog([], DEFAULT_RULES)).toBe('')
  })

  it('should skip types without a section', () => {
    const commits = [makeCommit({ type: 'unknown', description: 'some unknown type' })]
    const changelog = generateChangelog(commits, DEFAULT_RULES)
    expect(changelog).toBe('')
  })

  it('should include body when enabled', () => {
    const commits = [makeCommit({ type: 'feat', description: 'add feature', body: 'This is a detailed explanation.' })]
    const changelog = generateChangelog(commits, DEFAULT_RULES, { includeBody: true })
    expect(changelog).toContain('detailed explanation')
  })

  it('should not include body when disabled', () => {
    const commits = [makeCommit({ type: 'feat', description: 'add feature', body: 'Detailed body text.' })]
    const changelog = generateChangelog(commits, DEFAULT_RULES, { includeBody: false })
    expect(changelog).not.toContain('Detailed body text.')
  })

  it('should include body for breaking changes when enabled, between the entry and the footer quote', () => {
    const commits = [
      makeCommit({
        type: 'feat',
        breaking: true,
        description: 'new auth flow',
        hash: 'aaa1111',
        body: 'Tokens are now issued per session.',
        footers: [{ key: 'BREAKING CHANGE', value: 'Old tokens are rejected.' }],
      }),
    ]
    const changelog = generateChangelog(commits, DEFAULT_RULES, { includeBody: true })
    expect(changelog).toBe('### 💥 Breaking Changes\n\n- new auth flow (aaa1111)\n  Tokens are now issued per session.\n\n  > Old tokens are rejected.')
  })

  it('should not include body for breaking changes when disabled', () => {
    const commits = [makeCommit({ type: 'feat', breaking: true, description: 'new auth flow', body: 'Tokens are now issued per session.' })]
    const changelog = generateChangelog(commits, DEFAULT_RULES, { includeBody: false })
    expect(changelog).not.toContain('Tokens are now issued per session.')
  })

  it('should end with a Full Changelog link when a compare URL is given', () => {
    const commits = [makeCommit({ type: 'fix', description: 'fix crash', hash: 'bbb2222' })]
    const changelog = generateChangelog(commits, DEFAULT_RULES, { compareUrl: 'https://github.com/o/r/compare/v1.0.0...v1.0.1' })
    expect(changelog).toBe('### 🐛 Bug Fixes\n\n- fix crash (bbb2222)\n\n**Full Changelog**: https://github.com/o/r/compare/v1.0.0...v1.0.1')
  })

  it('should return only the Full Changelog link when there are no conventional commits', () => {
    const changelog = generateChangelog([], DEFAULT_RULES, { compareUrl: 'https://github.com/o/r/compare/v1.0.0...v1.0.1' })
    expect(changelog).toBe('**Full Changelog**: https://github.com/o/r/compare/v1.0.0...v1.0.1')
  })

  it('should omit the Full Changelog link without a compare URL', () => {
    const changelog = generateChangelog([makeCommit({ type: 'fix' })], DEFAULT_RULES)
    expect(changelog).not.toContain('Full Changelog')
  })

  it('should list unmapped types and non-conventional commits after the rule sections and before the compare link', () => {
    const commits = [makeCommit({ type: 'wip', scope: 'ui', description: 'half a page', hash: 'ccc3333' }), makeCommit({ type: 'fix', description: 'fix crash', hash: 'bbb2222' })]
    const changelog = generateChangelog(commits, DEFAULT_RULES, {
      otherSectionTitle: 'Other',
      nonConventionalCommits: [{ subject: 'Update readme', hash: 'ddd4444555' }],
      repositoryUrl: 'https://github.com/o/r',
      compareUrl: 'https://github.com/o/r/compare/v1.0.0...v1.0.1',
    })
    expect(changelog).toBe(
      [
        '### 🐛 Bug Fixes\n',
        '- fix crash ([bbb2222](https://github.com/o/r/commit/bbb2222))\n',
        '### Other\n',
        '- **ui:** half a page ([ccc3333](https://github.com/o/r/commit/ccc3333))',
        '- Update readme ([ddd4444](https://github.com/o/r/commit/ddd4444555))\n',
        '**Full Changelog**: https://github.com/o/r/compare/v1.0.0...v1.0.1',
      ].join('\n')
    )
  })

  it('should list only non-conventional commits when there is nothing else', () => {
    const changelog = generateChangelog([], DEFAULT_RULES, { otherSectionTitle: 'Other', nonConventionalCommits: [{ subject: 'Update readme', hash: 'ddd4444' }] })
    expect(changelog).toBe('### Other\n\n- Update readme (ddd4444)')
  })

  it('should list a breaking commit with an unmapped type only under Breaking Changes', () => {
    const commits = [makeCommit({ type: 'wip', breaking: true, description: 'drop v1', hash: 'eee5555' })]
    const changelog = generateChangelog(commits, DEFAULT_RULES, { otherSectionTitle: 'Other' })
    expect(changelog).toBe('### 💥 Breaking Changes\n\n- drop v1 (eee5555)')
  })

  it('should ignore non-conventional commits when the section title is empty', () => {
    const nonConventionalCommits = [{ subject: 'Update readme', hash: 'ddd4444' }]
    expect(generateChangelog([makeCommit({ type: 'wip' })], DEFAULT_RULES, { otherSectionTitle: '', nonConventionalCommits })).toBe('')
    expect(generateChangelog([], DEFAULT_RULES, { nonConventionalCommits })).toBe('')
  })

  it('should order sections by rule definition order', () => {
    const commits = [makeCommit({ type: 'fix', description: 'fix bug' }), makeCommit({ type: 'feat', description: 'new feature' })]
    const changelog = generateChangelog(commits, DEFAULT_RULES)
    const featIdx = changelog.indexOf('🚀 Features')
    const fixIdx = changelog.indexOf('🐛 Bug Fixes')
    // feat comes before fix in DEFAULT_RULES, so Features section should appear first
    expect(featIdx).toBeLessThan(fixIdx)
  })
})
