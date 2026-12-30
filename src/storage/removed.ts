/** Things taken out of the course are moved aside, never deleted. */
import { rename } from 'node:fs/promises'
import { unusedName, fileNameFrom, safePath, exists } from './data-folder'
import { COURSE, REMOVED } from './paths'

/** Moves things of the data folder into a new folder in its "Removed" folder, named by the time and
 * what they were. Every place is looked at before anything is moved; `then` runs between the two,
 * and may put the outline as it was there as `course.json`. What is no longer there is passed over.
 */
export async function moveToRemoved(
  data: string,
  what: string,
  moved: string[][],
  then: (folder: string) => Promise<void> = async () => undefined,
  now = new Date(),
): Promise<string> {
  const two = (value: number) => String(value).padStart(2, '0')
  const stamp = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}.${two(now.getMinutes())}.${two(now.getSeconds())}`
  const folder = await unusedName(data, [REMOVED], `${stamp} ${fileNameFrom(what, 'removed')}`)
  const moves: [string, string][] = []
  const taken = new Set<string>([COURSE])
  for (const parts of moved) {
    if (!(await exists(data, ...parts))) continue
    const from = await safePath(data, ...parts)
    const last = parts.at(-1)!
    let name = last
    for (let count = 2; taken.has(name.toLowerCase()); count++) name = `${count} ${last}`
    taken.add(name.toLowerCase())
    moves.push([from, await safePath(data, REMOVED, folder, name)])
  }
  await then(folder)
  for (const [from, to] of moves) await rename(from, to)
  return folder
}
