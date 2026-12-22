import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { writeDraftSummary, writeSummary } from '../../src/release/summary.js'

// core.summary writes to the file the runner names; it resolves the path once per process
describe('job summary tables', () => {
  let directory: string
  let file: string

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'release-pilot-'))
    file = join(directory, 'summary.md')
    process.env.GITHUB_STEP_SUMMARY = file
  })

  afterAll(async () => {
    delete process.env.GITHUB_STEP_SUMMARY
    await rm(directory, { recursive: true, force: true })
  })

  // Markdown is not parsed inside the HTML tables that addTable emits
  it('should use HTML for the link and code in a draft summary', async () => {
    await writeFile(file, '')
    await writeDraftSummary({ tag: 'v1.1.0', baselineTag: 'v1.0.0', changelog: '', releaseUrl: 'https://github.com/o/r/releases/tag/untagged-1' })
    const summary = await readFile(file, 'utf8')

    expect(summary).toContain('<a href="https://github.com/o/r/releases/tag/untagged-1">View Draft</a>')
    expect(summary).toContain('<code>v1.1.0</code>')
    expect(summary).toContain('<code>v1.0.0</code>')
  })

  it('should use HTML for the link, code and bold text in a run summary', async () => {
    await writeFile(file, '')
    await writeSummary({
      result: { version: '1.1.0', tag: 'v1.1.0', previousTag: 'v1.0.0', previousVersion: '1.0.0', bump: 'minor', isInitial: false },
      commits: [],
      changelog: '',
      releaseUrl: 'https://github.com/o/r/releases/tag/v1.1.0',
      releaseFiles: ['a&b.zip'],
      dryRun: false,
    })
    const summary = await readFile(file, 'utf8')

    expect(summary).toContain('<a href="https://github.com/o/r/releases/tag/v1.1.0">View Release</a>')
    expect(summary).toContain('<code>v1.1.0</code>')
    expect(summary).toContain('<strong>minor</strong>')
    expect(summary).toContain('<code>a&amp;b.zip</code>')
    expect(summary).not.toContain('`')
  })
})
