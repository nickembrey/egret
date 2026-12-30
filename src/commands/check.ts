/** The `check` command: whether this version of Egret can take the place of the one in use. */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { serve } from '../web/server'
import type { Command } from './command'

/** What an update asks of a version before using it: that it starts, on an empty folder, and can
 * read this data folder, which was looked at before any command begins. It changes nothing there.
 * Every later version has to have this command, for the versions that are out already ask for it.
 */
export const checkCommand: Command = {
  name: 'check',
  usage: 'check',
  accepts: () => true,
  async run() {
    const empty = await mkdtemp(join(tmpdir(), 'egret-check-'))
    try {
      await checkPageOpens(empty)
    } finally {
      await rm(empty, { recursive: true, force: true })
    }
  },
}

async function checkPageOpens(data: string): Promise<void> {
  const { server, link } = await serve(data, 0)
  try {
    const { run } = (await (await fetch(`${link}api/run`)).json()) as { run: string }
    for (const path of ['', 'api/course', 'api/printings']) {
      const answer = await fetch(`${link}${path}`, { headers: { 'x-egret': run } })
      if (!answer.ok) throw new Error('its page does not open')
    }
  } finally {
    server.close()
    server.closeAllConnections()
  }
}
