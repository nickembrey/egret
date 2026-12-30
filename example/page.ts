/** The example's page: Egret whole, on a data folder in this tab's memory. It answers what Egret's
 * own page asks for, which the service worker hands it, and shows that page once it can. */
import { Buffer } from 'buffer'
import { fs } from 'memfs'
import { GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { HERE, OURS, type Looking, type Question, type Reply } from './asked'
import { PACKAGES } from './stand-ins'
import { FONT_FILES } from '../src/paper/fonts'
import { answerOrRefusal, tooLarge } from '../src/web/http'
import { answerRequest } from '../src/web/routes'

const DATA = '/example'
const run = crypto.randomUUID()
GlobalWorkerOptions.workerSrc = `${PACKAGES}/pdfjs-dist/legacy/build/pdf.worker.min.mjs`

async function put(path: string, content: Uint8Array | string): Promise<void> {
  await fs.promises.mkdir(path.slice(0, path.lastIndexOf('/')), { recursive: true })
  await fs.promises.writeFile(path, content)
}
async function served(path: string): Promise<Response> {
  const response = await fetch(path)
  if (!response.ok) throw new Error(`${path} did not load (${response.status})`)
  return response
}

/** Egret's fonts, its digit reader, and the made-up quiz with its made-up papers. */
async function fill(): Promise<void> {
  const file = async (path: string) =>
    put(path, new Uint8Array(await (await served(path)).arrayBuffer()))
  const sample = async () => {
    for (const [path, content] of Object.entries(
      (await (await served('/sample.json')).json()) as Record<string, string>,
    )) {
      await put(`${DATA}/${path}`, Buffer.from(content, 'base64'))
    }
  }
  await Promise.all([
    ...Object.values(FONT_FILES).map(font => file(`${PACKAGES}/dejavu-fonts-ttf/ttf/${font}`)),
    file('/models/digit-reader.bin'),
    sample(),
  ])
}

const noNames = async (): Promise<never> => {
  throw new Error('the example does not read names; Egret on your own computer does')
}

const EGRET = { data: DATA, page: Buffer.alloc(0), run, loadReader: noNames }

async function reply({ run: named, method, url, body }: Question): Promise<Reply> {
  const at = new URL(url)
  if (named === null && at.pathname !== '/api/run') {
    return {
      status: 409,
      type: 'application/json',
      body: JSON.stringify({ error: 'open the example again' }),
    }
  }
  const sent = async (limit: number) => {
    const refused = tooLarge(body?.byteLength ?? 0, limit)
    if (refused) throw refused
    return Buffer.from(body ?? new ArrayBuffer(0))
  }
  const {
    status,
    type,
    body: answer,
  } = await answerOrRefusal(() => answerRequest(EGRET, { method, body: sent }, at))
  return { status, type, body: typeof answer === 'string' ? answer : new Uint8Array(answer) }
}

/** A browser may save the file of a link without asking the service worker for it, and find no such
 * file at the site. So a file to save is asked for here, and saved from this tab. */
document.addEventListener('click', event => {
  const link =
    event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[download]') : null
  if (!link || !OURS.test(new URL(link.href).pathname)) return
  event.preventDefault()
  void served(link.href)
    .then(response => response.blob())
    .then(file => {
      const saved = URL.createObjectURL(file)
      Object.assign(document.createElement('a'), { href: saved, download: link.download }).click()
      setTimeout(() => URL.revokeObjectURL(saved), 60_000)
    })
})

const app = document.getElementById('app')!
/** Some browsers have no service worker to start, and one inside another program may have it and
 * fail to start any. */
const unable = (cause?: unknown) =>
  new Error(
    'This browser, or its private window, does not let the example run. Open it in an ordinary window of a current browser, such as Chrome, Safari or Firefox.',
    { cause },
  )
try {
  if (!('serviceWorker' in navigator)) throw unable()
  navigator.serviceWorker.addEventListener(
    'message',
    ({ data: { run: wanted }, ports }: MessageEvent<Looking>) => {
      const port = ports[0]!
      if (wanted !== null && wanted !== run) return port.postMessage(null)
      port.onmessage = ({ data }: MessageEvent<Question>) =>
        void reply(data).then(made => port.postMessage(made))
      port.postMessage(HERE)
    },
  )
  const steered = new Promise<void>(resolve => {
    if (navigator.serviceWorker.controller) {
      resolve()
    } else {
      navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true })
    }
  })
  const taken = async () => {
    const { active } = await navigator.serviceWorker
      .register('/worker.js', { updateViaCache: 'none' })
      .catch(cause => {
        throw unable(cause)
      })
    if (!navigator.serviceWorker.controller) active?.postMessage(null)
    await steered
  }
  await Promise.all([taken(), fill()])
  const script = document.createElement('script')
  document.body.append(Object.assign(script, { type: 'module', src: '/egret-page.js' }))
} catch (error) {
  console.error(error)
  app.replaceChildren(
    Object.assign(document.createElement('p'), {
      className: 'error',
      textContent: error instanceof Error ? error.message : String(error),
    }),
  )
}
