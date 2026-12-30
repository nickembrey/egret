/** What a request asks, and the checks of what it sends. */
import type { NameReader } from '../names/reader'
import { refuse } from '../shared/errors'
import type { Updater } from '../update/updater'
import type { PageRequest } from './http'

/** What this run of Egret answers with. */
export interface Running {
  data: string
  page: Buffer
  /** The name of this run, which a page has to know. */
  run: string
  /** Stands in for the name reader in the tests and in the example. */
  loadReader?: () => Promise<NameReader>
  updating?: Updating
}

/** The updater, and what puts another version in this one's place. Without them, this Egret offers
 * no updates. */
export interface Updating {
  updater: Updater
  leave: (id: string) => void
}

/** A request, as the function that answers it is given it: with the parts that its address names,
 * and those that follow them. */
export interface Asked extends Running {
  request: PageRequest
  url: URL
  parts: Record<string, string>
  rest: string[]
}

/** What the address says after its question mark. */
export const inQuery = ({ url }: Asked, name: string): string =>
  url.searchParams.get(name) ?? refuse(`say the ${name}`)

/** The object a request sends. */
export async function sentObject({ request }: Asked): Promise<Record<string, unknown>> {
  const sent: unknown = JSON.parse((await request.body(5_000_000)).toString('utf8') || '{}')
  if (typeof sent !== 'object' || sent === null || Array.isArray(sent)) {
    return refuse('send an object')
  }
  return sent as Record<string, unknown>
}

/** The object a request sends, which may say only what is known here. */
export async function sentOnly(asked: Asked, ...known: string[]): Promise<Record<string, unknown>> {
  const sent = await sentObject(asked)
  if (Object.keys(sent).some(key => !known.includes(key))) {
    refuse('that request says more than Egret takes')
  }
  return sent
}

export const textOfAtMost = (most: number, value: unknown, what: string): string =>
  typeof value === 'string' && value.length <= most
    ? value
    : refuse(`${what} is text of at most ${most} characters`)
