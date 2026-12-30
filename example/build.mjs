/** Builds the example of Egret that runs whole in a visitor's browser: a site of files alone,
 * written to the folder named. Run it as: node example/build.mjs FOLDER */
import { build } from 'esbuild'
import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildPage, replaceOnce } from '../ui/build.mjs'

const example = dirname(fileURLToPath(import.meta.url))
const egret = dirname(example)
const packages = join(egret, 'node_modules')
const site = await emptySite(process.argv[2])
const at = (...parts) => join(site, ...parts)

const COMMON = {
  absWorkingDir: egret,
  bundle: true,
  format: 'esm',
  logLevel: 'warning',
  nodePaths: [packages],
}

await Promise.all([buildInBrowser(), writePage(), copyWhatItReads()])

async function emptySite(named) {
  if (!named) throw new Error('name the folder to build the example in')
  const folder = resolve(named)
  await mkdir(folder, { recursive: true })
  if ((await readdir(folder)).length) throw new Error(`${folder} is not empty`)
  return folder
}

/** Egret itself, with a browser's parts in place of Node's, and the worker that hands it what its
 * page asks for. */
async function buildInBrowser() {
  const options = {
    ...COMMON,
    outdir: site,
    platform: 'browser',
    target: 'es2022',
    minify: true,
  }
  const standIns = join(example, 'stand-ins.ts')
  const byStandIns = ['fs', 'fs/promises', 'crypto', 'os', 'module', 'http']
  const worker = build({ ...options, entryPoints: ['example/worker.ts'] })
  const page = build({
    ...options,
    entryPoints: ['example/page.ts'],
    inject: [join(example, 'globals.ts')],
    define: { global: 'globalThis', 'import.meta.url': '"file:///src/egret.js"' },
    alias: {
      'node:path': 'path-browserify',
      'node:buffer': 'buffer',
      'node:events': 'events',
      'node:stream': 'readable-stream',
      'node:url': join(example, 'globals.ts'),
      '@napi-rs/canvas': standIns,
      ...Object.fromEntries(byStandIns.map(name => [`node:${name}`, standIns])),
    },
    // Names are not read in the example, so the package that reads them is never asked for.
    external: ['onnxruntime-web'],
  })
  await Promise.all([worker, page])
}

/** Egret's own page, under a line that says what the example is. Its script is in a file of its
 * own, `egret-page.js`, which page.ts adds once it can answer; the script the page asks for,
 * `page.js`, is page.ts itself. */
async function writePage() {
  const { markup, script } = await buildPage({ inExample: true })
  const about = await readFile(join(example, 'about.html'), 'utf8')
  const titled = replaceOnce(
    markup,
    '<title>Egret</title>',
    `<title>Egret: an example</title>
<meta name="description" content="Try Egret, which prints randomized paper quizzes, reads the scans and grades them.">`,
  )
  const page = replaceOnce(
    titled,
    '<main id="app"></main>',
    `${about}<main id="app"><p class="quiet">Loading…</p></main>`,
  )
  await writeFile(at('index.html'), page)
  await writeFile(at('egret-page.js'), script)
}

/** The made-up course with its papers, and the files Egret reads: its digit reader and those of its
 * packages, under the addresses stand-ins.ts gives them. */
async function copyWhatItReads() {
  const { sample, FONT_FILES } = await sampleMaker()
  const files = [
    ...Object.values(FONT_FILES).map(font => `dejavu-fonts-ttf/ttf/${font}`),
    'dejavu-fonts-ttf/LICENSE',
    'pdfjs-dist/legacy/build/pdf.worker.min.mjs',
    'pdfjs-dist/wasm',
    'pdfjs-dist/LICENSE',
  ]
  for (const file of files) {
    await cp(join(packages, file), at('packages', file), { recursive: true })
  }
  await cp(join(egret, 'models/digit-reader.bin'), at('models/digit-reader.bin'))
  const quiz = join(egret, 'tests/fixtures/sample-quiz')
  const handwriting = join(packages, '@fontsource/caveat/files/caveat-latin-400-normal.woff2')
  await writeFile(at('sample.json'), JSON.stringify(await sample(quiz, handwriting)))
}

/** What makes the made-up papers, and reads them, by Egret as it runs on a computer. */
async function sampleMaker() {
  const made = await build({
    ...COMMON,
    entryPoints: ['example/sample.ts'],
    platform: 'node',
    target: 'node22',
    write: false,
    external: [
      '@napi-rs/canvas',
      'pdfjs-dist',
      'pdfkit',
      'fontkit',
      'dejavu-fonts-ttf',
      'onnxruntime-web',
    ],
    define: {
      'import.meta.url': JSON.stringify(new URL('../src/egret.js', import.meta.url).href),
    },
    banner: {
      js: `import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(${JSON.stringify(import.meta.url)});`,
    },
  })
  // Beside the packages it leaves out, so that it finds them.
  const program = join(packages, '.egret-example-sample.mjs')
  await writeFile(program, made.outputFiles[0].contents)
  return import(program)
}
