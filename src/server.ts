import { createHash, randomBytes } from 'node:crypto'
import { lstat, readFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { basename, join } from 'node:path'
import { input, inTurn, json, refuse, Refusal, type Answer, type Asked } from './asked'
import { courseRoute } from './course-routes'
import { nameSuggestions, namesReport, readNames, type NameReader } from './names'
import { fontFile } from './pdf'
import {
  createPrinting,
  existingPrintings,
  loadPrinting,
  loadQuiz,
  PRINTING_CODE,
} from './printing'
import { SLUG } from './quiz'
import {
  NAME_CROP,
  cropName,
  gradePrinting,
  gradesCsv,
  loadResults,
  readScan,
  updatePaper,
} from './results'
import { loadRoster } from './roster'
import type { Updater } from './update'
import { scansIn } from './zip'

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** What a request sends, up to `limit` bytes. One that sends more is read to its end without being
 * kept, so that its sender hears the refusal instead of losing the connection. */
/** Why more bytes were sent than the page's server takes, or null when they were not. */
export const tooLarge = (size: number, limit: number): Refusal | null =>
  size > limit ? new Refusal('the upload is too large', 413) : null
function body(request: IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    request.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > limit) chunks.length = 0
      else chunks.push(chunk)
    })
    request.on('end', () => {
      const refused = tooLarge(size, limit)
      if (refused) reject(refused)
      else resolve(Buffer.concat(chunks))
    })
    request.on('error', reject)
    // An upload cut off before its end has no answer to wait for.
    request.on('close', () => reject(new Refusal('the upload was cut off')))
  })
}

const absent =
  <T>(otherwise: T) =>
  (error: unknown): T => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return otherwise
    throw error
  }

/** Each printing's progress, newest first. One that cannot be read is listed with the reason. A
 * printing's folder that has no record in it is one being made at this moment, or one that was
 * never made, and is not listed. */
async function printings(data: string) {
  const listed = await Promise.all(
    (await existingPrintings(data)).map(async code => {
      try {
        if (
          !(await lstat(join(data, 'printings', code, 'printing.json')).then(
            () => true,
            absent(false),
          ))
        ) {
          return []
        }
        const { printing, papers } = await gradePrinting(data, code)
        const scanned = papers.filter(paper => paper.scanned)
        // `scanned` papers have a page scanned, and `partly` of them still lack one, whose answers
        // have no grade yet. `open` counts the scanned answers that wait for the instructor to say
        // what is written.
        return [
          {
            code,
            title: printing.title,
            createdAt: printing.createdAt,
            papers: papers.length,
            scanned: scanned.length,
            partly: scanned.filter(paper => paper.unscanned.length).length,
            open: scanned.reduce(
              (sum, paper) =>
                sum + paper.answers.filter(answer => answer.status === 'check').length,
              0,
            ),
          },
        ]
      } catch (error) {
        return [
          {
            code,
            title: '',
            createdAt: '',
            papers: 0,
            scanned: 0,
            partly: 0,
            open: 0,
            error: message(error),
          },
        ]
      }
    }),
  )
  return listed.flat().sort((one, other) => other.createdAt.localeCompare(one.createdAt))
}

/** The answer `work` gives; a refusal or a failure is an answer too, which says why. */
export async function answered(work: () => Promise<Answer>): Promise<Required<Answer>> {
  try {
    return { status: 200, type: 'text/plain; charset=utf-8', ...(await work()) }
  } catch (error) {
    const status =
      error instanceof Refusal
        ? error.status
        : (error as NodeJS.ErrnoException).code === 'ENOENT'
          ? 404
          : 400
    return { status, type: 'application/json', body: JSON.stringify({ error: message(error) }) }
  }
}

/** Sent with every answer the server makes: it is not kept by the browser, is taken as the type it
 * says, is shown in no other site's frame, and is given to no other site's page. */
const GUARDS = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'content-security-policy': "frame-ancestors 'none'",
  'cross-origin-resource-policy': 'same-origin',
}

/** A printing as its screen shows it: its papers with their answers, pictures' names and scans, the
 * roster, the names' state, and the `state` of the printing. */
async function viewOf(data: string, code: string) {
  const { printing, papers } = await gradePrinting(data, code)
  const results = await loadResults(data, code)
  // The scan a box of a paper was last read from, when its page has been scanned: its pictures are
  // of that scan.
  const scanOf = (number: number, named: (box: { kind: string; key: string }) => boolean) => {
    const page = printing.papers
      .find(paper => paper.number === number)
      ?.layout.boxes.find(named)?.page
    return results.papers[String(number)]?.pages[String(page)]?.scan ?? null
  }
  const isNameBox = (box: { kind: string }) => box.kind === 'name'
  // What was read of a paper's name box as it is now scanned, whether or not the paper has a name
  // since.
  const nameRead = (number: number) => {
    const guess = results.papers[String(number)]?.nameGuess
    return guess && guess.scan === scanOf(number, isNameBox) ? guess.text : null
  }
  // Each answer comes with the name its picture is kept by and the scan that picture is of, and
  // each paper with its name box's. `state` stands for the printing as this answer shows it and its
  // results whole, which name the scan each page was last read from. The page keeps it to tell
  // whether a screen it read earlier still shows the printing as it is, a page scanned again with
  // the same readings included.
  const shown = papers.map(paper => ({
    ...paper,
    nameRead: nameRead(paper.number),
    nameScan: scanOf(paper.number, isNameBox),
    answers: paper.answers.map(answer => ({
      ...answer,
      picture: cropName(answer.key),
      scan: scanOf(paper.number, box => box.kind !== 'name' && box.key === answer.key),
    })),
  }))
  // The state is of the printing alone: its papers as shown and its results. The list of names is
  // no part of it, so a name added to the list is no change to the printing.
  return {
    printing: { code, title: printing.title },
    roster: await loadRoster(data),
    names: await nameSuggestions(data, code),
    namePicture: NAME_CROP,
    papers: shown,
    state: createHash('sha256')
      .update(JSON.stringify([shown, results]))
      .digest('hex'),
  }
}

/** Waits for the change in hand, and lets no other begin after it: this run of Egret is about to
 * end. */
const settled = () =>
  new Promise<void>(done => {
    void inTurn(() => {
      done()
      return new Promise<never>(() => undefined)
    })
  })
/** Refuses a change sent from a screen that no longer shows its printing as it is. */
async function sameState(data: string, code: string, state: unknown): Promise<void> {
  if (typeof state !== 'string') refuse('say the state of the printing the screen read')
  if ((await viewOf(data, code)).state !== state) {
    refuse(
      'this printing has changed since this screen was read: a paper of it was scanned, or something was said of one elsewhere',
      409,
    )
  }
}

/** A printing's code as an address names it, when that printing is in the data folder. */
async function printingAt(data: string, code: string | undefined): Promise<string | null> {
  if (!PRINTING_CODE.test(code ?? '')) return null
  if (
    !(await lstat(join(data, 'printings', code!, 'printing.json')).then(() => true, absent(false)))
  ) {
    refuse(`there is no printing ${code} in the data folder`, 404)
  }
  return code!
}

/** Updating, as far as the page needs it: the updater, and what puts another version in this one's
 * place. */
export interface Updating {
  updater: Updater
  leave: (id: string) => void
}

/** Does what the version screen asks for, at the addresses under /api/update. GitHub is asked for
 * something only by the last three: the branches, one branch's newest commit, and that commit's
 * files. */
async function updateRoute({ updater }: Updating, request: Asked, url: URL): Promise<Answer> {
  const asked = `${request.method} ${url.pathname.slice('/api/update'.length)}`
  const texts = async (...names: string[]) => {
    const sent = await input(request)
    if (
      Object.keys(sent).length !== names.length ||
      !names.every(name => typeof sent[name] === 'string')
    ) {
      refuse(`send ${names.join(', ')}`)
    }
    return names.map(name => sent[name] as string)
  }
  if (asked === 'GET ') return json(await updater.state())
  if (asked === 'POST /copy') {
    return json({ copy: await updater.useCopy((await texts('copy'))[0]!) })
  }
  if (asked === 'POST /switch') {
    const [to] = await texts('to')
    await updater.usable(to!)
    await settled()
    return json({ to })
  }
  if (asked === 'POST /branches') return json(await updater.branches())
  if (asked === 'POST /newest') return json(await updater.newest((await texts('branch'))[0]!))
  if (asked === 'POST /prepare') {
    const [copy, branch, commit] = await texts('copy', 'branch', 'commit')
    await updater.prepare(copy!, branch!, commit!)
    return json({ ready: commit })
  }
  return refuse('not found', 404)
}

/** Does what the page asks for at an address. */
export async function route(
  data: string,
  page: Buffer,
  run: string,
  load: (() => Promise<NameReader>) | undefined,
  request: Asked,
  url: URL,
): Promise<Answer> {
  const path = url.pathname.split('/').filter(Boolean).map(decodeURIComponent)
  const method = request.method
  if (method === 'GET' && !path.length) return { type: 'text/html; charset=utf-8', body: page }
  if (
    path[0] === 'files' &&
    path[1] === 'printings' &&
    PRINTING_CODE.test(path[2] ?? '') &&
    path[3] === 'papers.pdf' &&
    path.length === 4 &&
    method === 'GET'
  ) {
    return {
      type: 'application/pdf',
      body: await readFile(join(data, 'printings', path[2]!, 'papers.pdf')),
    }
  }
  // A picture of a printing's paper: its name box, or one of its answers, under the name Egret
  // keeps it by.
  if (
    path[0] === 'files' &&
    path[1] === 'printings' &&
    path[3] === 'crops' &&
    /^[1-9]\d{0,2}$/.test(path[4] ?? '') &&
    path.length === 6 &&
    method === 'GET'
  ) {
    const code = await printingAt(data, path[2])
    if (code === null) return refuse('not found', 404)
    const paper = (await loadPrinting(data, code)).printing.papers.find(
      one => one.number === Number(path[4]),
    )
    const box = paper?.layout.boxes.find(
      one => (one.kind === 'name' ? NAME_CROP : cropName(one.key)) === path[5],
    )
    if (!box) return refuse('not found', 404)
    // A picture is of a scan. It is asked for with the scan it was said to be of, and given only
    // while that is still the scan its page was last read from, so that a picture is never shown
    // beside a reading of another scan.
    const scan = (await loadResults(data, code)).papers[path[4]!]?.pages[String(box.page)]?.scan
    if (scan === undefined) {
      refuse('there is no such picture yet: its page has not been scanned', 404)
    }
    if (url.searchParams.get('scan') !== scan) {
      refuse('this page has been scanned again since the picture was asked for', 409)
    }
    const picture = await readFile(
      join(data, 'printings', code, 'crops', path[4]!, path[5]!),
    ).catch(absent(null))
    return picture
      ? { type: 'image/png', body: picture }
      : refuse('that picture is not in the folder', 404)
  }
  const ofCourse = await courseRoute(data, path, request, url)
  if (ofCourse) return ofCourse
  if (path[0] !== 'api') refuse('not found', 404)
  if (path[1] === 'run' && path.length === 2 && method === 'GET') return json({ run })
  if (path[1] === 'printings' && path.length === 2 && method === 'GET') {
    return json(await printings(data))
  }
  // Papers of a quiz, as the print command makes them: headed with the quiz's own title.
  if (path[1] === 'print' && path.length === 2 && method === 'POST') {
    const { quiz, copies, duplex, ...more } = await input(request)
    if (Object.keys(more).length || typeof quiz !== 'string' || !SLUG.test(quiz)) {
      return refuse('name the quiz to print by its folder')
    }
    if (typeof copies !== 'number') refuse('say how many papers to make')
    if (!(await lstat(join(data, 'quizzes', quiz)).then(() => true, absent(false)))) {
      refuse(`there is no quiz ${quiz} in the data folder`, 404)
    }
    const printing = await inTurn(async () =>
      createPrinting(data, {
        title: (await loadQuiz(join(data, 'quizzes', quiz), quiz)).title,
        parts: [{ quiz }],
        copies: copies as number,
        duplex: duplex === true,
      }),
    )
    return json({ code: printing.code, papers: printing.papers.length })
  }
  // A scanned file is read as the read command reads one, names left unread.
  if (path[1] === 'scans' && path.length === 2 && method === 'POST') {
    const name = url.searchParams.get('name') ?? 'scan'
    if (name.length > 150) {
      refuse(
        "the scanned file's name is too long to keep; give it a name of at most 150 characters",
      )
    }
    const scan = await request.body(400_000_000)
    return json(await inTurn(() => readScan(data, scan, name)))
  }
  // A zip file of scans: each is read as one sent by itself is, and one that cannot be read is said
  // in its place.
  if (path[1] === 'zips' && path.length === 2 && method === 'POST') {
    const { scans, others } = scansIn(await request.body(400_000_000))
    return json(
      await inTurn(async () => {
        const files: {
          name: string
          pages?: Awaited<ReturnType<typeof readScan>>
          error?: string
        }[] = []
        for (const { name, bytes } of scans) {
          files.push(
            await readScan(data, bytes, basename(name).slice(-150)).then(
              pages => ({ name, pages }),
              error => ({ name, error: message(error) }),
            ),
          )
        }
        return { files, others }
      }),
    )
  }
  // Reads the name boxes of the printings named that have no name yet, as the read command does. A
  // name read is a suggestion; when the reader does not load, the answer says why.
  if (path[1] === 'names' && path.length === 2 && method === 'POST') {
    const { printings: asked, state, ...more } = await input(request)
    const known = await existingPrintings(data)
    if (
      Object.keys(more).length ||
      !Array.isArray(asked) ||
      !asked.length ||
      !asked.every(code => typeof code === 'string' && known.includes(code))
    ) {
      refuse('name the printings whose names to read')
    }
    // A printing's screen asks for its own names with the state it read, and is answered with the
    // printing as it then is.
    if (state !== undefined && (asked as string[]).length !== 1) {
      refuse('a state is of one printing')
    }
    return json(
      await inTurn(async () => {
        if (state !== undefined) await sameState(data, (asked as string[])[0]!, state)
        const outcome = await readNames(data, asked as string[], load)
        return {
          ...outcome,
          lines: namesReport(outcome),
          ...(state === undefined ? {} : { view: await viewOf(data, (asked as string[])[0]!) }),
        }
      }),
    )
  }
  if (path[1] === 'printings' && path.length === 3 && method === 'GET') {
    const code = await printingAt(data, path[2])
    return code === null ? refuse('not found', 404) : json(await viewOf(data, code))
  }
  // What the instructor says a box holds, or takes back, and a paper's name: as `updatePaper` takes
  // them, with the state of the printing that the screen saying it read.
  if (
    path[1] === 'printings' &&
    path[3] === 'papers' &&
    /^[1-9]\d{0,2}$/.test(path[4] ?? '') &&
    path.length === 5 &&
    method === 'POST'
  ) {
    const code = await printingAt(data, path[2])
    if (code === null) return refuse('not found', 404)
    const { name, corrections, state, ...more } = await input(request)
    if (Object.keys(more).length || (name === undefined && corrections === undefined)) {
      refuse("say a paper's name, or what its boxes hold")
    }
    if (!(name === undefined || (typeof name === 'string' && name.trim()))) {
      refuse('a name is text with something in it')
    }
    if (!(
      corrections === undefined ||
      (typeof corrections === 'object' && corrections !== null && !Array.isArray(corrections))
    )) {
      refuse('say what each box holds')
    }
    const says = Object.entries((corrections ?? {}) as Record<string, unknown>)
    if (says.some(([, value]) => !(value === null || typeof value === 'string'))) {
      refuse('say what is written, or take it back')
    }
    // Made only if the printing is still as the screen that sends this read it, and answered with
    // the printing as it then is.
    return json(
      await inTurn(async () => {
        await sameState(data, code, state)
        await updatePaper(data, code, Number(path[4]), {
          ...(name === undefined ? {} : { name: name as string }),
          corrections: Object.fromEntries(says) as Record<string, string | null>,
        })
        return viewOf(data, code)
      }),
    )
  }
  if (
    path[1] === 'printings' &&
    PRINTING_CODE.test(path[2] ?? '') &&
    path[3] === 'grades.csv' &&
    path.length === 4 &&
    method === 'GET'
  ) {
    return {
      type: 'text/csv; charset=utf-8',
      body: gradesCsv((await gradePrinting(data, path[2]!)).papers),
    }
  }
  return refuse('not found', 404)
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
  const part = async (path: string): Promise<Answer | null> => {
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
    void answered(async () => {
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
      const asked: Asked = { method: request.method ?? 'GET', body: limit => body(request, limit) }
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
