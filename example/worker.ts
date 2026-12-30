/// <reference lib="webworker" />
/** The example's service worker. Egret's page asks the address it came from for everything. Here
 * that is a site of files alone, so this hands each such request to the browser tab whose memory
 * holds the answer. It keeps nothing, and no such request leaves the browser. */
import { HERE, OURS, type Looking, type Question, type Reply } from './asked'

declare const self: ServiceWorkerGlobalScope
self.addEventListener('install', () => {
  void self.skipWaiting()
})
self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim())
})
// A tab opened past this worker, as a forced reload does, asks to be taken on.
self.addEventListener('message', event => {
  event.waitUntil(self.clients.claim())
})
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url)
  if (url.origin === self.location.origin && OURS.test(url.pathname)) {
    event.respondWith(pass(event, url))
  }
})

const GONE =
  'The tab of the example that made this is closed, and what it held went with it. Open the example again.'
async function pass(event: FetchEvent, url: URL): Promise<Response> {
  const { request } = event
  const run = request.headers.get('x-egret') ?? url.searchParams.get('run')
  const body = request.method === 'GET' ? null : await request.arrayBuffer()
  // A request that names a run is for the tab holding that run, which for a link opened in a new
  // tab is another tab than the one asking. One that names none asks which run its own tab holds.
  const tabs = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter(
    tab => run !== null || tab.id === event.clientId,
  )
  const reply = await Promise.any(
    tabs.map(tab => ask(tab, { run, method: request.method, url: url.href, body })),
  ).catch(() => null)
  if (!reply) {
    return new Response(JSON.stringify({ error: GONE }), {
      status: 409,
      headers: { 'content-type': 'application/json' },
    })
  }
  return new Response(reply.body, {
    status: reply.status,
    headers: {
      'content-type': reply.type,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  })
}
/** The question goes only to the tab that says it holds the run. One that is no page of the
 * example, or is closing, says nothing. One that is reading a scan answers between two pages. */
const ask = (tab: Client, question: Question) =>
  new Promise<Reply>((resolve, reject) => {
    const { port1, port2 } = new MessageChannel()
    const late = setTimeout(reject, 15_000)
    port1.onmessage = ({ data }: MessageEvent<Reply | typeof HERE | null>) => {
      clearTimeout(late)
      if (data === HERE) return port1.postMessage(question)
      port1.close()
      if (data) resolve(data)
      else reject(new Error('another run'))
    }
    tab.postMessage({ run: question.run } satisfies Looking, [port2])
  })
