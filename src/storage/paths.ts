/** The name of everything Egret keeps in the data folder, said once. A place is given as its
 * folders and its name below the data folder: joined with it to read, and handed to `safePath` to
 * write. */

/** The outline of the course, and the students, a line each. */
export const COURSE = 'course.json'
export const ROSTER = 'roster.txt'
/** Says that only a later Egret can read this folder, when that is so. */
export const FOLDER_VERSION = 'folder.json'
/** What was taken out of the course, each time in a folder of its own. */
export const REMOVED = 'Removed'

/** The three files of a quiz: its text, the values its papers draw, and its title. A quiz may lack
 * the last two. */
export const QUIZ_FILES = {
  lesson: 'lesson.md',
  values: 'written-quiz-values.json',
  meta: 'meta.json',
} as const

/** The quizzes, and the printings, each in a folder of its own. */
export const QUIZZES = 'quizzes'
export const PRINTINGS = 'printings'

export const quizPath = (slug: string, ...inside: string[]) => [QUIZZES, slug, ...inside]
/** The files of the course's classes. */
export const coursePath = (...inside: string[]) => ['course', ...inside]
/** A scanned file as it was sent. */
export const scanPath = (name: string) => ['scans', name]

/** What a printing's folder holds: its record, the papers to print, what was learned about them
 * since, and everything that happened to it. */
export const PRINTING_FILES = {
  record: 'printing.json',
  papers: 'papers.pdf',
  results: 'results.json',
  history: 'history.jsonl',
} as const

export const printingPath = (code: string, ...inside: string[]) => [PRINTINGS, code, ...inside]
/** A quiz as it was when the printing was made. */
export const printedQuizPath = (code: string, slug: string, ...inside: string[]) =>
  printingPath(code, 'sources', slug, ...inside)
/** A picture of one box of a paper, cut from its scan. */
export const picturePath = (code: string, paper: number, picture: string) =>
  printingPath(code, 'crops', String(paper), picture)

/** The file a question's picture is kept in. Each character other than a small letter, a digit, a
 * dot or a dash is written as its number between tildes, so two keys never share a file, on a disk
 * that does not tell capitals from small letters either. */
export const cropName = (key: string) =>
  `q-${[...key].map(character => (/[a-z0-9.-]/.test(character) ? character : `~${character.codePointAt(0)!.toString(16)}~`)).join('')}.png`

/** The file the name box's picture is kept in, as last scanned, for the instructor to look at. The
 * name reader does not read it: it reads the name box from the kept scan the paper's record names
 * (`nameBoxPictures`). */
export const NAME_CROP = 'name.png'
