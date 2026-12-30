/** Papers whose grading is then changed. */
import { type HistoryLine, historyOf, print } from './printings'
import { sampleData } from './data'
import { setReadings } from './grading'
import { readPrinted } from './scans'

const read = (text: string) => ({ state: 'read' as const, text, confidence: 1 })

/** Two scanned papers of the sample. The first has limit 9, step 4 and dividend 21, and answers
 * four of the five questions, each rightly: it has 7 points of 10. The second has limit 9, step 2
 * and dividend 17, and answers none. */
export async function answeredPapers() {
  const data = await sampleData()
  const { code } = await print(data, { copies: 2, draws: [0, 2, 4, 0, 0, 0] })
  await readPrinted(data, code)
  await setReadings(data, code, {
    division: read('4'),
    'loop-count': read('3'),
    keyword: read('1'),
    'while-zero': read('0'),
  })
  return { data, code }
}

interface GradingLine extends HistoryLine {
  quiz?: string
}

/** The lines of a printing's history that each hold a change of its grading. */
export async function gradingChanges(data: string, code: string): Promise<GradingLine[]> {
  return (await historyOf(data, code)).filter(line => line.event === 'grading-changed')
}
