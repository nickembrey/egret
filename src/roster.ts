/** Apostrophes of every kind, and the accents typed in their place: they part nothing. A full stop parts words, as
 * any other punctuation does: A.L. is two initials. */
const APOSTROPHES = /['’‘ʼʻʹ′`´]/g

/** A name as it is compared: its words in the order given name, family name, without capitals, punctuation or the
 * accents of Latin letters. "O'Connor, Renée" gives renee, oconnor.
 * - Apostrophes go first, as typed, before anything can turn one into a space.
 * - The text is brought to Unicode's plain forms, so a comma or a letter in a wide or other form is the one it stands for.
 * - Capitals go by way of the small form and then the capital one, so ß and its capital ẞ are ss as SS is, and the
 *   dotless ı is i as I is.
 * - Only a Latin letter loses its marks: in other scripts a mark makes another letter, as the voicing mark does in kana. */
export function nameWords(name: string): string[] {
  const plain = name.replace(APOSTROPHES, '').normalize('NFKC'), comma = plain.indexOf(',')
  const ordered = comma < 0 ? plain : `${plain.slice(comma + 1)} ${plain.slice(0, comma)}`
  return ordered.toLowerCase().toUpperCase().toLowerCase().normalize('NFKD').replace(/(\p{Script=Latin})\p{M}+/gu, '$1').normalize('NFC')
    .replace(APOSTROPHES, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean)
}

export interface RosterMatch { match: string | null; score: number }

/** The roster name that what was read is: score 1 with the name, or 0 with none. A name is offered
 * only when the reading has exactly that student's words, every one and no other, in any order, capitals, accents
 * and punctuation aside. Nothing is allowed for a misread letter or for words run together: such a reading offers
 * nobody, and the instructor is shown the text that was read either way.
 *
 * Every line of the roster is a student, and two lines that differ at all, by an accent, a capital or a space even,
 * are two; only the very same line twice is one. When the words are those of more than one student, the one whose
 * line is the reading letter for letter is offered, or failing that the one whose words come in the order read
 * (family name first counting as written with a comma); if that does not single one out, nobody is offered. */
export function matchRoster(text: string, roster: readonly string[]): RosterMatch {
  const read = nameWords(text), words = (name: string[]) => [...name].sort().join(' ')
  if (!read.length) return { match: null, score: 0 }
  const students = [...new Set(roster)].filter(line => nameWords(line).length)
  const same = students.filter(line => words(nameWords(line)) === words(read))
  const only = (some: string[]) => some.length === 1 ? { match: some[0]!, score: 1 } : null
  return only(same)
    ?? only(same.filter(line => line.normalize('NFC') === text.normalize('NFC')))
    ?? only(same.filter(line => nameWords(line).join(' ') === read.join(' ')))
    ?? { match: null, score: 0 }
}
