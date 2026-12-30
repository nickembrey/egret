import { basename } from 'node:path'
import { unzipSync } from 'fflate'

/** The kinds of file a scanner makes that Egret reads. */
const SCAN = /\.(pdf|png|jpe?g)$/i
/** What the scans of one zip file may come to once unpacked. */
const MOST = 1_000_000_000

/** The scanned files in a zip file, by name, and how many of its other files are passed over. What
 * a computer adds of its own, such as the `__MACOSX` folder of a Mac, is neither read nor counted.
 */
export function scansIn(zip: Uint8Array): {
  scans: { name: string; bytes: Uint8Array }[]
  others: number
} {
  let others = 0
  let size = 0
  let found: Record<string, Uint8Array>
  try {
    found = unzipSync(zip, {
      filter: ({ name, originalSize }) => {
        if (name.endsWith('/') || name.startsWith('__MACOSX/') || basename(name).startsWith('.')) {
          return false
        }
        if (!SCAN.test(name)) {
          others++
          return false
        }
        size += originalSize
        if (size > MOST) {
          throw new Error('its scans are too large together; zip them in smaller parts')
        }
        return true
      },
    })
  } catch (error) {
    throw new Error(
      `the zip file could not be opened: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
  const scans = Object.entries(found)
    .map(([name, bytes]) => ({ name, bytes }))
    .sort((one, other) => one.name.localeCompare(other.name, undefined, { numeric: true }))
  return { scans, others }
}
