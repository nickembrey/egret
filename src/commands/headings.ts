import { type Choice, examParts } from '../quiz/exam-choices'
import type { QuizSource } from '../quiz/quiz'
import { drawValues, materialize } from '../quiz/values'
import { plural } from '../shared/wording'

/** What an exam can choose of a quiz, one line each with its number, a title of more lines run into
 * one, a heading that stands under another set in below it. A value that each paper draws for
 * itself stays as the quiz writes it. Questions no exam can take are said. */
export function headingLines(source: QuizSource): string[] {
  const { opening, choices, loose } = examParts(
    materialize(
      source,
      drawValues(source, () => 0),
    ),
    {},
  )
  const level = (choice: Choice): number =>
    choice.within === null ? 0 : 1 + level(choices[choice.within]!)
  return [
    ...choices.map(
      (choice, index) =>
        `${index + 1}\t${'  '.repeat(level(choice))}${choice.title.replace(/\s+/g, ' ').trim()}\t${choice.questions} ${plural(choice.questions, 'question', 'questions')}`,
    ),
    ...(opening.length
      ? ["An exam that takes any of these also carries the quiz's opening text."]
      : []),
    ...(loose
      ? [
          `${loose} ${plural(loose, 'question stands', 'questions stand')} before the quiz's first heading, under none: no exam takes ${plural(loose, 'it', 'them')}.`,
        ]
      : []),
  ]
}
