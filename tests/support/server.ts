/** Egret as it is open in a browser on this computer: the requests its page makes, sent to its real
 * server. How the page looks is not tested here. */
import assert from 'node:assert/strict'
import type { Server } from 'node:http'
import type { TestContext } from 'node:test'
import type { NameReader } from '../../src/names/reader'
import type { PageReport } from '../../src/scan/read-scan'
import { serve } from '../../src/web/server'
import { sampleData } from './data'

interface Refusal {
  status: number
  /** Why, as the page shows it. */
  error: string
}

export interface OpenEgret {
  /** Its data folder, which holds the sample quiz. */
  data: string
  /** Where its page is, with a slash at the end. */
  address: string
  server: Server
  /** The name of this run of Egret, which everything its page asks for must give. */
  run: string
  /** Asks for what is at an address, or sends an object or the bytes of a file there, as the page's
   * scripts do. */
  ask(path: string, sent?: object): Promise<Response>
  /** What is at an address. The test fails if it is refused. */
  get<Answer>(path: string): Promise<Answer>
  /** Sends something, and gives the answer. The test fails if it is refused. */
  post<Answer>(path: string, sent: object): Promise<Answer>
  /** How it was refused that something was asked for, or sent. */
  refusal(path: string, sent?: object): Promise<Refusal>
  /** The address of a file as a link on the page has it, which gives the run in its own way. */
  link(path: string, more?: Record<string, string>): string
}

/** Starts Egret's server on a fresh folder with the sample quiz, and closes it when the test ends.
 * `loadReader` stands in for loading what reads names. */
export async function openEgret(
  t: TestContext,
  loadReader?: () => Promise<NameReader>,
): Promise<OpenEgret> {
  const data = await sampleData()
  const { server, link: address } = await serve(data, 0, loadReader)
  t.after(() => server.close())
  // The first answer tells the page which run of Egret it was opened on.
  const { run } = (await (await fetch(`${address}api/run`)).json()) as { run: string }
  const ask = (path: string, sent?: object) => {
    const headers = { 'x-egret': run }
    const body = sent instanceof Uint8Array ? sent : JSON.stringify(sent)
    return fetch(`${address}${path}`, sent ? { method: 'POST', headers, body } : { headers })
  }
  const given = async <Answer>(path: string, sent?: object) => {
    const response = await ask(path, sent)
    const text = await response.text()
    assert.equal(response.status, 200, `${path}: ${text}`)
    return JSON.parse(text) as Answer
  }
  return {
    data,
    address,
    server,
    run,
    ask,
    get: given,
    post: given,
    refusal: async (path, sent) => {
      const response = await ask(path, sent)
      return { status: response.status, ...((await response.json()) as { error: string }) }
    },
    link: (path, more = {}) => `${address}${path}?${new URLSearchParams({ run, ...more })}`,
  }
}

/** Sends a scanned file, and gives what the page is told of each of its pages. */
export const sendScan = (
  { post }: OpenEgret,
  name: string,
  file: Uint8Array,
): Promise<PageReport[]> => post(`api/scans?name=${encodeURIComponent(name)}`, file)
