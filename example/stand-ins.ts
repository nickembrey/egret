/** What Egret takes from Node and from its canvas package, as a browser has it. The example's build
 * puts this file in their place, so the program itself is the one an instructor runs. */
import { sha256 } from '@noble/hashes/sha2.js'
import { Buffer } from 'buffer'
import { zlibSync } from 'fflate'
import { fs } from 'memfs'

// node:fs and node:fs/promises: a folder in this tab's memory.
export const { readFileSync } = fs
export const {
  appendFile,
  link,
  lstat,
  mkdir,
  readFile,
  readdir,
  realpath,
  rename,
  rmdir,
  unlink,
  writeFile,
} = fs.promises

// node:crypto
export function createHash(_algorithm: 'sha256') {
  const hash = sha256.create()
  const made = {
    update(data: string | Uint8Array) {
      hash.update(typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data))
      return made
    },
    digest: (_encoding: 'hex') => Buffer.from(hash.digest()).toString('hex'),
  }
  return made
}
export const randomBytes = (count: number) =>
  Buffer.from(crypto.getRandomValues(new Uint8Array(count)))
/** A whole number below `limit`, each as likely as the others. */
export function randomInt(limit: number): number {
  const range = Math.floor(2 ** 32 / limit) * limit
  for (;;) {
    const [drawn] = crypto.getRandomValues(new Uint32Array(1))
    if (drawn! < range) return drawn! % limit
  }
}

// node:os and node:module. A package's own files are served, and kept in memory, under /packages.
export const homedir = () => '/home'
export const PACKAGES = '/packages'
export const createRequire = () => ({ resolve: (file: string) => `${PACKAGES}/${file}` })
// node:http: a page answers no other computer.
export const createServer = () => {
  throw new Error('the example does not serve its page')
}

// @napi-rs/canvas
export function createCanvas(width: number, height: number) {
  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  return Object.assign(canvas, {
    getContext: () => context,
    toBuffer: () => png(context.getImageData(0, 0, width, height)),
  })
}
export const loadImage = (file: Uint8Array) => createImageBitmap(new Blob([new Uint8Array(file)]))

const REMAINDERS = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
  return value
})
/** A picture as a PNG file. A canvas gives its own only later, and Egret asks for it at once. */
function png({ width, height, data }: ImageData): Buffer {
  const rows = new Uint8Array(height * (width * 4 + 1))
  for (let row = 0; row < height; row++) {
    rows.set(data.subarray(row * width * 4, (row + 1) * width * 4), row * (width * 4 + 1) + 1)
  }
  const chunk = (type: string, content: Uint8Array) => {
    const bytes = Buffer.alloc(12 + content.length)
    bytes.writeUInt32BE(content.length, 0)
    bytes.write(type, 4, 'latin1')
    bytes.set(content, 8)
    let check = 0xffffffff
    for (const byte of bytes.subarray(4, 8 + content.length)) {
      check = REMAINDERS[(check ^ byte) & 255]! ^ (check >>> 8)
    }
    bytes.writeUInt32BE((check ^ 0xffffffff) >>> 0, 8 + content.length)
    return bytes
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head.set([8, 6, 0, 0, 0], 8)
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head),
    chunk('IDAT', zlibSync(rows)),
    chunk('IEND', new Uint8Array()),
  ])
}
