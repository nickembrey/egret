/** Bundles programs of Egret's, and the page they serve, into a folder. */
import { build } from 'esbuild'
import { lstatSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildPage } from './ui/build.mjs'

const here = dirname(fileURLToPath(import.meta.url))

/** `programs` gives each program's source by the name it is to have. Nothing in the folder is
 * deleted: each bundle is written over in place. */
export async function bundleInto(name, programs) {
  const folder = join(here, name)
  mkdirSync(folder, { recursive: true })
  if (lstatSync(folder).isSymbolicLink()) {
    throw new Error(`${folder} is a link; build into a folder of Egret's own`)
  }
  const [bundled, page] = await Promise.all([bundlePrograms(programs, folder), buildPage()])
  for (const { path, contents } of bundled.outputFiles) replaceFile(path, contents)
  replaceFile(join(folder, 'index.html'), page.markup)
  replaceFile(join(folder, 'page.js'), page.script)
  return folder
}

function bundlePrograms(entryPoints, outdir) {
  return build({
    absWorkingDir: here,
    entryPoints,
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
}

/** Writes a file beside its place and moves it there, so an older file is replaced and never
 * written through. The new one is made afresh: 'wx' refuses a name already there, link or not. */
function replaceFile(path, contents) {
  const fresh = `${path}.${process.pid}.${Date.now()}.new`
  writeFileSync(fresh, contents, { flag: 'wx' })
  renameSync(fresh, path)
}
