import { describe, expect, it } from 'vitest'

import { withCommandsStopped } from '../../src/release/log.js'

describe('withCommandsStopped', () => {
  it('should stop command processing before the text and resume it with the same token after', () => {
    expect(withCommandsStopped('- x\n::error::boom', 'abc')).toBe('::stop-commands::abc\n- x\n::error::boom\n::abc::')
  })

  it('should use a new token on every call, so the text cannot know it', () => {
    const token = () => withCommandsStopped('x').split('\n')[0]

    expect(token()).not.toBe(token())
  })
})
