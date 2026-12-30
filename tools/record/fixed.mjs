/** Loaded before Egret with `node --import`, this takes chance and the clock out of a run, so that
 * two runs of the same work come out the same. EGRET_SEED says which chance, and EGRET_NOW what
 * time it is. */
import crypto from 'node:crypto'
import { syncBuiltinESMExports } from 'node:module'
import { dice } from './dice.mjs'

const roll = dice(Number(process.env.EGRET_SEED ?? 1))
crypto.randomInt = most => roll(most)
crypto.randomBytes = size => Buffer.from(Array.from({ length: size }, () => roll(256)))
syncBuiltinESMExports()

const now = Date.parse(process.env.EGRET_NOW ?? '2026-01-15T10:00:00Z')
globalThis.Date = class extends Date {
  constructor(...given) {
    super(...(given.length ? given : [now]))
  }

  static now() {
    return now
  }
}
