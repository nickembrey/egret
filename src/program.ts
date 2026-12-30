/** The program that the starter starts: does what was typed. */
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { findCommand, HELP } from './commands'
import { messageOf } from './shared/errors'
import { refuseNewerFolder } from './storage/data-folder'
import { tellStarter } from './update/tell-starter'

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      data: { type: 'string', default: join(homedir(), 'egret-data') },
      copies: { type: 'string' },
      title: { type: 'string' },
      copy: { type: 'string' },
      port: { type: 'string', default: '4725' },
      duplex: { type: 'boolean', default: false },
      'no-names': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  })
  const [name, ...words] = positionals
  if (values.help || !name) {
    process.stdout.write(HELP)
    return
  }
  const command = findCommand(name)
  const typed = { data: resolve(values.data), words, options: values }
  if (!command?.worksOnNewerFolder) await refuseNewerFolder(typed.data)
  if (!command) throw new Error(`unknown command: ${name}\n\n${HELP}`)
  if (!command.accepts(typed)) throw new Error(`usage: node dist/egret.mjs ${command.usage}`)
  await command.run(typed)
}

main().catch(async (error: unknown) => {
  const failed = messageOf(error)
  console.error(`egret: ${failed}`)
  process.exitCode = 1
  await tellStarter({ failed })
})
