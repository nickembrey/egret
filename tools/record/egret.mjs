/** Runs a built Egret from outside, as its user would, and writes down all it says. */
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { request } from 'node:http'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const FIXED = fileURLToPath(new URL('./fixed.mjs', import.meta.url))
const START = Date.parse('2026-01-15T10:00:00Z')

export class Egret {
  /** `folder` holds the built Egret, `data` is its data folder, and what it says goes to `notes`.
   */
  constructor({ folder, data, notes }) {
    Object.assign(this, { folder, data, notes, count: 0 })
  }

  /** Writes a note under the next number, with what differs from one place or port to another taken
   * out. */
  async note(name, text) {
    const number = String(++this.count).padStart(3, '0')
    const known = said =>
      said
        .replaceAll(this.data, '<data>')
        .replaceAll(dirname(this.data), '<beside data>')
        .replaceAll(this.folder, '<egret>')
    const plain = known(name)
      .replace(/[^\w.-]+/g, '-')
      .slice(0, 80)
    const same = known(text)
      .replaceAll(/\b(localhost|127\.0\.0\.1):\d+/g, '$1:<port>')
      .replaceAll(/\b[0-9a-f]{40}\b/g, '<commit>')
    await mkdir(this.notes, { recursive: true })
    await writeFile(join(this.notes, `${number}-${plain}.txt`), same)
  }

  /** Every run has a chance and a minute of its own. */
  begin(args) {
    const env = {
      ...process.env,
      TZ: 'UTC',
      NODE_OPTIONS: `--import ${FIXED}`,
      EGRET_SEED: String(this.count + 1),
      EGRET_NOW: new Date(START + this.count * 60_000).toISOString(),
    }
    return spawn(
      process.execPath,
      [join(this.folder, 'dist', 'egret.mjs'), ...args, '--data', this.data],
      { env },
    )
  }

  /** Runs a command to its end, and notes what it printed and how it ended. */
  async command(...args) {
    const child = this.begin(args)
    let out = ''
    let problems = ''
    child.stdout.on('data', part => {
      out += part
    })
    child.stderr.on('data', part => {
      problems += part
    })
    const code = await new Promise(done => child.on('close', done))
    await this.note(
      args.join(' ') || 'no command',
      `$ egret ${args.join(' ')}\n${out}--- problems\n${problems}--- ended with ${code}\n`,
    )
    return out
  }

  /** Opens the page, does `work` with a way to ask it things, and closes it again. */
  async page(work) {
    const child = this.begin(['serve', '--port', '0'])
    let said = ''
    try {
      const port = await new Promise((opened, failed) => {
        child.stdout.on('data', part => {
          said += part
          const found = /:(\d+)\//.exec(said)
          if (found) opened(Number(found[1]))
        })
        child.stderr.on('data', part => {
          said += part
        })
        child.on('close', code => failed(new Error(`Egret ended with ${code}: ${said}`)))
      })
      await work(new Page(this, port))
    } finally {
      child.kill()
    }
  }
}

/** The page's server, asked as the page's own scripts ask it. */
class Page {
  constructor(egret, port) {
    Object.assign(this, { egret, port, run: '' })
  }

  /** Learns which run of Egret this is, which every other question has to name. */
  async open() {
    this.run = (await this.get('/api/run')).value.run
  }

  get(path, headers) {
    return this.ask('GET', path, undefined, headers)
  }

  post(path, sent = {}, headers) {
    return this.ask('POST', path, sent, headers)
  }

  async ask(method, path, sent, headers = { 'x-egret': this.run }) {
    const body = sent === undefined || sent instanceof Uint8Array ? sent : JSON.stringify(sent)
    const answer = await this.answerTo({ method, path, headers }, body)
    const { shown, value } = readable(answer)
    const asked = sent instanceof Uint8Array ? `${sent.length} bytes` : (body ?? '')
    await this.egret.note(
      `${method} ${path}`,
      `${method} ${path}\n${asked}\n--- ${answer.status} ${answer.type}\n${shown}\n`,
    )
    return { status: answer.status, value }
  }

  answerTo({ method, path, headers }, body) {
    return new Promise((done, failed) => {
      const asking = request(
        { host: '127.0.0.1', port: this.port, method, path, headers },
        response => {
          const parts = []
          response.on('data', part => parts.push(part))
          response.on('end', () =>
            done({
              status: response.statusCode,
              type: response.headers['content-type'],
              bytes: Buffer.concat(parts),
            }),
          )
        },
      )
      asking.on('error', failed)
      asking.end(body)
    })
  }
}

const fingerprint = bytes =>
  `${bytes.length} bytes, ${createHash('sha256').update(bytes).digest('hex')}`

/** An answer as text that can be compared line by line: JSON spread out, and pictures and files by
 * their fingerprint. */
function readable({ type, bytes }) {
  if (type === 'application/json') {
    const value = JSON.parse(bytes)
    const short = (_key, part) =>
      typeof part === 'string' && part.startsWith('data:') ? fingerprint(Buffer.from(part)) : part
    return { value, shown: JSON.stringify(value, short, 2) }
  }
  if (type?.startsWith('text/csv') || type?.startsWith('text/plain')) {
    return { shown: bytes.toString() }
  }
  // The page and its scripts are free to change; that they are there is what counts.
  if (type?.startsWith('text/')) return { shown: 'there' }
  return { shown: fingerprint(bytes) }
}
