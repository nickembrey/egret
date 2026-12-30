/** The list of students, as the instructor keeps it. */
import { join } from 'node:path'
import { refuse } from '../shared/errors'
import { fingerprintOf } from '../shared/fingerprint'
import { writeWhole, readIfThere } from '../storage/data-folder'
import { ROSTER } from '../storage/paths'

/** The list of students as it is in the data folder: `roster.txt`, a student on each line. Empty
 * when there is none. */
const rosterText = async (data: string) => (await readIfThere(join(data, ROSTER))) ?? ''

const studentsIn = (text: string) =>
  text
    .split('\n')
    .map(line => line.replace(/\r$/, ''))
    .filter(line => line.trim())

/** Each student as written: only the end of the line is taken off. */
export const loadRoster = async (data: string): Promise<string[]> =>
  studentsIn(await rosterText(data))

/** The list as its screen shows it, with its fingerprint. */
export interface RosterForScreen {
  students: string[]
  fingerprint: string
}

export async function rosterForScreen(data: string): Promise<RosterForScreen> {
  const text = await rosterText(data)
  return { students: studentsIn(text), fingerprint: fingerprintOf(text) }
}

/** Saves the whole list, as a screen changed it. `fingerprint` is of the list that screen read. */
export async function saveRoster(
  data: string,
  fingerprint: unknown,
  students: unknown,
): Promise<void> {
  if (!Array.isArray(students) || !students.every(name => typeof name === 'string')) {
    return refuse('send the students, each as text')
  }
  if (students.length > 5_000) refuse('a list has at most 5000 students')
  // A space of any kind, as between the columns of a pasted table, is one space.
  const names = (students as string[]).map(name => name.replace(/\s+/g, ' ').trim()).filter(Boolean)
  const long = names.find(name => name.length > 200)
  if (long) refuse(`a name is at most 200 characters; this is longer: ${long.slice(0, 60)}…`)
  if (fingerprint !== (await rosterForScreen(data)).fingerprint) {
    refuse(
      'the list of students was changed elsewhere since this screen was read; nothing was saved',
      409,
    )
  }
  await writeWhole(data, names.map(name => `${name}\n`).join(''), ROSTER)
}
