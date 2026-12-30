// Bundles Egret into one file.
import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { lstatSync, mkdirSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const tests = process.argv.includes('--tests')
const outdir = join(here, tests ? 'dist-test' : 'dist')
// Nothing is deleted: each bundle is written over in place.
mkdirSync(outdir, { recursive: true })
if (lstatSync(outdir).isSymbolicLink()) {
  throw new Error(`${outdir} is a link; build into a folder of Egret's own`)
}
// The starter is tested as a program of its own, so it is built beside the tests.
const entries = tests
  ? {
      start: 'src/update/starter.ts',
      ...Object.fromEntries(
        readdirSync(join(here, 'tests'))
          .filter(name => name.endsWith('.test.ts'))
          .map(name => [basename(name, '.ts'), join(here, 'tests', name)]),
      ),
    }
  : // What is started, and the program it starts, which after an update is that of another version.
    { egret: 'src/egret.ts', program: 'src/program.ts' }
// The part of the page that quizzes are written with runs in the browser.
const designer = await build({
  absWorkingDir: here,
  entryPoints: { designer: 'ui/designer/designer.ts' },
  outdir,
  bundle: true,
  platform: 'browser',
  format: 'esm',
  target: 'es2022',
  minify: true,
  legalComments: 'inline',
  logLevel: 'warning',
  write: false,
})
const result = await build({
  absWorkingDir: here,
  entryPoints: entries,
  outdir,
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
// Each file is written beside its place and moved into it, so an older file there is replaced,
// never written through.
for (const file of [...result.outputFiles, ...designer.outputFiles]) {
  // The new file is made afresh ('wx' refuses a name already there, link or not) and then moved
  // over the old one.
  const fresh = `${file.path}.${process.pid}.${Date.now()}.new`
  writeFileSync(fresh, file.contents, { flag: 'wx' })
  renameSync(fresh, file.path)
}
// The tests run are exactly the ones just built, never an older bundle left in the folder.
if (tests) {
  const built = Object.keys(entries)
    .filter(name => name.endsWith('.test'))
    .map(name => join(outdir, `${name}.mjs`))
  const run = spawnSync(process.execPath, ['--test', ...built], { stdio: 'inherit' })
  process.exitCode = run.status ?? 1
}
