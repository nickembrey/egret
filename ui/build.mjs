/** Builds the page out of the files of this folder: its script, and its markup with its styles in
 * it. The site of the public example lets a page have no styles but those in the page itself. */
import { build } from 'esbuild'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ui = dirname(fileURLToPath(import.meta.url))

/** `inExample` is whether it is the page of the public example. */
export async function buildPage({ inExample = false } = {}) {
  const [script, styles] = await Promise.all([
    bundled('page.ts', { format: 'esm', define: { IN_EXAMPLE: String(inExample) } }),
    // The paper's fonts are asked of the server that the page comes from.
    bundled('style/page.css', { external: ['/packages/*'] }),
  ])
  const markup = replaceOnce(
    await readFile(join(ui, 'index.html'), 'utf8'),
    '<link rel="stylesheet" href="./style/page.css" />',
    `<style>\n${styles}</style>`,
  )
  return { markup, script }
}

async function bundled(entry, options) {
  const { outputFiles } = await build({
    entryPoints: [join(ui, entry)],
    bundle: true,
    platform: 'browser',
    target: 'es2022',
    minify: true,
    legalComments: 'inline',
    logLevel: 'warning',
    write: false,
    ...options,
  })
  return outputFiles[0].text
}

/** Puts one text in the place of another, which must stand there exactly once. */
export function replaceOnce(text, said, instead) {
  const parts = text.split(said)
  if (parts.length !== 2) throw new Error(`the page no longer has exactly once: ${said}`)
  return parts.join(instead)
}
