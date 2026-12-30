/** What is wrong with a quiz, said in the words of the form it is edited as. */
import { compileLesson } from '../../praxis/lesson.js'
import type { FormQuestion, FormValue, QuizForm } from './form'
import { standsAsPrompt } from './plain-words'

/** What is wrong with a quiz, `problem` being what its check says of its files. A question is named
 * by its place, not by its id. */
export function problemInFormWords(problem: string, form: QuizForm): string {
  const drawn = form.values.length > 0
  for (const [index, question] of form.questions.entries()) {
    const wrong = unfinished(question) ?? (drawn ? null : cannotStand(question))
    if (wrong) return `Question ${index + 1}${wrong}`
  }
  const value = form.values.find(isUnfinishedNumber)
  if (value) return `${value.name}: say from which number, to which and in what steps.`
  return inFormWords(byPlace(problem, form.questions))
}

/** What a question still lacks. */
function unfinished({ prompt, answer, options, points }: FormQuestion): string | null {
  if (!prompt.trim()) return ' has no words yet.'
  if (!answer.trim()) return ' has no right answer yet.'
  if (options && options.length < 2) return ' needs at least two choices.'
  if (options?.some(option => !option.trim())) return ' has an empty choice.'
  return Number(points) > 0 ? null : ' needs points above nought.'
}

/** What cannot stand in the text of a quiz that draws no values, and so has no other place for it.
 */
function cannotStand(question: FormQuestion): string | null {
  if (!standsAsPrompt(question.prompt.trim())) {
    return ': a question\'s own words cannot have a straight quotation mark ("), a closing brace (}) or a second line. Write program code above the question instead.'
  }
  if (question.options && !compilesWithChoices(question)) {
    return ': a choice cannot have any of \\ ` * _ < in it. Write program code above the question instead.'
  }
  return null
}

function compilesWithChoices({ kind, options = [] }: FormQuestion): boolean {
  const answer = kind === 'true-false' ? 'true' : '0'
  const choices = options.map(option => `- ${option}\n`).join('')
  try {
    compileLesson(`:::${kind}{id="q" prompt="q" answer="${answer}"}\n${choices}:::\n`)
    return true
  } catch {
    return false
  }
}

const isUnfinishedNumber = (value: FormValue): boolean =>
  value.kind === 'number' &&
  [value.min, value.max, value.step].some(
    typed => typed.trim() === '' || !Number.isFinite(Number(typed)),
  )

/** Longer ids go first, so that one id is not taken for the start of another. */
function byPlace(problem: string, questions: FormQuestion[]): string {
  return [...questions.entries()]
    .sort(([, one], [, other]) => other.id.length - one.id.length)
    .reduce((said, [index, { id }]) => {
      const escaped = id.replace(/[.-]/g, '\\$&')
      const named = new RegExp(
        `(?:[Qq]uestion|(?:numeric|multiple-choice|true-false) lesson directive) ${escaped}(?![\\w-])`,
        'g',
      )
      return said.replace(named, `question ${index + 1}`)
    }, problem)
}

/** What Praxis calls a variable is a changing number on the form. */
function inFormWords(problem: string): string {
  if (/Insert at least one variable/.test(problem)) {
    return 'No changing number is on the paper yet. Put one there, or remove it from the list.'
  }
  const said = problem
    .replace(
      /Unknown (?:answer |displayed )?variable: (\S+)/,
      'there is no changing number called $1',
    )
    .replace(/Circular calculation involving/, 'a value is worked out from itself:')
  return said.charAt(0).toUpperCase() + said.slice(1)
}
