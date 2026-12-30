/** Bundles Egret, and the page it serves, into the folder `dist`. With `--tests` it bundles the
 * tests instead, into `dist-test`, and runs them. */
import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { lstatSync, mkdirSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildPage } from './ui/build.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const isForTests = process.argv.includes('--tests')
const folder = join(here, isForTests ? 'dist-test' : 'dist')

// Nothing is deleted: each bundle is written over in place.
mkdirSync(folder, { recursive: true })
if (lstatSync(folder).isSymbolicLink()) {
  throw new Error(`${folder} is a link; build into a folder of Egret's own`)
}
const [program, page] = await Promise.all([
  buildProgram(isForTests ? entriesOfTests() : entriesOfEgret()),
  buildPage(),
])
for (const { path, contents } of program.outputFiles) replaceFile(path, contents)
replaceFile(join(folder, 'index.html'), page.markup)
replaceFile(join(folder, 'page.js'), page.script)
if (isForTests) runTests(entriesOfTests())

/** What is started, and the program it starts, which after an update is that of another version. */
function entriesOfEgret() {
  return { egret: 'src/egret.ts', program: 'src/program.ts' }
}

/** The starter is tested as a program of its own, so it is built beside the tests. */
function entriesOfTests() {
  const tests = readdirSync(join(here, 'tests')).filter(name => name.endsWith('.test.ts'))
  return {
    start: 'src/update/starter.ts',
    ...Object.fromEntries(tests.map(name => [basename(name, '.ts'), join(here, 'tests', name)])),
  }
}

function buildProgram(entryPoints) {
  return build({
    absWorkingDir: here,
    entryPoints,
    outdir: folder,
    outExtension: { '.js': '.mjs' },
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    sourcemap: true,
    // Packages with native code or data files stay outside the bundle.
    external: [
      '@napi-rs/canvas',
      'pdfjs-dist',
      'pdfkit',
      'fontkit',
      'dejavu-fonts-ttf',
      'onnxruntime-web',
    ],
    banner: {
      js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
    },
    logLevel: 'warning',
    write: false,
  })
}

/** Writes a file beside its place and moves it there, so an older file is replaced and never
 * written through. The new one is made afresh: 'wx' refuses a name already there, link or not. */
function replaceFile(path, contents) {
  const fresh = `${path}.${process.pid}.${Date.now()}.new`
  writeFileSync(fresh, contents, { flag: 'wx' })
  renameSync(fresh, path)
}

/** The tests run are exactly the ones just built, never an older bundle left in the folder. */
function runTests(entries) {
  const built = Object.keys(entries)
    .filter(name => name.endsWith('.test'))
    .map(name => join(folder, `${name}.mjs`))
  const run = spawnSync(process.execPath, ['--test', ...built], { stdio: 'inherit' })
  process.exitCode = run.status ?? 1
}
