import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import * as os from 'node:os'
import * as path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { parseReleaseFiles, resolveReleaseFiles, selectReleaseFiles } from '../../src/release/files.js'

describe('parseReleaseFiles', () => {
  it('should return no patterns for empty input', () => {
    expect(parseReleaseFiles('')).toEqual({ include: [], exclude: [] })
  })

  it('should split lines and trim whitespace', () => {
    expect(parseReleaseFiles('  dist/*.zip \n\n build/app.exe\r\n')).toEqual({ include: ['dist/*.zip', 'build/app.exe'], exclude: [] })
  })

  it('should separate ! patterns into exclude', () => {
    expect(parseReleaseFiles('dist/*\n!dist/*.map')).toEqual({ include: ['dist/*'], exclude: ['!dist/*.map'] })
  })

  it('should ignore # comments', () => {
    expect(parseReleaseFiles('# installers\ndist/*.exe')).toEqual({ include: ['dist/*.exe'], exclude: [] })
  })
})

describe('selectReleaseFiles', () => {
  it('should flatten the matched files', () => {
    const matches = [
      { pattern: 'dist/*.zip', files: ['/w/dist/a.zip', '/w/dist/b.zip'] },
      { pattern: 'app.exe', files: ['/w/app.exe'] },
    ]
    expect(selectReleaseFiles(matches)).toEqual(['/w/dist/a.zip', '/w/dist/b.zip', '/w/app.exe'])
  })

  it('should list a file matched by two patterns once', () => {
    const matches = [
      { pattern: 'dist/*', files: ['/w/dist/a.zip'] },
      { pattern: 'dist/*.zip', files: ['/w/dist/a.zip'] },
    ]
    expect(selectReleaseFiles(matches)).toEqual(['/w/dist/a.zip'])
  })

  it('should throw when a pattern matched nothing', () => {
    expect(() => selectReleaseFiles([{ pattern: 'dist/*.exe', files: [] }])).toThrow('release-files pattern "dist/*.exe" matched no files.')
  })

  it('should throw when two different files share a basename', () => {
    const matches = [{ pattern: '**/app.zip', files: ['/w/a/app.zip', '/w/b/app.zip'] }]
    expect(() => selectReleaseFiles(matches)).toThrow('two files named "app.zip"')
  })

  it('should return nothing for no patterns', () => {
    expect(selectReleaseFiles([])).toEqual([])
  })
})

describe('resolveReleaseFiles', () => {
  let root: string

  const inRoot = (...names: string[]) => names.map(name => path.join(root, name))

  async function resolve(...lines: string[]): Promise<string[]> {
    // Absolute patterns, so nothing depends on the working directory
    const input = lines.map(line => (line.startsWith('!') ? `!${path.join(root, line.slice(1))}` : path.join(root, line)))
    return (await resolveReleaseFiles(parseReleaseFiles(input.join('\n')))).sort()
  }

  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'release-files-'))
    await mkdir(path.join(root, 'sub', 'deep'), { recursive: true })
    for (const file of inRoot('app.zip', 'app.zip.map', 'file1.txt', 'file2.txt', 'file10.txt', 'a.bin', 'b.bin', 'c.bin', 'sub/nested.zip', 'sub/deep/deeper.zip')) {
      await writeFile(file, 'x')
    }
  })

  afterAll(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('should return the file named by a literal path', async () => {
    expect(await resolve('app.zip')).toEqual(inRoot('app.zip'))
  })

  it('should match * within one path segment', async () => {
    expect(await resolve('*.zip')).toEqual(inRoot('app.zip'))
  })

  it('should match ** across directories', async () => {
    expect(await resolve('**/*.zip')).toEqual(inRoot('app.zip', 'sub/deep/deeper.zip', 'sub/nested.zip'))
  })

  it('should return only files when ** also matches directories', async () => {
    expect(await resolve('sub/**')).toEqual(inRoot('sub/deep/deeper.zip', 'sub/nested.zip'))
  })

  it('should include every file below a directory matched by *', async () => {
    expect(await resolve('sub/*')).toEqual(inRoot('sub/deep/deeper.zip', 'sub/nested.zip'))
  })

  it('should leave out everything below an excluded directory', async () => {
    expect(await resolve('**/*.zip', '!sub')).toEqual(inRoot('app.zip'))
  })

  it('should match ? against exactly one character', async () => {
    expect(await resolve('file?.txt')).toEqual(inRoot('file1.txt', 'file2.txt'))
  })

  it('should match a character class', async () => {
    expect(await resolve('[ab].bin')).toEqual(inRoot('a.bin', 'b.bin'))
  })

  it('should leave out files matched by a ! pattern', async () => {
    expect(await resolve('app.*', '!*.map')).toEqual(inRoot('app.zip'))
  })

  it('should fail when a pattern matches nothing', async () => {
    const pattern = path.join(root, '*.exe')
    await expect(resolve('app.zip', '*.exe')).rejects.toThrow(`release-files pattern "${pattern}" matched no files.`)
  })
})
