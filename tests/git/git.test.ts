import { collectStdout } from '../../src/git/git.js'

describe('collectStdout', () => {
  it('should keep a character that is split across two chunks', () => {
    const bytes = Buffer.from('fix: räksmörgås ✈️')
    const stdout = collectStdout()

    stdout.listeners.stdout(bytes.subarray(0, 7))
    stdout.listeners.stdout(bytes.subarray(7))

    expect(stdout.text()).toBe('fix: räksmörgås ✈️')
  })
})
