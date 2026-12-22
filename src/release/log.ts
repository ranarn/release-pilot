/**
 * Safe logging of untrusted text.
 */

import { randomUUID } from 'node:crypto'

/**
 * Wrap text so the runner reads none of it as a workflow command. core.info does not escape,
 * and the runner acts on `::command::` lines and on `##[command]` anywhere in a line.
 */
export function withCommandsStopped(text: string, token: string = randomUUID()): string {
  return `::stop-commands::${token}\n${text}\n::${token}::`
}
