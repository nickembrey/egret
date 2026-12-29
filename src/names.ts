import { createHash, randomBytes } from 'node:crypto'
import { link, mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createCanvas } from '@napi-rs/canvas'
import { components, cut, type Gray } from './image'
import { loadPrinting, paperLabel, type HistoryEvent } from './printing'
import type { Rect } from './pdf'
import { changeResults, loadResults, NAME_SCALE, type PaperRecord } from './results'
import { locatePage, scannedPages } from './scan'
import { matchRoster, type RosterMatch } from './roster'

// The name reader is PaddleOCR's PP-OCRv6 medium text-line recognizer, as
// PaddlePaddle publishes it for ONNX, unchanged (Apache-2.0):
// https://huggingface.co/PaddlePaddle/PP-OCRv6_medium_rec_onnx at the revision
// below. It reads one line of print or handwriting in one pass. It is not in
// this repository: it is fetched once, on the first name read, into the cache
// folder, and checked against the sizes and SHA-256 sums recorded here. It runs
// on onnxruntime-web (MIT), ONNX Runtime compiled to WebAssembly, which is an
// optional package; without it Egret works as before and names are typed.
// Nothing but those two downloads uses the network, and no picture leaves this
// computer.
export const NAME_MODEL = {
  repository: 'PaddlePaddle/PP-OCRv6_medium_rec_onnx',
  revision: '50c7eacafc52fa7bcf4194e8cd08e46f8558504b',
  megabytes: 77,
  files: [
    { name: 'inference.onnx', bytes: 76_554_979, sha256: '9c09abf0957f7968c7586464b7397b84ad2387a0497a351af40e9acc71b673ba' },
    // The model's own description: how a picture is prepared and which character each output stands for.
    { name: 'inference.yml', bytes: 150_580, sha256: '991b700facf5b50a7de193468207d5f4255b538dde0d312ae3b7c7a9b6873129' },
  ],
} as const
// Named in a variable and described here, so that Egret builds and typechecks without the optional package.
const RUNTIME: string = 'onnxruntime-web'
/** The little of onnxruntime-web that the name reader uses. */
export interface Runtime {
  env: { wasm: { numThreads?: number } }
  InferenceSession: { create(model: Uint8Array): Promise<{
    inputNames: readonly string[]
    run(feeds: Record<string, unknown>): Promise<Record<string, { data: unknown; dims: readonly number[] }>>
  }> }
  Tensor: new (type: 'float32', data: Float32Array, dims: number[]) => unknown
}

/** Where the model is kept: EGRET_MODELS, or the user's cache folder. */
export const modelFolder = () => process.env.EGRET_MODELS
  ?? join(process.env.XDG_CACHE_HOME ?? join(homedir(), '.cache'), 'egret', 'name-reader', NAME_MODEL.revision.slice(0, 12))

type Fetch = (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; arrayBuffer(): Promise<ArrayBuffer> }>
/** A published model: where it is, and each file's size and SHA-256 sum. */
export interface ModelSpec { repository: string; revision: string; megabytes: number; files: ReadonlyArray<{ name: string; bytes: number; sha256: string }> }
export interface NameReaderOptions {
  /** Where the model files are kept. */
  folder?: string
  /** Which model is used; the tests stand in a small one here. */
  model?: ModelSpec
  /** How a model file is fetched; the tests stand in for the network here. */
  fetch?: Fetch
  /** How the runtime package is loaded; the tests stand in for a missing package here. */
  runtime?: () => Promise<Runtime>
  /** Told what is happening when it takes a while. */
  note?: (message: string) => void
}

const message = (error: unknown) => error instanceof Error ? error.message : String(error)

/** A model file from the cache folder, fetched first if it is not there yet. */
async function modelFile(file: ModelSpec['files'][number], options: NameReaderOptions): Promise<Buffer> {
  const spec = options.model ?? NAME_MODEL, folder = options.folder ?? modelFolder(), path = join(folder, file.name)
  const published = (bytes: Buffer) => bytes.length === file.bytes && createHash('sha256').update(bytes).digest('hex') === file.sha256
  // A file of that name that is not the published one was not saved here (a download is saved only whole and
  // checked), so it is someone's own and is left alone.
  const kept = await readFile(path).catch((error: NodeJS.ErrnoException) => { if (error.code === 'ENOENT') return null; throw error })
  if (kept && published(kept)) return kept
  if (kept) throw new Error(`${path} is there and is not the name reader's published ${file.name}; move it away, or set EGRET_MODELS to another folder`)
  // huggingface.co sends the file itself or sends the request on to its own storage; either way what arrives is
  // kept only if it is the published file, by size and SHA-256 sum.
  const url = `https://huggingface.co/${spec.repository}/resolve/${spec.revision}/${file.name}`
  options.note?.(`fetching the name reader's ${file.name} (${(file.bytes / 1e6).toFixed(1)} MB) from huggingface.co into ${folder}, once`)
  let bytes: Buffer
  try {
    const response = await (options.fetch ?? fetch)(url, { signal: AbortSignal.timeout(900_000) })
    if (!response.ok) throw new Error(`the server answered ${response.status}`)
    bytes = Buffer.from(await response.arrayBuffer())
  } catch (error) {
    const cause = (error as { cause?: unknown }).cause
    throw new Error(`its model (${spec.megabytes} MB, fetched once from huggingface.co into ${folder}) could not be fetched: ${message(error)}${cause ? ` (${message(cause)})` : ''}`)
  }
  if (!published(bytes)) throw new Error(`what ${url} sent is not the file that was published; nothing was kept`)
  await mkdir(folder, { recursive: true })
  // Under a name of its own until it is whole, so two copies fetching at once do not trip over each other.
  // It is made new, never written over a file of that name.
  let part = ''
  for (;;) {
    part = `${path}.${process.pid}-${randomBytes(8).toString('hex')}.part`
    try { await writeFile(part, bytes, { flag: 'wx' }); break } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error }
  }
  // Linked into place only if nothing has taken the name meanwhile; another copy's whole download is as good.
  await link(part, path).catch((error: NodeJS.ErrnoException) => { if (error.code !== 'EEXIST') throw error })
  await unlink(part)
  return bytes
}

/** The characters the model can write, in its own order, from the list in its
 * description: one YAML scalar a line, plain or in single quotes. */
export function characters(description: string): string[] {
  const lines = description.split('\n'), start = lines.findIndex(line => line.trim() === 'character_dict:')
  const listed: string[] = []
  for (let at = start + 1; start >= 0 && lines[at]?.startsWith('  - '); at++) {
    const scalar = lines[at]!.slice(4)
    if (scalar.startsWith('"')) throw new Error('the name reader\'s character list is written in a way Egret does not read')
    listed.push(scalar.startsWith("'") ? scalar.slice(1, -1).replaceAll("''", "'") : scalar)
  }
  if (!listed.length) throw new Error('the name reader\'s description has no character list')
  // Output 0 means "no character here"; the list follows; a space comes last.
  return ['', ...listed, ' ']
}

/** The text in the model's output: at each step the likeliest character,
 * repeats and "no character" dropped (CTC's greedy decoding). */
export function spell(scores: ArrayLike<number>, steps: number, classes: number, alphabet: readonly string[]): string {
  if (classes !== alphabet.length) throw new Error(`the name reader's character list (${alphabet.length}) does not fit its model (${classes})`)
  let text = '', last = 0
  for (let step = 0; step < steps; step++) {
    let best = 0
    for (let choice = 1; choice < classes; choice++) if (scores[step * classes + choice]! > scores[step * classes + best]!) best = choice
    if (best !== last && best !== 0) text += alphabet[best]
    last = best
  }
  return text.replace(/\s+/g, ' ').trim()
}

/** The edge of a box's picture that may hold its printed outline: 3 points, at the 3 pixels a point readScan cuts pictures at. */
const OUTLINE = 9

/** The writing in a picture of the name box, cut close with paper as white,
 * or null when nothing is written. The box's own outline is left out. */
export function writingOf(picture: Gray): Gray | null {
  const width = picture.width - 2 * OUTLINE, height = picture.height - 2 * OUTLINE
  if (width < 8 || height < 8) return null
  const inner: Gray = { width, height, data: new Uint8Array(width * height) }
  for (let y = 0; y < height; y++) inner.data.set(picture.data.subarray((y + OUTLINE) * picture.width + OUTLINE, (y + OUTLINE) * picture.width + OUTLINE + width), y * width)
  // Paper is the brightness most of the picture has. Writing is anything an eighth darker: pencil is faint, and
  // this only finds where the writing lies; the model is given the grey picture itself.
  const paper = [...inner.data].sort((a, b) => a - b)[Math.floor(inner.data.length * 0.8)]!, level = paper * 0.88
  const strokes = components(inner, value => value < level).filter(blob => {
    const wide = blob.right - blob.left + 1, tall = blob.bottom - blob.top + 1
    if (blob.area < 9) return false
    // A sliver of the outline, left by a page that sits slightly off.
    const onEdge = blob.left < 3 || blob.top < 3 || blob.right > width - 4 || blob.bottom > height - 4
    return !(onEdge && ((wide > width * 0.4 && tall < 9) || (tall > height * 0.6 && wide < 9)))
  })
  if (!strokes.length) return null
  const left = Math.min(...strokes.map(blob => blob.left)), right = Math.max(...strokes.map(blob => blob.right))
  const top = Math.min(...strokes.map(blob => blob.top)), bottom = Math.max(...strokes.map(blob => blob.bottom))
  // A tenth of the writing's height around it: the model reads lines cut close.
  const margin = Math.round((bottom - top + 1) * 0.1), wide = right - left + 1 + 2 * margin, tall = bottom - top + 1 + 2 * margin
  const data = new Uint8Array(wide * tall).fill(255)
  for (let y = 0; y < tall; y++) for (let x = 0; x < wide; x++) {
    const sx = left - margin + x, sy = top - margin + y
    if (sx >= 0 && sy >= 0 && sx < width && sy < height) data[y * wide + x] = Math.min(255, Math.round(inner.data[sy * width + sx]! * 255 / paper))
  }
  return { width: wide, height: tall, data }
}

/** A name box is about nine times as wide as it is high; writing more than forty times as wide as high is a line,
 * not a name, and the model's time grows with the width. */
const WIDEST = 48 * 40

/** The picture as the model takes it: 48 pixels high, its width in proportion
 * and at least 320, each value from -1 (black) to 1 (white), three equal planes. */
function modelInput(writing: Gray): { values: Float32Array; width: number } {
  const HEIGHT = 48, drawn = Math.max(1, Math.ceil(writing.width * HEIGHT / writing.height)), width = Math.max(320, drawn)

  const from = createCanvas(writing.width, writing.height), source = from.getContext('2d'), pixels = source.createImageData(writing.width, writing.height)
  writing.data.forEach((value, at) => { pixels.data.set([value, value, value, 255], at * 4) })
  source.putImageData(pixels, 0, 0)
  const to = createCanvas(drawn, HEIGHT), target = to.getContext('2d')
  target.imageSmoothingEnabled = true
  target.imageSmoothingQuality = 'high'
  target.drawImage(from, 0, 0, drawn, HEIGHT)
  const small = target.getImageData(0, 0, drawn, HEIGHT).data, values = new Float32Array(3 * HEIGHT * width)
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < drawn; x++) {
    const value = small[(y * drawn + x) * 4]! / 127.5 - 1
    for (let plane = 0; plane < 3; plane++) values[(plane * HEIGHT + y) * width + x] = value
  }
  return { values, width }
}

/** Reads the name written in a picture of the name box; empty when nothing is written. */
export type NameReader = (picture: Gray) => Promise<string>
let ready: Promise<NameReader> | undefined

/** Drops the loaded name reader, so that the next call loads it anew: for a changed model folder, and for the tests. */
export function forgetNameReader(): void { ready = undefined }

/** The name reader, loaded the first time a name is read and kept. A reader
 * that cannot be had is an error that says why, and is tried again next time. */
export function nameReader(options: NameReaderOptions = {}): Promise<NameReader> {
  if (ready) return ready
  const attempt = (async (): Promise<NameReader> => {
    let ort: Runtime
    try { ort = await (options.runtime ?? (() => import(RUNTIME) as Promise<Runtime>))() } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ERR_MODULE_NOT_FOUND') {
        throw new Error(`its runtime, the optional package ${RUNTIME}, is not installed; run "npm install" in the egret folder to add it (about 150 MB)`)
      }
      throw new Error(`its runtime (${RUNTIME}) did not load: ${message(error)}`)
    }
    const spec = options.model ?? NAME_MODEL
    const [model, description] = [await modelFile(spec.files[0]!, options), await modelFile(spec.files[1]!, options)]
    const alphabet = characters(description.toString('utf8'))
    // The package supports one thread in Node.
    ort.env.wasm.numThreads = 1
    const session = await ort.InferenceSession.create(model)
    return async picture => {
      const writing = writingOf(picture)
      // Nothing written, or a line far too long and thin to be a name, is nothing that can be read.
      if (!writing || writing.width * 48 / writing.height > WIDEST) return ''
      const { values, width } = modelInput(writing)
      const output = Object.values(await session.run({ [session.inputNames[0]!]: new ort.Tensor('float32', values, [1, 3, 48, width]) }))[0]!
      return spell(output.data as Float32Array, output.dims[1]!, output.dims[2]!, alphabet)
    }
  })()
  ready = attempt
  attempt.catch(() => { if (ready === attempt) ready = undefined })
  return attempt
}

/** The lines of roster.txt in the data folder that hold a name, each as written (only the end of the line is taken
 * off); none when there is no such file. */
export async function loadRoster(data: string): Promise<string[]> {
  try { return (await readFile(join(data, 'roster.txt'), 'utf8')).split('\n').map(line => line.replace(/\r$/, '')).filter(line => line.trim()) } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
}

export type NameGuess = NonNullable<PaperRecord['nameGuess']>
export interface NameSuggestion extends RosterMatch { text: string }

/** The name box of each of these papers, cut from the kept scan its record names: `scan` is the kept file's name,
 * `#`, and the page's place in it. The kept scan is never changed, so what is read is of the scan it is said to be
 * of, whatever has happened to the pictures since. One answer per entry, in order: the picture, or why there is none. */
async function nameBoxes(data: string, entries: readonly Nameless[]): Promise<Array<Gray | Error>> {
  const found = new Map<Nameless, Gray | Error>(), files = new Map<string, Nameless[]>()
  for (const entry of entries) {
    const file = entry.scan.slice(0, entry.scan.lastIndexOf('#'))
    files.set(file, [...(files.get(file) ?? []), entry])
  }
  for (const [file, wanted] of files) {
    try {
      let number = 0
      for await (const scanned of scannedPages(await readFile(join(data, 'scans', file)))) {
        number++
        for (const entry of wanted.filter(candidate => candidate.scan === `${file}#${number}`)) {
          try {
            if ('unopened' in scanned) throw new Error(scanned.unopened)
            const located = locatePage(scanned.page)
            if (located.printing !== entry.code || located.paper !== entry.paper || String(located.page) !== entry.page) throw new Error('it is not the page the record says')
            found.set(entry, cut(scanned.page.gray, located.project, entry.box, NAME_SCALE))
          } catch (error) { found.set(entry, new Error(`page ${number} of the kept scan ${file} could not be read again: ${message(error)}`)) }
        }
      }
    } catch (error) { for (const entry of wanted) if (!found.has(entry)) found.set(entry, new Error(`the kept scan ${file} could not be opened: ${message(error)}`)) }
  }
  return entries.map(entry => found.get(entry) ?? new Error(`the kept scan ${entry.scan} has no such page`))
}

/** `read` names were read just now, and `empty` name boxes were found to hold
 * nothing that can be read. `waiting` scanned papers still have no name and
 * no reading, and `unavailable` or `problems` say why. `unscanned` says, for
 * each paper with some page scanned but not the one with its name box, which
 * page is wanted. */
export interface NamesOutcome { read: number; empty: number; waiting: number; unscanned: string[]; unavailable?: string; problems: string[] }

interface Nameless { code: string; paper: number; page: string; scan: string; box: Rect; guess?: NameGuess }
/** The scanned papers that have no name yet, each with what was read from its name box as now scanned, if it has been read. */
async function nameless(data: string, codes: string[]): Promise<{ papers: Nameless[]; unscanned: string[] }> {
  const found: Nameless[] = [], unscanned: string[] = []
  for (const code of codes) {
    const { printing } = await loadPrinting(data, code), results = await loadResults(data, code)
    for (const paper of printing.papers) {
      const record = results.papers[String(paper.number)], box = paper.layout.boxes.find(candidate => candidate.kind === 'name')
      const scan = box && record?.pages[String(box.page)]?.scan
      // A paper with some page scanned but not the one with its name box cannot have its name read, and is said.
      if (box && record && !record.name && !scan && Object.keys(record.pages).length) unscanned.push(`${paperLabel(code, paper.number)}: page ${box.page}, which has its name box, has not been scanned`)
      if (!record || !scan || record.name) continue
      found.push({ code, paper: paper.number, page: String(box.page), scan, box: box.rect, ...(record.nameGuess?.scan === scan ? { guess: record.nameGuess } : {}) })
    }
  }
  return { papers: found, unscanned }
}

/** For a printing's page: what to offer for each paper that has no name yet,
 * by paper number, how many name boxes are still unread (`waiting`), how many
 * were read and hold nothing readable (`empty`), and how many papers have
 * some page scanned but not the one with the name box (`unscanned`). The roster
 * name a reading fits is worked out from today's roster each time, so a roster
 * added or corrected later counts at once. A suggestion is never a name. */
export async function nameSuggestions(data: string, code: string): Promise<{ names: Record<string, NameSuggestion>; waiting: number; empty: number; unscanned: number }> {
  const roster = await loadRoster(data), { papers, unscanned } = await nameless(data, [code])
  return {
    names: Object.fromEntries(papers.flatMap(({ paper, guess }) => guess?.text ? [[String(paper), { text: guess.text, ...matchRoster(guess.text, roster) }]] : [])),
    waiting: papers.filter(paper => !paper.guess).length, empty: papers.filter(paper => paper.guess?.text === '').length, unscanned: unscanned.length,
  }
}

/** What the read command says of an attempt to read names, a line each; nothing when there was nothing to read. */
export function namesReport(outcome: NamesOutcome): string[] {
  return [...(outcome.read ? [`names: ${outcome.read} read, as suggestions; a paper has a name once you set it`] : []),
    ...(outcome.empty ? [`names: ${outcome.empty} name ${outcome.empty === 1 ? 'box holds' : 'boxes hold'} nothing that could be read`] : []),
    ...outcome.unscanned.map(paper => `names: ${paper}`),
    ...outcome.problems.map(problem => `names: NOT READ: ${problem}`),
    ...(outcome.unavailable ? [`names: NOT READ (${outcome.waiting}): ${outcome.unavailable}`] : [])]
}

/** Reads the name box of every scanned paper of the printings `codes` that has no name yet, from the
 * scan that was kept, and stores what was read as a guess. A paper's name
 * is never set here. When the reader cannot be had, nothing changes and the
 * outcome says why. */
export async function readNames(data: string, codes: readonly string[], load: () => Promise<NameReader> = () => nameReader({ note: console.log })): Promise<NamesOutcome> {
  const { papers, unscanned } = await nameless(data, [...new Set(codes)]), waiting = papers.filter(paper => !paper.guess)
  if (!waiting.length) return { read: 0, empty: 0, waiting: 0, unscanned, problems: [] }
  let reader: NameReader
  try { reader = await load() } catch (error) {
    return { read: 0, empty: 0, waiting: waiting.length, unscanned, unavailable: `the name reader is not available: ${message(error)}`, problems: [] }
  }
  const texts = new Map<Nameless, { text: string; readAt: string }>(), problems: string[] = []
  const boxes = await nameBoxes(data, waiting)
  for (const [index, entry] of waiting.entries()) {
    try {
      const box = boxes[index]!
      if (box instanceof Error) throw box
      texts.set(entry, { text: await reader(box), readAt: new Date().toISOString() })
    } catch (error) { problems.push(`${paperLabel(entry.code, entry.paper)}: ${message(error)}`) }
  }
  // Stored in one short step per printing, so a name typed meanwhile is not lost.
  let read = 0, empty = 0
  for (const code of new Set(waiting.map(entry => entry.code))) {
    const stored = await changeResults(data, code, results => {
      const events: HistoryEvent[] = [], counts = { read: 0, empty: 0 }
      for (const [entry, { text, readAt }] of texts) {
        const record = results.papers[String(entry.paper)]
        if (entry.code !== code || !record) continue
        // What was read of that scan is history whatever has happened since. It is the paper's guess only while
        // that scan is still its last: a page scanned again meanwhile is read again, from its new picture.
        events.push({ event: 'name-read', paper: entry.paper, scan: entry.scan, readAt, text })
        if (record.pages[entry.page]?.scan !== entry.scan) continue
        record.nameGuess = { text, scan: entry.scan }
        counts[text ? 'read' : 'empty']++
      }
      return { events, value: counts }
    })
    read += stored.read; empty += stored.empty
  }
  return { read, empty, waiting: waiting.length - read - empty, unscanned, problems }
}
