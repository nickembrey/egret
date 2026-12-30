/** Which student a name that was read may be. */
import { matchStudent } from './match-name'
import { papersWithoutName } from './name-boxes'
import { loadRoster } from './roster'

/** What was read of a name, and the student it is taken to be, if any. */
interface NameSuggestion {
  text: string
  match: string | null
}

/** For a printing's page: what to offer for each paper that has no name yet,
 * by paper number, how many name boxes are still unread (`waiting`), how many
 * were read and hold nothing readable (`empty`), and how many papers have
 * some page scanned but not the one with the name box (`unscanned`). The student
 * a reading fits is worked out from today's list each time, so a list
 * made or corrected later counts at once. A suggestion is never a name. */
export async function nameSuggestions(
  data: string,
  code: string,
): Promise<{
  names: Record<string, NameSuggestion>
  waiting: number
  empty: number
  unscanned: number
}> {
  const roster = await loadRoster(data)
  const { papers, unscanned } = await papersWithoutName(data, [code])
  return {
    names: Object.fromEntries(
      papers.flatMap(({ paper, guess }) =>
        guess?.text
          ? [[String(paper), { text: guess.text, match: matchStudent(guess.text, roster) }]]
          : [],
      ),
    ),
    waiting: papers.filter(paper => !paper.guess).length,
    empty: papers.filter(paper => paper.guess?.text === '').length,
    unscanned: unscanned.length,
  }
}
