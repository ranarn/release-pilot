import { describe, expect, it } from 'vitest'

import { generateChangelog } from '../../src/release/changelog.js'
import { listNonConventionalCommits, parseCommits } from '../../src/release/commits.js'
import { groupDependencyUpdates } from '../../src/release/dependencies.js'
import { DEFAULT_RULES } from '../../src/release/rules.js'
import history from './dependabot-commits.json' with { type: 'json' }

type Pr = keyof typeof history

// Newest first, as getCommitsBetween returns them
function fromHistory(...numbers: Pr[]) {
  return numbers.map(number => history[number])
}

function commit(message: string, hash = 'abc1234') {
  return { message, hash }
}

function changelogOf(commits: Array<{ message: string; hash: string }>, otherSectionTitle = '') {
  return generateChangelog(parseCommits(commits), DEFAULT_RULES, {
    otherSectionTitle,
    nonConventionalCommits: listNonConventionalCommits(commits),
    dependencyCommits: commits,
  })
}

describe('groupDependencyUpdates', () => {
  it('should collapse five bumps of a package into the first old and last new version', () => {
    const { updates, remaining } = groupDependencyUpdates(fromHistory('#121', '#119', '#115', '#110', '#95'))

    expect(updates).toContainEqual({ name: '@biomejs/biome', from: '2.6.2', to: '2.6.11', count: 5 })
    expect(remaining).toEqual([])
  })

  it('should read every package of a group commit from its body', () => {
    const { updates } = groupDependencyUpdates(fromHistory('#76'))

    expect(updates).toEqual([
      { name: '@vitest/coverage-v8', from: '5.0.0', to: '5.0.3', count: 1 },
      { name: 'vitest', from: '5.0.0', to: '5.0.3', count: 1 },
    ])
  })

  it.each([
    ['#119', '@biomejs/biome', '2.6.9', '2.6.10'],
    ['#73', '@types/node', '26.5.0', '26.5.1'],
    ['#67', '@types/node', '26.2.0', '26.5.0'],
    ['#122', 'vite', '8.3.5', '8.4.4'],
  ] as const)('should group %s', (number, name, from, to) => {
    expect(groupDependencyUpdates(fromHistory(number)).updates).toEqual([{ name, from, to, count: 1 }])
  })

  it('should leave hand-written multi-package subjects alone', () => {
    const commits = fromHistory('#117', '#116')

    expect(groupDependencyUpdates(commits)).toEqual({ updates: [], grouped: [], remaining: commits })
  })

  it('should read backticked versions in a subject without the backticks', () => {
    const { updates } = groupDependencyUpdates([commit('Bump submodules/dpp from `e3a5c4d` to `e6383e3`')])

    expect(updates).toEqual([{ name: 'submodules/dpp', from: 'e3a5c4d', to: 'e6383e3', count: 1 }])
  })

  it('should read backticked versions in Updates lines, next to plain ones', () => {
    const alone = 'build(deps): bump the submodules group with 1 update\n\nUpdates `a` from `e3a5c4d` to `e6383e3`'
    const mixed = `${alone}\nUpdates \`b\` from 1 to 2`

    expect(groupDependencyUpdates([commit(alone)]).updates).toEqual([{ name: 'a', from: 'e3a5c4d', to: 'e6383e3', count: 1 }])
    expect(groupDependencyUpdates([commit(mixed)]).updates).toEqual([
      { name: 'a', from: 'e3a5c4d', to: 'e6383e3', count: 1 },
      { name: 'b', from: '1', to: '2', count: 1 },
    ])
  })

  it.each(['`1', '1`', '``1``', '`1``', '1`2', '`1`2', '1`2`', '``'])('should not read %s as a version', version => {
    const commits = [
      commit(`bump a from ${version} to 2`),
      commit(`bump a from 1 to ${version}`),
      commit(`build(deps): bump the npm group with 1 update\n\nUpdates \`a\` from ${version} to 2`),
      commit(`build(deps): bump the npm group with 1 update\n\nUpdates \`a\` from 1 to ${version}`),
    ]

    expect(groupDependencyUpdates(commits)).toEqual({ updates: [], grouped: [], remaining: commits })
  })

  it('should count identical Updates lines within one commit once', () => {
    const squashed = `${history['#73'].message}\n\n${history['#73'].message}`

    expect(groupDependencyUpdates([commit(squashed)]).updates).toEqual([{ name: '@types/node', from: '26.5.0', to: '26.5.1', count: 1 }])
  })

  it.each(['Updates `b` from 1 to >=2', 'Updates `b` from 1 to 2 || 3', 'Updates `b` from 1 to 2 (security)', 'Updates `b` requirement from 1 to 2'])(
    'should leave a group commit ungrouped when a line reads "%s"',
    line => {
      const commits = [commit(`build(deps): bump the npm group with 2 updates\n\nUpdates \`a\` from 1 to 2\n${line}`)]

      expect(groupDependencyUpdates(commits)).toEqual({ updates: [], grouped: [], remaining: commits })
    }
  )

  it.each([
    'bump a from 1 to 2',
    'Bump a from 1 to 2 (#12)',
    'chore: bump a from 1 to 2 in /web',
    'deps: Bump a from 1 to 2 in the / directory',
    'fix(deps): bump a from 1 to 2',
    'ci(deps-dev): bump a from 1 to 2 (#12)',
  ])('should group "%s"', message => {
    expect(groupDependencyUpdates([commit(message)]).updates).toEqual([{ name: 'a', from: '1', to: '2', count: 1 }])
  })

  it.each([
    'fix: bump timeout from 5 to 10',
    'Revert "bump a from 1 to 2"',
    'build(deps)!: bump a from 1 to 2',
    'build(deps): bump a from 1 to 2\n\nBREAKING CHANGE: drops Node 22',
    'bump a from 1 to 2\n\nBREAKING CHANGE: drops Node 22',
    'build: bumped a from 1 to 2',
    'build(deps): bump the npm group with 2 updates',
    'build(deps): bump a from <img> to 2',
  ])('should not group "%s"', message => {
    expect(groupDependencyUpdates([commit(message)]).updates).toEqual([])
  })
})

describe('generateChangelog with dependency grouping', () => {
  it('should render one collapsed section, sorted by package, with totals of package updates', () => {
    const changelog = changelogOf(fromHistory('#122', '#121', '#119', '#115', '#110', '#95'))

    expect(changelog).toBe(
      [
        '### 📦 Dependencies',
        '',
        '<details>',
        '<summary>7 updates across 3 packages</summary>',
        '',
        '- @biomejs/biome 2.6.2 → 2.6.11 (5 updates)',
        '- @types/node 24.19.4 → 24.19.5',
        '- vite 8.3.5 → 8.4.4',
        '',
        '</details>',
      ].join('\n')
    )
  })

  it('should word a single update in the singular', () => {
    expect(changelogOf(fromHistory('#122'))).toContain('<summary>1 update across 1 package</summary>')
  })

  it('should place the section between the rule sections and the other section, listing grouped commits nowhere else', () => {
    const commits = [
      commit('Update readme', 'a1'),
      commit('Bump left-pad from 1.0.0 to 1.1.0', 'b2'),
      history['#122'],
      commit('build: speed up bundling', 'c3'),
      commit('build(deps): bump the lot', 'd4'),
    ]

    const changelog = changelogOf(commits, 'Other Changes')

    expect(changelog.match(/^### .+$/gm)).toEqual(['### 📦 Build', '### 📦 Dependencies', '### Other Changes'])
    expect(changelog).toContain('- speed up bundling')
    expect(changelog).toContain('- **deps:** bump the lot')
    expect(changelog).toContain('- left-pad 1.0.0 → 1.1.0')
    expect(changelog).not.toContain('bump vite')
    expect(changelog).not.toContain('Bump left-pad')
  })

  it('should keep a breaking dependency update under Breaking Changes', () => {
    const changelog = changelogOf([commit('build(deps)!: bump a from 1 to 2')])

    expect(changelog).toContain('💥 Breaking Changes')
    expect(changelog).not.toContain('📦 Dependencies')
  })
})
