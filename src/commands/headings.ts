/** The `headings` command: lists what an exam can take from a quiz. */
import { resolve } from 'node:path'
import { type Choice, examParts } from '../quiz/exam-choices'
import { loadQuiz } from '../quiz/files'
import type { QuizSource } from '../quiz/quiz'
import { materializeSmallest } from '../quiz/values'
import { plural } from '../shared/wording'
import { quizPath } from '../storage/paths'
import type { Command } from './command'

export const headingsCommand: Command = {
  name: 'headings',
  usage: 'headings <quiz>',
  help: '  node dist/egret.mjs headings <quiz>             list what an exam can choose of a quiz, each with its number',
  accepts: ({ words }) => words.length === 1,
  async run({ data, words: [slug] }) {
    const quiz = await loadQuiz(resolve(data, ...quizPath(slug!)), slug!)
    for (const line of headingLines(quiz)) console.log(line)
  },
}

/** What an exam can choose of a quiz, one line each with its number, a title of more lines run into
 * one, a heading that stands under another set in below it. A value that each paper draws for
 * itself stays as the quiz writes it. Questions no exam can take are said. */
export function headingLines(source: QuizSource): string[] {
  const { opening, choices, loose } = examParts(materializeSmallest(source), {})
  const depth = (choice: Choice): number =>
    choice.within === null ? 0 : 1 + depth(choices[choice.within]!)
  const lines = choices.map((choice, index) => {
    const title = choice.title.replace(/\s+/g, ' ').trim()
    const questions = plural(choice.questions, 'question', 'questions')
    return `${index + 1}\t${'  '.repeat(depth(choice))}${title}\t${choice.questions} ${questions}`
  })
  if (opening.length) {
    lines.push("An exam that takes any of these also carries the quiz's opening text.")
  }
  if (loose) {
    lines.push(
      `${loose} ${plural(loose, 'question stands', 'questions stand')} before the quiz's first heading, under none: no exam takes ${plural(loose, 'it', 'them')}.`,
    )
  }
  return lines
}
