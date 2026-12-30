/** Finds the student that a name read from a paper is most likely of. */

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
function nameWords(name: string): string[] {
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
 * none away from "Ana Maria Diaz". Every choice of the words is tried, each made of a smaller
 * choice with one more word after it. */
function lettersOff(read: string[], name: string): number {
  const words = wordsToTry(name)
  // A choice of words is a number with a bit for each word. Its row says how many letters are off
  // when its words stand for the first 0, 1, 2… letters read.
  const rows = Array.from({ length: 1 << words.length }, () =>
    Array<number>(read.length + 1).fill(Infinity),
  )
  rows[0] = [...read.keys(), read.length]
  for (const choice of rows.keys()) {
    for (const [at, word] of words.entries()) {
      const longer = choice | (1 << at)
      if (longer === choice) continue
      const row = rowWithWord(rows[choice]!, word, read)
      rows[longer] = rows[longer]!.map((least, count) => Math.min(least, row[count]!))
    }
  }
  return Math.min(...rows.slice(1).map(row => row.at(-1)!))
}

/** A student's words, as letters. A line of more than ten words is no name: what is past the ninth
 * is taken as one word, so that the time stays small. */
function wordsToTry(name: string): string[][] {
  const words = nameWords(name)
  const kept = words.length > 10 ? [...words.slice(0, 9), words.slice(9).join('')] : words
  return kept.map(word => [...word])
}

/** The row of some words once one more is put after them, a letter at a time: the usual way to
 * count the letters by which two texts differ. */
function rowWithWord(row: number[], word: string[], read: string[]): number[] {
  let before = row
  for (const letter of word) {
    const after = [before[0]! + 1]
    for (const [place, written] of read.entries()) {
      const same = before[place]! + (written === letter ? 0 : 1)
      const missing = before[place + 1]! + 1
      const tooMany = after[place]! + 1
      after.push(Math.min(same, missing, tooMany))
    }
    before = after
  }
  return before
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
export function matchStudent(text: string, roster: readonly string[]): string | null {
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
