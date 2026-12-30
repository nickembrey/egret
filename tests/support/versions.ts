/** Small programs that stand for versions of Egret. They keep to what an update asks of a version:
 * the package's name, its build, and what its program answers. They have no packages, so npm needs
 * no network. */
import { access, mkdir, realpath, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { Updater } from '../../src/update/updater'
import { FIRST } from '../../src/update/versions'
import { emptyFolder, sampleData } from './data'

/** Files by their path in a folder, with their text. */
type Files = Record<string, string>

/** The program of a version. Its page says the version's name and what trouble the starter told it
 * of, and an address ending in `?to=<id>` has it make way for that version. `before` is code it
 * runs before it opens its page. The starter may add a second port to the one given; the last
 * counts. */
export const programNamed = (name: string, before = ''): string => `
import { createServer } from 'node:http'
const command = process.argv[2]
const port = Number(process.argv[process.argv.lastIndexOf('--port') + 1])
${before}
if (command === 'serve') {
  const server = createServer((request, response) => {
    const to = new URL(request.url, 'http://x').searchParams.get('to')
    if (to) response.once('close', () => process.send({ switch: to }, () => process.exit()))
    response.end(JSON.stringify({ name: '${name}', trouble: process.env.EGRET_TROUBLE }))
  })
  server.listen(port, '127.0.0.1', () => {
    process.send({ open: server.address().port })
    console.log('open ' + server.address().port)
  })
  process.once('disconnect', () => process.exit())
}
`

/** What the `package.json` of a version says. */
export const aboutPackage = {
  name: 'egret',
  version: '0.1.0',
  scripts: { build: 'node build.mjs' },
}

/** The code of a version, as GitHub holds it: its build only copies the program into `dist`. */
export const codeOf = (program: string): Files => ({
  'package.json': JSON.stringify(aboutPackage),
  'package-lock.json': JSON.stringify({
    name: 'egret',
    version: '0.1.0',
    lockfileVersion: 3,
    requires: true,
    packages: { '': { name: 'egret', version: '0.1.0' } },
  }),
  'build.mjs': "import { cpSync } from 'node:fs'\ncpSync('src', 'dist', { recursive: true })\n",
  'src/program.mjs': program,
})

export async function putFiles(folder: string, files: Files): Promise<void> {
  for (const [name, text] of Object.entries(files)) {
    await mkdir(dirname(join(folder, name)), { recursive: true })
    await writeFile(join(folder, name), text)
  }
}

/** The folder of an Egret as it is first installed, with its program built. */
export async function installedEgret(): Promise<string> {
  // Egret knows its own folder by its real path, and the system's temporary folder can be a link.
  const first = await realpath(await emptyFolder())
  const program = programNamed('first')
  await putFiles(first, { ...codeOf(program), 'dist/program.mjs': program })
  return first
}

/** An Egret as it is first installed, running on a data folder with the sample quiz, and its
 * updater. No copy on GitHub is chosen yet. */
export async function egretToUpdate() {
  const data = await sampleData()
  const first = await installedEgret()
  return { data, first, updates: new Updater({ data, first, running: FIRST }) }
}

export const isThere = (path: string): Promise<boolean> =>
  access(path).then(
    () => true,
    () => false,
  )
