/** Finds the scanned files in a zip file. */
import { unzipSync } from 'fflate'
import { messageOf } from '../shared/errors'
import { isNotAFile } from '../shared/zip'

/** The kinds of file a scanner makes that Egret reads. */
const SCANNED_FILE = /\.(pdf|png|jpe?g)$/i

/** What the scans of one zip file may come to once unpacked. */
const MOST_UNPACKED_BYTES = 1_000_000_000

/** The scanned files in a zip file, by name, and how many of its other files are passed over. What
 * is no file is neither read nor counted. */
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
        if (isNotAFile(name)) return false
        if (!SCANNED_FILE.test(name)) {
          others++
          return false
        }
        size += originalSize
        if (size > MOST_UNPACKED_BYTES) {
          throw new Error('its scans are too large together; zip them in smaller parts')
        }
        return true
      },
    })
  } catch (error) {
    throw new Error(`the zip file could not be opened: ${messageOf(error)}`)
  }
  const scans = Object.entries(found)
    .map(([name, bytes]) => ({ name, bytes }))
    .sort((one, other) => one.name.localeCompare(other.name, undefined, { numeric: true }))
  return { scans, others }
}
