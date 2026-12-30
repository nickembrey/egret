/** The server of Egret's page, which answers this computer only. */
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { NameReader } from '../names/reader'
import { fontFile } from '../paper/fonts'
import { refuse } from '../shared/errors'
import type { Running, Updating } from './asked'
import { answerOrRefusal, type PageAnswer, readBody } from './http'
import { answerRequest } from './routes'

/** Sent with every answer the server makes: it is not kept by the browser, is taken as the type it
 * says, is shown in no other site's frame, and is given to no other site's page. */
const GUARDS = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'content-security-policy': "frame-ancestors 'none'",
  'cross-origin-resource-policy': 'same-origin',
}

/** Egret as a page on this computer only. It listens on 127.0.0.1 alone, so no other computer can
 * reach it, and has no accounts: anyone using this computer can open the page while Egret runs. A
 * page of some other site, open in a browser here, cannot use it: a request must name this address
 * as its host and come from this run's own page (`requireOwnPage`), and every answer tells the
 * browser not to show it in another site's frame nor hand it to another site's
 * page as a picture or script. Port 0 takes any free port. */
export async function serve(
  data: string,
  port: number,
  loadReader?: () => Promise<NameReader>,
  updating?: Updating,
): Promise<{ server: Server; link: string }> {
  // The page is read once, when the server starts.
  const page = await readFile(new URL('./index.html', import.meta.url))
  const script = await readFile(new URL('./page.js', import.meta.url))
  const run = randomBytes(12).toString('hex')
  const running: Running = { data, page, run, loadReader, updating }
  let hosts: string[] = []

  const answer = async (request: IncomingMessage): Promise<PageAnswer> => {
    // A site reached under a name of its own that leads here does not name this address.
    if (!hosts.includes(request.headers.host ?? '')) {
      refuse('open Egret at the address it showed when it started', 403)
    }
    const url = new URL(request.url ?? '/', `http://${hosts[0]}`)
    const file = request.method === 'GET' ? await pageFile(url.pathname, script) : null
    if (file) return file
    requireOwnPage(request, url, run)
    const method = request.method ?? 'GET'
    return answerRequest(running, { method, body: limit => readBody(request, limit) }, url)
  }

  const server = createServer((request, response) => {
    void answerOrRefusal(() => answer(request)).then(({ status, type, body, afterwards }) => {
      if (afterwards) response.once('close', afterwards)
      response.writeHead(status, { 'content-type': type, ...GUARDS }).end(body)
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', resolve)
  })
  hosts = hostsOn((server.address() as AddressInfo).port)
  return { server, link: `http://${hosts[0]}/` }
}

/** The page's other files: its script, and the fonts of the papers it shows. */
async function pageFile(path: string, script: Buffer): Promise<PageAnswer | null> {
  if (path === '/page.js') return { type: 'text/javascript; charset=utf-8', body: script }
  const font = /^\/packages\/dejavu-fonts-ttf\/ttf\/([\w-]+\.ttf)$/.exec(path)?.[1]
  const file = font ? fontFile(font) : null
  return file === null ? null : { type: 'font/ttf', body: await readFile(file) }
}

/** Refuses what does not come from this run's own page. Any request but a GET must carry a header
 * that a browser lets only this page's own scripts set. And all but the page, its files and
 * `/api/run` names this run of Egret, in that header or, for a link the page shows, in its address:
 * a page opened on an earlier run, perhaps on another data folder, shows what this run does not
 * hold. */
function requireOwnPage(request: IncomingMessage, url: URL, run: string): void {
  const isGet = request.method === 'GET'
  const sent = request.headers['x-egret']
  if (!isGet && sent === undefined) refuse('requests come from the Egret page', 403)
  if (isGet && (url.pathname === '/' || url.pathname === '/api/run')) return
  if ((sent ?? url.searchParams.get('run')) !== run) {
    refuse(
      'Egret has been started again since this page was opened, perhaps on another folder; open the page again',
      409,
    )
  }
}

/** The hosts a request to the page may name, the first being the one the page's address is shown
 * with. A browser names the port in a request's host, except port 80, which addresses have when
 * none is written. */
export function hostsOn(port: number): string[] {
  return port === 80 ? ['127.0.0.1', 'localhost'] : [`127.0.0.1:${port}`, `localhost:${port}`]
}
