/** Walks through Egret's page in a real browser, as an instructor would, and says what does not
 * hold:
 *
 *   node tools/walk/walk.mjs [<folder for pictures>]
 *
 * Egret has to be built first. Three walks go side by side, each with an Egret and a data folder of
 * its own: a course from its first unit to its grades, the quiz designer, and the public example.
 * The pictures are for a person to look at. */
import { spawn, spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { walkCourse } from './course.mjs'
import { walkDesigner } from './designer.mjs'
import { walkExample } from './example.mjs'
import { serveExample } from './site.mjs'
import { makeUploads } from './uploads.mjs'
import { Visitor } from './visitor.mjs'

const EGRET = fileURLToPath(new URL('../..', import.meta.url))
const folder = await mkdtemp(join(tmpdir(), 'egret-walk-'))
const pictures = resolve(process.argv[2] ?? join(folder, 'pictures'))
const running = []

/** Starts an Egret on a new data folder, and gives the folder and the address of its page. */
async function egretOn(name) {
  const data = join(folder, name)
  await mkdir(data)
  const child = spawn(process.execPath, [
    join(EGRET, 'dist', 'egret.mjs'),
    'serve',
    '--port',
    '0',
    '--data',
    data,
  ])
  running.push(child)
  let said = ''
  const address = await new Promise((opened, failed) => {
    const hear = part => {
      said += part
      const found = /http:\S+\//.exec(said)
      if (found) opened(found[0])
    }
    child.stdout.on('data', hear)
    child.stderr.on('data', hear)
    child.on('close', () => failed(new Error(`Egret did not open: ${said}`)))
  })
  return { data, address }
}

async function exampleSite() {
  const site = join(folder, 'site')
  const built = spawnSync(process.execPath, [join(EGRET, 'example', 'build.mjs'), site], {
    stdio: 'inherit',
  })
  if (built.status !== 0) throw new Error('the example cannot be built')
  return serveExample(site)
}

/** One walk, in a browser window of its own. Gives how many things did not hold. */
async function walk(browser, name, place, work) {
  const visitor = await Visitor.arrive(browser, { name, address: place.address, pictures })
  await work(visitor, place)
  console.log(
    `${name}: ${visitor.wrong ? `${visitor.wrong} WRONG` : 'all held'}\n${visitor.said.join('\n')}\n`,
  )
  return visitor.wrong
}

await mkdir(pictures, { recursive: true })
const site = await exampleSite()
const browser = await chromium.launch()
try {
  const uploads = join(folder, 'uploads')
  await makeUploads(uploads)
  const [course, designer] = await Promise.all([egretOn('course'), egretOn('designer')])
  const wrong = await Promise.all([
    walk(browser, 'course', { ...course, uploads }, walkCourse),
    walk(browser, 'designer', designer, walkDesigner),
    walk(browser, 'example', { address: site.address }, walkExample),
  ])
  process.exitCode = wrong.some(Boolean) ? 1 : 0
} finally {
  await browser.close()
  site.close()
  for (const child of running) child.kill()
  await rm(folder, { recursive: true })
}
