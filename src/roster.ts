import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { refuse } from './asked'
import { put } from './folder'

/** Apostrophes of every kind, and the accents typed in their place: they part nothing. A full stop
 * parts words, as any other punctuation does: A.L. is two initials. */
const APOSTROPHES = /['’‘ʼʻʹ′`´]/g

/** A name as it is compared: its words in the order given name, family name, without capitals,
 * punctuation or the accents of Latin letters. "O'Connor, Renée" gives renee, oconnor.
 * - Apostrophes go first, as typed, before anything can turn one into a space.
 * - The text is brought to Unicode's plain forms, so a comma or a letter in a wide or other form is
 *   the one it stands for.
 * - Capitals go by way of the small form and then the capital one, so ß and its capital ẞ are ss as
 *   SS is, and the dotless ı is i as I is.
 * - Only a Latin letter loses its marks: in other scripts a mark makes another letter, as the
 *   voicing mark does in kana. */
export function nameWords(name: string): string[] {
  const plain = name.replace(APOSTROPHES, '').normalize('NFKC')
  const comma = plain.indexOf(',')
  const ordered = comma < 0 ? plain : `${plain.slice(comma + 1)} ${plain.slice(0, comma)}`
  return ordered
    .toLowerCase()
    .toUpperCase()
    .toLowerCase()
    .normalize('NFKD')
    .replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
    .normalize('NFC')
    .replace(APOSTROPHES, '')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
}

/** The fewest letters wrong, missing or too many when `read` is taken as some of a student's words,
 * in any order and run together: words the student left out count for nothing, so "Ana Diaz" is
 * none away from "Ana Maria Diaz". */
function lettersOff(read: string[], name: string): number {
  // A line of more than ten words is no name; what is past the tenth is taken as one word, so that
  // the time stays small.
  const all = nameWords(name)
  const words = [...all.slice(0, 9), ...(all.length > 9 ? [all.slice(9).join('')] : [])].map(
    word => [...word],
  )
  // For each choice of words, the fewest letters off when they are laid over the first 0, 1, 2…
  // letters read.
  const over: number[][] = Array.from({ length: 1 << words.length }, () =>
    read.map(() => Infinity).concat(Infinity),
  )
  over[0] = [...read.map((_, at) => at), read.length]
  for (let used = 0; used < over.length; used++) {
    for (const [at, word] of words.entries()) {
      if (used & (1 << at)) continue
      let row = over[used]!
      for (const letter of word) {
        const next = [row[0]! + 1]
        for (const [place, one] of read.entries()) {
          next.push(
            Math.min(next[place]! + 1, row[place + 1]! + 1, row[place]! + (one === letter ? 0 : 1)),
          )
        }
        row = next
      }
      over[used | (1 << at)] = over[used | (1 << at)]!.map((least, place) =>
        Math.min(least, row[place]!),
      )
    }
  }
  return Math.min(...over.slice(1).map(row => row[read.length]!))
}

/** The student on the list that a name read from a paper is taken to be, or null when no one
 * student fits it. The instructor is shown the name as written and as read beside the student, and
 * sets the name.
 *
 * A reading with exactly a student's words, in any order, capitals, accents and punctuation aside,
 * is that student. Every line of the list is a student, and two lines that differ at all are two;
 * only the very same line twice is one. When the words are those of more than one student, it is
 * the one whose line is the reading letter for letter, or failing that the one whose words come in
 * the order read (family name first counting as written with a comma).
 *
 * Otherwise it is the student fewest letters away, as `lettersOff` counts them, when that is at
 * most two for every five letters read and every other student is further away. With a lower limit,
 * handwriting that is read badly is often nobody's; with a higher one, a name that is not on the
 * list is often somebody's. */
export function matchRoster(text: string, roster: readonly string[]): string | null {
  const read = nameWords(text)
  const words = (name: string[]) => [...name].sort().join(' ')
  if (!read.length) return null
  const students = [...new Set(roster)].filter(line => nameWords(line).length)
  const same = students.filter(line => words(nameWords(line)) === words(read))
  const only = (some: string[]) => (some.length === 1 ? some[0]! : null)
  if (same.length) {
    return (
      only(same) ??
      only(same.filter(line => line.normalize('NFC') === text.normalize('NFC'))) ??
      only(same.filter(line => nameWords(line).join(' ') === read.join(' ')))
    )
  }
  const letters = [...read.join('')]
  const off = students.map(line => lettersOff(letters, line))
  const least = Math.min(...off)
  return least <= (letters.length * 2) / 5
    ? only(students.filter((_, at) => off[at] === least))
    : null
}

/** The list of students as it is in the data folder: `roster.txt`, a student on each line. Empty
 * when there is none. */
const listed = (data: string) =>
  readFile(join(data, 'roster.txt'), 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return ''
    throw error
  })
const studentsIn = (text: string) =>
  text
    .split('\n')
    .map(line => line.replace(/\r$/, ''))
    .filter(line => line.trim())

/** Each student as written: only the end of the line is taken off. */
export const loadRoster = async (data: string): Promise<string[]> => studentsIn(await listed(data))

/** The list as its screen shows it, with the `state` that stands for it. */
export async function rosterView(data: string): Promise<{ students: string[]; state: string }> {
  const text = await listed(data)
  return { students: studentsIn(text), state: createHash('sha256').update(text).digest('hex') }
}

/** Saves the whole list, as a screen that read it in `state` changed it. */
export async function saveRoster(data: string, state: unknown, students: unknown): Promise<void> {
  if (!Array.isArray(students) || !students.every(name => typeof name === 'string')) {
    return refuse('send the students, each as text')
  }
  if (students.length > 5_000) refuse('a list has at most 5000 students')
  // A space of any kind, as between the columns of a pasted table, is one space.
  const names = (students as string[]).map(name => name.replace(/\s+/g, ' ').trim()).filter(Boolean)
  const long = names.find(name => name.length > 200)
  if (long) refuse(`a name is at most 200 characters; this is longer: ${long.slice(0, 60)}…`)
  if (state !== (await rosterView(data)).state) {
    refuse(
      'the list of students was changed elsewhere since this screen was read; nothing was saved',
      409,
    )
  }
  await put(data, names.map(name => `${name}\n`).join(''), 'roster.txt')
}
