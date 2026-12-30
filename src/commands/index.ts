/** Every command, in the order the help tells of them. */
import { checkCommand } from './check'
import type { Command } from './command'
import { examCommand } from './exam'
import { gradesCommand } from './grades'
import { headingsCommand } from './headings'
import { printCommand } from './print'
import { quizzesCommand } from './quizzes'
import { readCommand } from './read'
import { regradeCommand } from './regrade'
import { serveCommand } from './serve'
import { updateCommand } from './update'

const ABOUT_QUIZZES = [
  serveCommand,
  quizzesCommand,
  printCommand,
  headingsCommand,
  examCommand,
  readCommand,
  gradesCommand,
  regradeCommand,
]
const ABOUT_EGRET = [updateCommand, checkCommand]

export const findCommand = (name: string): Command | undefined =>
  [...ABOUT_QUIZZES, ...ABOUT_EGRET].find(command => command.name === name)

const helpOf = (commands: Command[]) => commands.flatMap(({ help }) => help ?? []).join('\n')

/** The starter itself does `back`, so that it works whatever version is chosen. */
const BACK = '  node dist/egret.mjs back                        go back to the version used before'

export const HELP = `Egret: paper quizzes on your own computer

It needs Node.js 22.13 or later from nodejs.org, which brings npm, and no developer tools or git.
Run from the egret folder after npm ci and npm run build:

${helpOf(ABOUT_QUIZZES)}

${helpOf(ABOUT_EGRET)}
${BACK}

  --data <folder>   where quizzes and printings are kept (default: egret-data in your home folder)

Names are read by a model that comes with Egret and runs on this computer, as suggestions for you to confirm.
`
