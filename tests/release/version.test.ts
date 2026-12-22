import { describe, expect, it } from 'vitest'

import { parseCommits } from '../../src/release/commits.js'
import { DEFAULT_RULES, determineBump } from '../../src/release/rules.js'
import { calculateVersion, isNewMajor, sanitizeIdentifier, stripLeadingV, stripPrefix, versionComponents } from '../../src/release/version.js'

describe('isNewMajor', () => {
  it.each([
    ['1.4.4', '2.0.0', '1.4.4'],
    ['0.3.0', '1.0.0', '0.3.0'],
    ['1.4.4', '2.0.0-beta.0', '1.4.4'],
    ['2.0.0-beta.1', '2.0.0', '1.4.4'],
    ['2.1.0-rc.0', '2.1.0', '1.4.4'],
    ['2.0.1-rc.0', '2.0.1', '1.4.4'],
    ['1.0.0-beta.0', '1.0.0', null],
    ['2.1.0-rc.0', '2.1.0', 'v1.4.4'],
  ])('is true for %s -> %s with highest stable %s', (previous, next, stable) => {
    expect(isNewMajor(previous, next, stable)).toBe(true)
  })

  it.each([
    ['2.0.0-beta.0', '2.0.0-beta.1', '1.4.4'],
    ['2.0.0-beta.0', '2.1.0-rc.0', '1.4.4'],
    ['1.4.4', '1.5.0', '1.4.4'],
    ['0.3.0', '0.4.0', '0.3.0'],
    ['2.0.0', '2.0.1', '2.0.0'],
    ['2.1.0-rc.0', '2.1.0', '2.0.0'],
    ['2.0.1-beta.1', '2.0.1', '2.0.0'],
    ['0.1.0-beta.0', '0.1.0', null],
  ])('is false for %s -> %s with highest stable %s', (previous, next, stable) => {
    expect(isNewMajor(previous, next, stable)).toBe(false)
  })

  it('is false without a previous version', () => {
    expect(isNewMajor('', '1.0.0', null)).toBe(false)
  })
})

describe('calculateVersion', () => {
  it('should handle initial release with no previous tags', () => {
    const result = calculateVersion({
      previousTag: null,
      prefix: 'v',
      bump: 'minor',
      defaultBump: 'patch',
      initialVersion: '0.1.0',
      prerelease: false,
      prereleaseSuffix: '',
    })
    expect(result.version).toBe('0.1.0')
    expect(result.tag).toBe('v0.1.0')
    expect(result.isInitial).toBe(true)
    expect(result.previousTag).toBeNull()
  })

  it('should bump patch version', () => {
    const result = calculateVersion({
      previousTag: 'v1.2.3',
      prefix: 'v',
      bump: 'patch',
      defaultBump: 'patch',
      initialVersion: '0.1.0',
      prerelease: false,
      prereleaseSuffix: '',
    })
    expect(result.version).toBe('1.2.4')
    expect(result.tag).toBe('v1.2.4')
  })

  it('should bump minor version', () => {
    const result = calculateVersion({
      previousTag: 'v1.2.3',
      prefix: 'v',
      bump: 'minor',
      defaultBump: 'patch',
      initialVersion: '0.1.0',
      prerelease: false,
      prereleaseSuffix: '',
    })
    expect(result.version).toBe('1.3.0')
    expect(result.tag).toBe('v1.3.0')
  })

  it('should bump major version', () => {
    const result = calculateVersion({
      previousTag: 'v1.2.3',
      prefix: 'v',
      bump: 'major',
      defaultBump: 'patch',
      initialVersion: '0.1.0',
      prerelease: false,
      prereleaseSuffix: '',
    })
    expect(result.version).toBe('2.0.0')
    expect(result.tag).toBe('v2.0.0')
  })

  it('should use default bump when no bump detected', () => {
    const result = calculateVersion({
      previousTag: 'v1.0.0',
      prefix: 'v',
      bump: 'none',
      defaultBump: 'patch',
      initialVersion: '0.1.0',
      prerelease: false,
      prereleaseSuffix: '',
    })
    expect(result.version).toBe('1.0.1')
    expect(result.bump).toBe('patch')
  })

  it('should skip release when default bump is false and no bump detected', () => {
    const result = calculateVersion({
      previousTag: 'v1.0.0',
      prefix: 'v',
      bump: 'none',
      defaultBump: 'false',
      initialVersion: '0.1.0',
      prerelease: false,
      prereleaseSuffix: '',
    })
    expect(result.version).toBe('')
    expect(result.bump).toBe('none')
  })

  it('should skip release when default bump is none and no bump detected', () => {
    const result = calculateVersion({
      previousTag: 'v1.0.0',
      prefix: 'v',
      bump: 'none',
      defaultBump: 'none',
      initialVersion: '0.1.0',
      prerelease: false,
      prereleaseSuffix: '',
    })
    expect(result.version).toBe('')
    expect(result.bump).toBe('none')
  })

  it('should return previous version info when skipping release', () => {
    const result = calculateVersion({
      previousTag: 'v2.0.0',
      prefix: 'v',
      bump: 'none',
      defaultBump: 'false',
      initialVersion: '0.1.0',
      prerelease: false,
      prereleaseSuffix: '',
    })
    expect(result.previousTag).toBe('v2.0.0')
    expect(result.previousVersion).toBe('2.0.0')
  })

  it('should handle prerelease versions', () => {
    const result = calculateVersion({
      previousTag: 'v1.0.0',
      prefix: 'v',
      bump: 'minor',
      defaultBump: 'patch',
      initialVersion: '0.1.0',
      prerelease: true,
      prereleaseSuffix: 'beta',
    })
    expect(result.version).toBe('1.1.0-beta.0')
    expect(result.tag).toBe('v1.1.0-beta.0')
  })

  it('should create initial prerelease version when no previous tag exists', () => {
    const result = calculateVersion({
      previousTag: null,
      prefix: 'v',
      bump: 'minor',
      defaultBump: 'patch',
      initialVersion: '0.1.0',
      prerelease: true,
      prereleaseSuffix: 'beta',
    })
    expect(result.version).toBe('0.1.0-beta.0')
    expect(result.tag).toBe('v0.1.0-beta.0')
    expect(result.isInitial).toBe(true)
  })

  it('should work with custom prefix', () => {
    const result = calculateVersion({
      previousTag: 'release-1.0.0',
      prefix: 'release-',
      bump: 'patch',
      defaultBump: 'patch',
      initialVersion: '0.1.0',
      prerelease: false,
      prereleaseSuffix: '',
    })
    expect(result.version).toBe('1.0.1')
    expect(result.tag).toBe('release-1.0.1')
  })

  it('should work with no prefix', () => {
    const result = calculateVersion({
      previousTag: '1.0.0',
      prefix: '',
      bump: 'minor',
      defaultBump: 'patch',
      initialVersion: '0.1.0',
      prerelease: false,
      prereleaseSuffix: '',
    })
    expect(result.version).toBe('1.1.0')
    expect(result.tag).toBe('1.1.0')
  })

  it('should throw when previous tag version cannot be parsed', () => {
    expect(() =>
      calculateVersion({
        previousTag: 'v-not-a-version',
        prefix: 'v',
        bump: 'patch',
        defaultBump: 'patch',
        initialVersion: '0.1.0',
        prerelease: false,
        prereleaseSuffix: '',
      })
    ).toThrow('Could not parse previous version')
  })

  it.each([
    ['! marker', 'feat!: remove deprecated API'],
    ['BREAKING CHANGE footer', 'feat: refactor authentication\n\nBREAKING CHANGE: The auth token format has changed.'],
  ])('should release 1.0.0 for a breaking change (%s) during 0.x', (_label, message) => {
    const bump = determineBump(parseCommits([{ message, hash: 'abc' }]), DEFAULT_RULES)
    const result = calculateVersion({
      previousTag: 'v0.3.0',
      prefix: 'v',
      bump,
      defaultBump: 'patch',
      initialVersion: '0.1.0',
      prerelease: false,
      prereleaseSuffix: '',
    })
    expect(result.version).toBe('1.0.0')
    expect(result.tag).toBe('v1.0.0')
  })

  it('should normalize initial version v0.1.0 instead of doubling the prefix', () => {
    const result = calculateVersion({
      previousTag: null,
      prefix: 'v',
      bump: 'minor',
      defaultBump: 'patch',
      initialVersion: 'v0.1.0',
      prerelease: false,
      prereleaseSuffix: '',
    })
    expect(result.version).toBe('0.1.0')
    expect(result.tag).toBe('v0.1.0')
  })

  it('should normalize initial version for a prerelease', () => {
    const result = calculateVersion({
      previousTag: null,
      prefix: 'v',
      bump: 'minor',
      defaultBump: 'patch',
      initialVersion: 'v0.1.0',
      prerelease: true,
      prereleaseSuffix: 'beta',
    })
    expect(result.tag).toBe('v0.1.0-beta.0')
  })

  it('should throw on an invalid initial version', () => {
    expect(() =>
      calculateVersion({
        previousTag: null,
        prefix: 'v',
        bump: 'minor',
        defaultBump: 'patch',
        initialVersion: 'not-a-version',
        prerelease: false,
        prereleaseSuffix: '',
      })
    ).toThrow('Invalid initial version')
  })
})

describe('calculateVersion — bump-minor-pre-major', () => {
  const base = {
    prefix: 'v',
    defaultBump: 'patch' as const,
    initialVersion: '0.1.0',
    prerelease: false,
    prereleaseSuffix: '',
    bumpMinorPreMajor: true,
  }

  it('should turn a breaking change below 1.0.0 into a minor bump', () => {
    const bump = determineBump(parseCommits([{ message: 'feat!: drop legacy API', hash: 'abc' }]), DEFAULT_RULES)
    const result = calculateVersion({ ...base, previousTag: 'v0.3.0', bump })
    expect(result.version).toBe('0.4.0')
    expect(result.bump).toBe('minor')
  })

  it('should leave major bumps alone at or above 1.0.0', () => {
    expect(calculateVersion({ ...base, previousTag: 'v1.4.2', bump: 'major' }).version).toBe('2.0.0')
  })

  it('should leave minor and patch bumps below 1.0.0 unchanged', () => {
    expect(calculateVersion({ ...base, previousTag: 'v0.3.1', bump: 'minor' }).version).toBe('0.4.0')
    expect(calculateVersion({ ...base, previousTag: 'v0.3.1', bump: 'patch' }).version).toBe('0.3.2')
  })

  it('should apply to prereleases below 1.0.0', () => {
    const result = calculateVersion({ ...base, previousTag: 'v0.3.0', bump: 'major', prerelease: true, prereleaseSuffix: 'beta' })
    expect(result.version).toBe('0.4.0-beta.0')
  })

  it('should release 1.0.0 for a breaking change below 1.0.0 when disabled', () => {
    expect(calculateVersion({ ...base, bumpMinorPreMajor: false, previousTag: 'v0.3.0', bump: 'major' }).version).toBe('1.0.0')
  })
})

describe('versionComponents', () => {
  it('should split a stable version', () => {
    expect(versionComponents('1.2.3')).toEqual({ major: '1', minor: '2', patch: '3', prerelease: '' })
  })

  it('should join prerelease identifiers', () => {
    expect(versionComponents('2.0.0-feature-my-api.4')).toEqual({ major: '2', minor: '0', patch: '0', prerelease: 'feature-my-api.4' })
  })

  it('should throw on an invalid version', () => {
    expect(() => versionComponents('not-a-version')).toThrow('Could not parse version')
  })
})

describe('calculateVersion — prerelease increments', () => {
  it('should increment prerelease number when already on same-identifier prerelease', () => {
    const result = calculateVersion({
      previousTag: 'v1.1.0-beta.0',
      prefix: 'v',
      bump: 'minor',
      defaultBump: 'patch',
      initialVersion: '0.1.0',
      prerelease: true,
      prereleaseSuffix: 'beta',
    })
    expect(result.version).toBe('1.1.0-beta.1')
    expect(result.tag).toBe('v1.1.0-beta.1')
  })

  it('should not escalate prerelease on patch bump when already on minor prerelease', () => {
    const result = calculateVersion({
      previousTag: 'v1.1.0-beta.0',
      prefix: 'v',
      bump: 'patch',
      defaultBump: 'patch',
      initialVersion: '0.1.0',
      prerelease: true,
      prereleaseSuffix: 'beta',
    })
    expect(result.version).toBe('1.1.0-beta.1')
    expect(result.tag).toBe('v1.1.0-beta.1')
  })

  it('should escalate prerelease to major when major bump exceeds current minor prerelease', () => {
    const result = calculateVersion({
      previousTag: 'v1.1.0-beta.0',
      prefix: 'v',
      bump: 'major',
      defaultBump: 'patch',
      initialVersion: '0.1.0',
      prerelease: true,
      prereleaseSuffix: 'beta',
    })
    expect(result.version).toBe('2.0.0-beta.0')
    expect(result.tag).toBe('v2.0.0-beta.0')
  })

  it.each(['patch', 'minor', 'major'] as const)('should only increment the counter on a %s bump when already on a major prerelease', bump => {
    const result = calculateVersion({
      previousTag: 'v2.0.0-beta.0',
      prefix: 'v',
      bump,
      defaultBump: 'patch',
      initialVersion: '0.1.0',
      prerelease: true,
      prereleaseSuffix: 'beta',
    })
    expect(result.version).toBe('2.0.0-beta.1')
    expect(result.tag).toBe('v2.0.0-beta.1')
  })

  it('should use pre-bump when switching to a different prerelease identifier', () => {
    const result = calculateVersion({
      previousTag: 'v1.1.0-beta.0',
      prefix: 'v',
      bump: 'minor',
      defaultBump: 'patch',
      initialVersion: '0.1.0',
      prerelease: true,
      prereleaseSuffix: 'rc',
    })
    expect(result.version).toBe('1.2.0-rc.0')
    expect(result.tag).toBe('v1.2.0-rc.0')
  })
})

describe('stripPrefix', () => {
  it('should strip v prefix', () => {
    expect(stripPrefix('v1.2.3', 'v')).toBe('1.2.3')
  })

  it('should handle no prefix', () => {
    expect(stripPrefix('1.2.3', '')).toBe('1.2.3')
  })

  it('should handle custom prefix', () => {
    expect(stripPrefix('release-1.0.0', 'release-')).toBe('1.0.0')
  })

  it('should return original if prefix not found', () => {
    expect(stripPrefix('1.0.0', 'v')).toBe('1.0.0')
  })
})

describe('stripLeadingV', () => {
  it.each([
    ['v2.0.0', '2.0.0'],
    ['2.0.0', '2.0.0'],
    ['v2.0.0-rc.1', '2.0.0-rc.1'],
    ['v2.0.0+build.5', '2.0.0+build.5'],
  ])('should turn %s into %s', (input, expected) => {
    expect(stripLeadingV(input)).toBe(expected)
  })
})

describe('calculateVersion — empty prefix with a v-prefixed previous tag', () => {
  const base = {
    prefix: '',
    initialVersion: '0.1.0',
    prerelease: false,
    prereleaseSuffix: '',
  }

  it('should report the previous version without v and keep the real tag name', () => {
    const result = calculateVersion({ ...base, previousTag: 'v2.0.0', bump: 'patch', defaultBump: 'patch' })
    expect(result).toMatchObject({ previousVersion: '2.0.0', previousTag: 'v2.0.0', version: '2.0.1', tag: '2.0.1' })
  })

  it('should report the previous version without v when no bump is needed', () => {
    const result = calculateVersion({ ...base, previousTag: 'v2.0.0', bump: 'none', defaultBump: 'false' })
    expect(result).toMatchObject({ previousVersion: '2.0.0', previousTag: 'v2.0.0' })
  })

  it.each([
    ['v2.0.0-rc.1', '2.0.0-rc.1'],
    ['v2.0.0+build.5', '2.0.0+build.5'],
  ])('should keep everything after the v of %s', (previousTag, previousVersion) => {
    expect(calculateVersion({ ...base, previousTag, bump: 'patch', defaultBump: 'patch' }).previousVersion).toBe(previousVersion)
    expect(calculateVersion({ ...base, previousTag, bump: 'none', defaultBump: 'false' }).previousVersion).toBe(previousVersion)
  })
})

describe('sanitizeIdentifier', () => {
  it('should replace special characters', () => {
    expect(sanitizeIdentifier('feature/my-branch')).toBe('feature-my-branch')
  })

  it('should collapse multiple hyphens', () => {
    expect(sanitizeIdentifier('a//b--c')).toBe('a-b-c')
  })

  it('should keep alphanumeric and hyphens', () => {
    expect(sanitizeIdentifier('beta-1')).toBe('beta-1')
  })

  it('should strip leading hyphens', () => {
    expect(sanitizeIdentifier('/feature')).toBe('feature')
  })

  it('should strip trailing hyphens', () => {
    expect(sanitizeIdentifier('feature/')).toBe('feature')
  })

  it('should fall back to release for all-special-char input', () => {
    expect(sanitizeIdentifier('///')).toBe('release')
    expect(sanitizeIdentifier('---')).toBe('release')
  })
})
