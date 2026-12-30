/** A printing as its own screen in Egret's page shows it. */
import type { TestContext } from 'node:test'
import type { NameReader } from '../../src/names/reader'
import type { PrintingForScreen } from '../../src/web/printing-for-screen'
import { print } from './printings'
import { readPrinted } from './scans'
import { openEgret, type OpenEgret } from './server'

export const showPrinting = ({ get }: OpenEgret, code: string): Promise<PrintingForScreen> =>
  get(`api/printings/${code}`)

/** What the instructor says of a paper, as a screen sends it: with the fingerprint of the printing
 * as the screen last read it. */
export const said = async (egret: OpenEgret, code: string, change: object): Promise<object> => ({
  ...change,
  fingerprint: (await showPrinting(egret, code)).fingerprint,
})

/** Egret with two papers of the sample quiz scanned, nothing written on them. The right answers of
 * both are 3, 8 and 4, the second choice and True. */
export async function openScannedPapers(t: TestContext, loadReader?: () => Promise<NameReader>) {
  const egret = await openEgret(t, loadReader)
  // Limit 9, step 4 and dividend 21, on each paper.
  const { code } = await print(egret.data, { copies: 2, draws: [0, 2, 4, 0, 2, 4] })
  await readPrinted(egret.data, code)
  return {
    egret,
    data: egret.data,
    code,
    shown: () => showPrinting(egret, code),
    /** Says something of a paper, and gives the printing as it then is. */
    say: async (paper: number, change: object) =>
      egret.post<PrintingForScreen>(
        `api/printings/${code}/papers/${paper}`,
        await said(egret, code, change),
      ),
    /** Says something of a paper that is not taken. */
    sayInVain: async (paper: number, change: object) =>
      egret.refusal(`api/printings/${code}/papers/${paper}`, await said(egret, code, change)),
  }
}
