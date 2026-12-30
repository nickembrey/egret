/** The `serve` command: opens Egret's page. */
import { tellStarter } from '../update/tell-starter'
import { updaterUnderStarter } from '../update/updater'
import { serve } from '../web/server'
import type { Command } from './command'

export const serveCommand: Command = {
  name: 'serve',
  usage: 'serve [--port N]',
  help: `\
  node dist/egret.mjs serve [--port N]            open Egret as a page on this computer (port 4725 unless given),
                                                  to keep a course, write quizzes, make papers and check grades;
                                                  anyone using this computer can open it while it runs, no one elsewhere`,

  accepts: ({ words, options: { port } }) =>
    !words.length && /^\d{1,5}$/.test(port) && Number(port) <= 65535,

  async run({ data, options }) {
    const updater = updaterUnderStarter(data)
    const { link } = await serve(
      data,
      Number(options.port),
      undefined,
      updater && process.send ? { updater, leave: makeWayFor } : undefined,
    )
    // Without its starter this program could neither be stopped from there nor replaced.
    if (process.send) process.once('disconnect', () => process.exit())
    await tellStarter({ open: Number(new URL(link).port || 80) })
    console.log(
      `Egret is open at ${link}\nAnyone using this computer can open that page while Egret runs; no other computer can.\nData folder: ${data}\nPress Ctrl+C to stop.`,
    )
  },
}

/** Ends this version, so that the starter puts another in its place. */
function makeWayFor(id: string): void {
  void tellStarter({ switch: id }).then(() => process.exit())
}
