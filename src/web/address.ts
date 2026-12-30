/** Finds the function that answers a request, by its method and its address. */
import { PRINTING_CODE } from '../printing/record'
import type { PageAnswer } from './http'
import type { Asked } from './asked'

/** What Egret answers, each function by `METHOD /address`. A part of an address that starts with a
 * colon stands for something, and is given to the function by that name. `*` at the end stands for
 * any parts that follow. */
export type Routes = Record<string, (asked: Asked) => PageAnswer | Promise<PageAnswer>>

/** What a named part may be. An address with anything else there is not found. */
const PARTS: Record<string, RegExp> = {
  code: PRINTING_CODE,
  number: /^[1-9]\d{0,2}$/,
  quiz: /^(?!\.)[^/\\]+$/,
}

export interface Found {
  answer: Routes[string]
  parts: Record<string, string>
  rest: string[]
}

export function findRoute(routes: Routes, method: string, pathname: string): Found | null {
  const given = partsOf(pathname).map(decodeURIComponent)
  for (const [route, answer] of Object.entries(routes)) {
    const [wantedMethod, address] = route.split(' ') as [string, string]
    const found = wantedMethod === method ? match(partsOf(address), given) : null
    if (found) return { answer, ...found }
  }
  return null
}

const partsOf = (address: string) => address.split('/').filter(Boolean)

function match(wanted: string[], given: string[]): Omit<Found, 'answer'> | null {
  const open = wanted.at(-1) === '*'
  const fixed = open ? wanted.slice(0, -1) : wanted
  if (open ? given.length < fixed.length : given.length !== fixed.length) return null

  const parts: Record<string, string> = {}
  for (const [index, part] of fixed.entries()) {
    const value = given[index]!
    if (!part.startsWith(':')) {
      if (part !== value) return null
      continue
    }
    const name = part.slice(1)
    if (PARTS[name] && !PARTS[name].test(value)) return null
    parts[name] = value
  }
  return { parts, rest: given.slice(fixed.length) }
}
