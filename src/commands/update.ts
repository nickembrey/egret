/** The `update` command: lists the branches Egret can be updated from, and changes to one. */
import { type Updater, updaterUnderStarter } from '../update/updater'
import { describeVersion } from '../update/version-info'
import type { Command } from './command'

export const updateCommand: Command = {
  name: 'update',
  usage: 'update [<branch>] or update --copy <owner/name>',
  help: `\
  node dist/egret.mjs update                      say which version of Egret runs, and the branches of the copy of its code on
                                                  GitHub that it can be updated from
  node dist/egret.mjs update <branch>             fetch that branch, build it beside this version and use it from now on
  node dist/egret.mjs update --copy <owner/name>  use another copy on GitHub. Its code runs on this computer beside your students'
                                                  names and grades: name only one whose owner you trust with them`,

  accepts: ({ words, options }) => words.length <= (options.copy === undefined ? 1 : 0),
  worksOnNewerFolder: true,

  async run({ data, words: [branch], options: { copy } }) {
    const updater = updaterUnderStarter(data)
    if (!updater) throw new Error('start Egret with node dist/egret.mjs to update it')
    if (copy !== undefined) {
      const used = await updater.useCopy(copy)
      console.log(`Egret is updated from github.com/${used} from now on.`)
    } else if (branch === undefined) {
      await sayVersions(updater)
    } else {
      await updateTo(updater, branch)
    }
  },
}

async function sayVersions(updater: Updater): Promise<void> {
  const { running, copy } = await updater.state()
  console.log(`Running: ${describeVersion(running)}`)
  if (!copy) {
    console.log(
      'No copy on GitHub is chosen to update from. Name one with update --copy <owner/name>.',
    )
    return
  }
  console.log(`Updates come from: github.com/${copy}`)
  for (const { name, commit } of await updater.branches()) {
    console.log(`${name}\t${commit.slice(0, 7)}${commit === running.commit ? '\t(running)' : ''}`)
  }
}

async function updateTo(updater: Updater, branch: string): Promise<void> {
  const { running, copy } = await updater.state()
  const newest = await updater.newest(branch)
  if (newest.commit === running.id) {
    console.log(`This version runs already: ${describeVersion(running)}`)
    return
  }
  console.log(
    `Fetching and building ${describeVersion({ id: newest.commit, copy, branch, ...newest })}`,
  )
  await updater.prepare(copy!, branch, newest.commit)
  await updater.useFromNowOn(newest.commit)
  console.log(
    'Egret uses this version from now on. If it is open, stop it and start it again. To go back: node dist/egret.mjs back',
  )
}
