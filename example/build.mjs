// Builds the example of Egret that runs whole in a visitor's browser: a site of files alone,
// written to the folder named. Run it as: node example/build.mjs FOLDER
import { build } from 'esbuild'
import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const example = dirname(fileURLToPath(import.meta.url))
const egret = dirname(example)
const packages = join(egret, 'node_modules')
if (!process.argv[2]) throw new Error('name the folder to build the example in')
const site = resolve(process.argv[2])
const at = (...parts) => join(site, ...parts)
await mkdir(site, { recursive: true })
if ((await readdir(site)).length) throw new Error(`${site} is not empty`)

const common = {
  absWorkingDir: egret,
  bundle: true,
  format: 'esm',
  logLevel: 'warning',
  nodePaths: [packages],
}

// Egret itself, with a browser's parts in place of Node's.
const FONTS = [
  ...(await readFile(join(egret, 'src/paper/fonts.ts'), 'utf8')).matchAll(/'(DejaVu[\w-]+\.ttf)'/g),
].map(found => found[1])
const standIns = join(example, 'stand-ins.ts')
const browser = { ...common, outdir: site, platform: 'browser', target: 'es2022', minify: true }
await build({
  ...browser,
  entryPoints: ['example/worker.ts', 'ui/designer/designer.ts'],
  entryNames: '[name]',
})
await build({
  ...browser,
  entryPoints: ['example/page.ts'],
  inject: [join(example, 'globals.ts')],
  define: {
    global: 'globalThis',
    FONTS: JSON.stringify(FONTS),
    'import.meta.url': '"file:///src/egret.js"',
  },
  alias: {
    'node:path': 'path-browserify',
    'node:buffer': 'buffer',
    'node:events': 'events',
    'node:stream': 'readable-stream',
    'node:url': join(example, 'globals.ts'),
    '@napi-rs/canvas': standIns,
    ...Object.fromEntries(
      ['fs', 'fs/promises', 'crypto', 'os', 'module', 'http'].map(name => [
        `node:${name}`,
        standIns,
      ]),
    ),
  },
  // Names are not read in the example, so the package that reads them is never asked for.
  external: ['onnxruntime-web'],
})

// Egret's own page, its script in a file of its own that page.ts adds once it can answer.
const [, before, script, after] =
  /^([\s\S]*)<script>\n([\s\S]*)<\/script>\n([\s\S]*)$/.exec(
    await readFile(join(egret, 'ui/index.html'), 'utf8'),
  ) ?? []
const heading = '</header>\n<main id="app"></main>\n'
if (!before?.endsWith(heading)) {
  throw new Error(
    'ui/index.html no longer has the header, main and one script that the example is made from',
  )
}
// Where the example is not as Egret is on a computer. It reads no names, so its page offers no such
// thing and says so.
const CHANGED = [
  ['Egret has not read this name.', ''],
  [
    '\n      readNames,\n',
    "\n      h('p', { class: 'quiet' }, 'Egret can also read names and suggest students from your list. This example does not, so type them here.'),\n",
  ],
  // The example is no program on the visitor's computer to update.
  [
    "document.querySelector('header').append(h('a', { class: 'about', href: '#version' }, 'Version and updates'))\n",
    '',
  ],
  // The folder of the example is no place on the visitor's computer.
  [
    "document.getElementById('where').textContent = courseNow.data",
    "document.getElementById('where').textContent = 'Example'",
  ],
]
await writeFile(
  at('egret-page.js'),
  CHANGED.reduce((page, [said, instead]) => {
    if (page.split(said).length !== 2) {
      throw new Error(
        `ui/index.html no longer has once what the example changes there: ${said.trim()}`,
      )
    }
    return page.replace(said, () => instead)
  }, script),
)
await writeFile(
  at('index.html'),
  before
    .slice(0, -heading.length)
    .replace(
      '<title>Egret</title>',
      '<title>Egret: an example</title>\n<meta name="description" content="Try Egret, which prints randomized paper quizzes, reads the scans and grades them.">',
    ) +
    `</header>
<div style="background: var(--wash)"><p style="max-width: 960px; margin: 0 auto; padding: 12px 24px; font-size: 15px"><strong>This is an example, with a
made-up course, a made-up quiz and made-up students.</strong> Add to the course, or edit the quiz. A class has already been scanned: open <strong>Scans and grades</strong> to check it. Everything runs in this browser tab. Nothing
you add is sent anywhere, and it is gone when you close or reload the page. On your own computer, Egret keeps the papers and grades in a folder of yours.</p></div>
<main id="app"><p class="quiet">Loading…</p></main>
<script type="module" src="/page.js"></script>
` +
    after,
)

// The files Egret reads from its packages, under the addresses stand-ins.ts gives them.
for (const file of [
  ...FONTS.map(font => `dejavu-fonts-ttf/ttf/${font}`),
  'dejavu-fonts-ttf/LICENSE',
  'pdfjs-dist/legacy/build/pdf.worker.min.mjs',
  'pdfjs-dist/wasm',
  'pdfjs-dist/LICENSE',
]) {
  await cp(join(packages, file), at('packages', file), { recursive: true })
}
await cp(join(egret, 'models/digit-reader.bin'), at('models/digit-reader.bin'))

// The made-up papers, made and read here by Egret as it runs on a computer.
const made = await build({
  ...common,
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
  define: { 'import.meta.url': JSON.stringify(new URL('../src/egret.js', import.meta.url).href) },
  banner: {
    js: `import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(${JSON.stringify(import.meta.url)});`,
  },
})
// Beside the packages it leaves out, so that it finds them.
const program = join(packages, '.egret-example-sample.mjs')
await writeFile(program, made.outputFiles[0].contents)
const { sample } = await import(program)
await writeFile(
  at('sample.json'),
  JSON.stringify(
    await sample(
      join(egret, 'tests/fixtures/sample-quiz'),
      join(packages, '@fontsource/caveat/files/caveat-latin-400-normal.woff2'),
    ),
  ),
)
