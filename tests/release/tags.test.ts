import type { TagInfo } from '../../src/core/types.js'

import { describe, expect, it } from 'vitest'

import { findLatestStableTag, findLatestTag, findPreviousTag, findTagOnCommit } from '../../src/release/tags.js'

function tag(version: string): TagInfo {
  return { name: `v${version}`, version, sha: `sha-${version}` }
}

// A tag as listed for an empty prefix, where the version is the whole tag name
function bare(name: string, sha = `sha-${name}`): TagInfo {
  return { name, version: name, sha }
}

describe('findLatestTag with an empty prefix', () => {
  it('should ignore v tags when there is an unprefixed version tag', () => {
    expect(findLatestTag([bare('v3.0.0'), bare('1.4.0')])?.name).toBe('1.4.0')
  })

  it('should return the highest v tag when there are only v tags', () => {
    expect(findLatestTag([bare('v2.0.0'), bare('v10.0.0'), bare('v3'), bare('latest')])?.name).toBe('v10.0.0')
  })

  it('should fall back to v tags when the digit tags are not semver', () => {
    expect(findLatestTag([bare('1'), bare('1.4'), bare('v3.0.0')])?.name).toBe('v3.0.0')
  })
})

describe('findLatestStableTag', () => {
  it('skips prereleases', () => {
    expect(findLatestStableTag([bare('1.4.4'), bare('2.1.0-rc.0'), bare('2.0.0-beta.0')])?.name).toBe('1.4.4')
  })

  it('counts v tags with an empty prefix when there are no others', () => {
    expect(findLatestStableTag([bare('v1.4.4'), bare('v2.0.0-beta.0')])?.name).toBe('v1.4.4')
  })

  it('returns null without a stable version', () => {
    expect(findLatestStableTag([bare('1.0.0-beta.0')])).toBeNull()
  })
})

describe('findPreviousTag with an empty prefix', () => {
  it('should prefer an unprefixed tag over a higher v tag below the current one', () => {
    expect(findPreviousTag([bare('v2.0.0'), bare('1.4.0'), bare('2.0.1')], bare('2.0.1'))?.name).toBe('1.4.0')
  })

  it('should fall back to v tags when no unprefixed tag is below the current one', () => {
    expect(findPreviousTag([bare('v1.0.0'), bare('v2.0.0'), bare('2.0.1')], bare('2.0.1'))?.name).toBe('v2.0.0')
  })
})

describe('findTagOnCommit with an empty prefix', () => {
  const head = 'a'.repeat(40)

  it('should ignore a v tag on the commit when the repository has unprefixed tags', () => {
    expect(findTagOnCommit([bare('v3.0.0', head), bare('1.4.0')], head)).toBeNull()
  })

  it('should return the unprefixed tag when the commit also carries a higher v tag', () => {
    expect(findTagOnCommit([bare('v3.0.0', head), bare('1.4.0', head)], head)?.name).toBe('1.4.0')
  })

  it('should return the v tag on the commit when there are only v tags', () => {
    expect(findTagOnCommit([bare('v3.0.0', head), bare('v2.0.0')], head)?.name).toBe('v3.0.0')
  })
})

describe('tag selection with a non-empty prefix', () => {
  // A tag as listed for the prefix `app-`, whose remainder may itself start with `v`
  const app = (version: string): TagInfo => ({ name: `app-${version}`, version, sha: 'head' })
  const tags = [app('v2.0.0'), app('1.0.0')]

  it('should rank a v remainder and a digit remainder by version alone', () => {
    expect(findLatestTag(tags)?.name).toBe('app-v2.0.0')
    expect(findTagOnCommit(tags, 'head')?.name).toBe('app-v2.0.0')
    expect(findPreviousTag(tags, app('3.0.0'))?.name).toBe('app-v2.0.0')
  })
})

describe('findLatestTag', () => {
  it('should return the highest semver tag regardless of input order', () => {
    expect(findLatestTag([tag('1.2.0'), tag('1.10.0'), tag('1.9.3')])?.name).toBe('v1.10.0')
  })

  it('should ignore non-semver tags such as floating major tags', () => {
    expect(findLatestTag([tag('1'), tag('1.0'), tag('1.0.3')])?.name).toBe('v1.0.3')
  })

  it('should rank a release above its prereleases', () => {
    expect(findLatestTag([tag('2.0.0-beta.3'), tag('2.0.0')])?.name).toBe('v2.0.0')
  })

  it('should return null when there are no semver tags', () => {
    expect(findLatestTag([tag('1'), tag('latest')])).toBeNull()
  })
})

describe('findPreviousTag', () => {
  const tags = [tag('1'), tag('1.0.0'), tag('1.1.0-beta.0'), tag('1.1.0'), tag('1.2.0')]

  it('should return the highest tag below the current one', () => {
    expect(findPreviousTag(tags, tag('1.2.0'))?.name).toBe('v1.1.0')
  })

  it('should treat a prerelease of the same version as previous', () => {
    expect(findPreviousTag(tags, tag('1.1.0'))?.name).toBe('v1.1.0-beta.0')
  })

  it('should return null for the first tag', () => {
    expect(findPreviousTag(tags, tag('1.0.0'))).toBeNull()
  })
})

describe('findTagOnCommit', () => {
  const onCommit = (version: string, sha: string): TagInfo => ({ name: `v${version}`, version, sha })
  const head = 'a'.repeat(40)
  const other = 'b'.repeat(40)

  it('should return the semver tag on the commit', () => {
    expect(findTagOnCommit([onCommit('1.1.0', other), onCommit('1.2.0', head)], head)?.name).toBe('v1.2.0')
  })

  it('should return the highest of several semver tags on the commit', () => {
    expect(findTagOnCommit([onCommit('1.2.0-rc.1', head), onCommit('1.2.0', head)], head)?.name).toBe('v1.2.0')
  })

  it('should ignore floating and other non-semver tags on the commit', () => {
    expect(findTagOnCommit([onCommit('1', head), onCommit('1.2', head)], head)).toBeNull()
  })

  it('should return null when no tag points at the commit', () => {
    expect(findTagOnCommit([onCommit('1.2.0', other)], head)).toBeNull()
  })

  it('should compare SHAs case-insensitively', () => {
    expect(findTagOnCommit([onCommit('1.2.0', head)], head.toUpperCase())?.name).toBe('v1.2.0')
  })
})
