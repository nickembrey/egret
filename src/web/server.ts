import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { NameReader } from '../names/reader'
import { fontFile } from '../paper/fonts'
import { refuse } from '../shared/errors'
import { type PageAnswer, answerOrRefusal, type PageRequest, readBody } from './http'
import { route } from './routes'
import { updateRoute, type Updating } from './version-routes'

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
 * as its host, which a site reached under another name does not; any request but a GET must carry a
 * header that a browser lets only this page's own scripts set; and all but the page and its own
 * files names this run of Egret, which the page asks for first; and every answer tells the browser
 * not to show it in another site's frame nor hand it to another site's page as a picture or script.
 * Port 0 takes any free port. `load` stands in for the name reader in the tests. Without
 * `updating`, this Egret offers no updates. */
export async function serve(
  data: string,
  port: number,
  load?: () => Promise<NameReader>,
  updating?: Updating,
): Promise<{ server: Server; link: string }> {
  // The page is read once, when the server starts.
  const page = await readFile(new URL('../ui/index.html', import.meta.url))
  const designer = await readFile(new URL('./designer.js', import.meta.url))
  /** The page's other files: its designer of quizzes, and the fonts of the papers it shows. */
  const part = async (path: string): Promise<PageAnswer | null> => {
    if (path === '/designer.js') return { type: 'text/javascript; charset=utf-8', body: designer }
    const font = /^\/packages\/dejavu-fonts-ttf\/ttf\/([\w-]+\.ttf)$/.exec(path)?.[1]
    const file = font ? fontFile(font) : null
    return file === null ? null : { type: 'font/ttf', body: await readFile(file) }
  }
  // This run of Egret, which it tells whoever asks. A page keeps the run it was opened on and names
  // it in all it asks for; one opened on an earlier run, perhaps on another data folder, is
  // refused: what it shows is not what this run holds. The page asks which run is answering before
  // it asks for or sends anything else.
  const run = randomBytes(12).toString('hex')
  let allowed: string[] = []
  const server = createServer((request, response) => {
    void answerOrRefusal(async () => {
      if (!allowed.includes(request.headers.host ?? '')) {
        refuse('open Egret at the address it showed when it started', 403)
      }
      const url = new URL(request.url ?? '/', `http://${allowed[0]}`)
      const sent = request.headers['x-egret']
      if (request.method !== 'GET' && sent === undefined) {
        refuse('requests come from the Egret page', 403)
      }
      const own = request.method === 'GET' ? await part(url.pathname) : null
      if (own) return own
      // The page itself, its files, and the question of which run this is, are for anyone; all else
      // names this run, in the header the page's scripts send or, for a link the page shows, in its
      // address.
      const open = request.method === 'GET' && (url.pathname === '/' || url.pathname === '/api/run')
      if (!open && (sent ?? url.searchParams.get('run')) !== run) {
        refuse(
          'Egret has been started again since this page was opened, perhaps on another folder; open the page again',
          409,
        )
      }
      const asked: PageRequest = {
        method: request.method ?? 'GET',
        body: limit => readBody(request, limit),
      }
      if (!updating || !/^\/api\/update(\/|$)/.test(url.pathname)) {
        return route(data, page, run, load, asked, url)
      }
      const answer = await updateRoute(updating, asked, url)
      // The page hears that the other version comes before this one ends.
      if (url.pathname === '/api/update/switch') {
        response.once('close', () =>
          updating.leave((JSON.parse(String(answer.body)) as { to: string }).to),
        )
      }
      return answer
    }).then(result => {
      response.writeHead(result.status, { 'content-type': result.type, ...GUARDS }).end(result.body)
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', resolve)
  })
  const listening = (server.address() as AddressInfo).port
  allowed = hostsOn(listening)
  return { server, link: `http://${allowed[0]}/` }
}

/** The hosts a request to the page may name, the first being the one the page's address is shown
 * with. A browser names the port in a request's host, except port 80, which addresses have when
 * none is written. */
export function hostsOn(port: number): string[] {
  return port === 80 ? ['127.0.0.1', 'localhost'] : [`127.0.0.1:${port}`, `localhost:${port}`]
}
