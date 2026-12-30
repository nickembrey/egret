/** What is wrong with a quiz, said in the words of the form it is edited as. */
import { compileLesson } from '../../praxis/lesson.js'
import type { QuizForm } from './form'
import { standsAsPrompt } from './from-files'

/** What is wrong with a quiz, in the words of its form: a question is named by its place, not by
 * its id. */
export function problemInFormWords(problem: string, form: QuizForm): string {
  for (const [index, one] of form.questions.entries()) {
    const at = `Question ${index + 1}`
    const alone = (words: string, options?: string[]) => {
      try {
        compileLesson(
          `:::${one.kind}{id="q" prompt="${words}" answer="${one.kind === 'true-false' ? 'true' : '0'}"}\n${(options ?? []).map(option => `- ${option}\n`).join('')}:::\n`,
        )
        return true
      } catch {
        return false
      }
    }
    if (!one.prompt.trim()) return `${at} has no words yet.`
    if (!one.answer.trim()) return `${at} has no right answer yet.`
    if (
      one.options &&
      one.options.filter(option => option.trim()).length < Math.max(2, one.options.length)
    ) {
      return one.options.length < 2
        ? `${at} needs at least two choices.`
        : `${at} has an empty choice.`
    }
    if (!(Number(one.points) > 0)) return `${at} needs points above nought.`
    if (form.values.length) continue
    if (!standsAsPrompt(one.prompt.trim())) {
      return `${at}: a question's own words cannot have a straight quotation mark ("), a closing brace (}) or a second line. Write program code above the question instead.`
    }
    if (one.options && !alone('q', one.options)) {
      return `${at}: a choice cannot have any of \\ \` * _ < in it. Write program code above the question instead.`
    }
  }
  for (const one of form.values) {
    if (
      one.kind === 'number' &&
      [one.min, one.max, one.step].some(
        typed => typed.trim() === '' || !Number.isFinite(Number(typed)),
      )
    ) {
      return `${one.name}: say from which number, to which and in what steps.`
    }
  }
  let said = problem
  for (const [index, one] of [...form.questions.entries()].sort(
    ([, a], [, b]) => b.id.length - a.id.length,
  )) {
    said = said.replace(
      new RegExp(
        `(?:[Qq]uestion|(?:numeric|multiple-choice|true-false) lesson directive) ${one.id.replace(/[.-]/g, '\\$&')}(?![\\w-])`,
        'g',
      ),
      `question ${index + 1}`,
    )
  }
  if (/Insert at least one variable/.test(said)) {
    return 'No changing number is on the paper yet. Put one there, or remove it from the list.'
  }
  said = said
    .replace(
      /Unknown (?:answer |displayed )?variable: (\S+)/,
      'there is no changing number called $1',
    )
    .replace(/Circular calculation involving/, 'a value is worked out from itself:')
  return said.charAt(0).toUpperCase() + said.slice(1)
}
