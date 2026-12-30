/** Grades of a printing's papers, and readings written into its results by hand. */
import { type PaperGrade, gradePrinting } from '../../src/grades/grade-paper'
import { gradesFile } from '../../src/grades/grades-file'
import { changeResults, recordOf } from '../../src/grades/results'
import type { Reading } from '../../src/scan/reading'

/** One paper as it is graded, the first when none is named. */
export async function gradeOf(data: string, code: string, paper = 1): Promise<PaperGrade> {
  return (await gradePrinting(data, code)).papers[paper - 1]!
}

/** What became of each answer of a paper: right, wrong, still to check, and so on. */
export async function statuses(
  data: string,
  code: string,
  paper = 1,
): Promise<Record<string, string>> {
  const { answers } = await gradeOf(data, code, paper)
  return Object.fromEntries(answers.map(answer => [answer.key, answer.status]))
}

/** The lines of the grades file: the names of its columns, then the papers. */
export async function gradesLines(data: string, code: string): Promise<string[]> {
  return gradesFile((await gradePrinting(data, code)).papers).split('\n')
}

/** Puts readings in place of what was read on a paper. */
export const setReadings = (
  data: string,
  code: string,
  readings: Record<string, Reading>,
  paper = 1,
): Promise<void> =>
  changeResults(data, code, results => {
    for (const [key, reading] of Object.entries(readings)) {
      recordOf(results, paper).answers[key] = { reading }
    }
    return { events: [], value: undefined }
  })

/** What one cell's networks made of it: the chance each digit named has, and none for the rest. */
export const chances = (...seen: Array<[digit: number, chance: number]>): number[] => {
  const each = Array.from({ length: 10 }, () => 0)
  for (const [digit, chance] of seen) each[digit] = chance
  return each
}
