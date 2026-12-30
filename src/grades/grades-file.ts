/** The grades of a printing as a file for a spreadsheet. */
import type { PaperGrade } from './grade-paper'

const csvCell = (value: string | number) =>
  /[",\r\n]/.test(String(value)) ? `"${String(value).replaceAll('"', '""')}"` : String(value)

/** One row per scanned paper: its code, the name the instructor set, the total,
 * and each answer's points. An answer on an unscanned page, or one whose
 * reading waits to be checked, has no points yet, and such a paper has no
 * total: a part total in a gradebook would pass for the grade.
 * The row says how many answers are not yet graded and which of
 * the paper's pages are not scanned, a page without questions too. */
export function gradesFile(papers: PaperGrade[]): string {
  const keys = papers[0]?.answers.map(answer => answer.key) ?? []
  // A question's column is headed by its id after `q.`, so that no question's column can be taken
  // for one of the first five.
  const rows = [
    [
      'paper',
      'name',
      'earned',
      'possible',
      'not yet graded',
      'pages not scanned',
      ...keys.map(key => `q.${key}`),
    ],
  ]
  for (const paper of papers.filter(candidate => candidate.scanned)) {
    rows.push([
      paper.label,
      paper.name,
      paper.open ? '' : String(paper.earned),
      String(paper.possible),
      String(paper.open),
      paper.unscanned.join(' '),
      ...paper.answers.map(answer => (answer.earned === null ? '' : String(answer.earned))),
    ])
  }
  return rows.map(row => row.map(csvCell).join(',')).join('\n') + '\n'
}
