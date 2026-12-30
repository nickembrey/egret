/** Reads a quiz's files into the form it is edited as. What a form has no place for throws, and the
 * quiz is edited as text. */
import type { WrittenQuizValues } from '../../praxis/written-quiz-values.js'
import type { QuizFiles } from '../files'
import type { MarkdownNode } from '../markdown'
import { namesInFormula } from '../notation'
import { PAPER_KINDS } from '../quiz'
import type { FormPart, FormQuestion, FormValue, QuizForm } from './form'
import { lessonParts, linesOf } from './lesson-parts'

export function formFromFiles(slug: string, files: QuizFiles): QuizForm {
  const quiz = parseFiles(files)
  const questions: FormQuestion[] = []
  // An introduction is printed before the quiz's own text, so it reads as the first of it.
  let above: FormPart[] = quiz.introduction.trim()
    ? [{ kind: 'text', text: quiz.introduction.trim() }]
    : []
  for (const part of lessonParts(quiz.lesson)) {
    if (part.kind !== 'question') {
      above.push(part)
      continue
    }
    questions.push(questionFromNode(part.node, above, quiz))
    above = []
  }
  const shownAsFormula = new Set(questions.flatMap(question => question.kept?.value ?? []))
  return {
    title: typeof quiz.title === 'string' ? quiz.title.trim() : slug,
    questions,
    end: above,
    values: quiz.variables.filter(variable => !shownAsFormula.has(variable.name)).map(valueForForm),
  }
}

type Variable = WrittenQuizValues['variables'][number]

interface ParsedQuiz {
  lesson: string
  introduction: string
  title: unknown
  variables: Variable[]
  /** What the values file says of each question. */
  bindings: WrittenQuizValues['questions']
}

function parseFiles({ lesson, values, meta }: QuizFiles): ParsedQuiz {
  const drawn = values === null ? null : (JSON.parse(values) as Partial<WrittenQuizValues> | null)
  const about = meta === null ? {} : (JSON.parse(meta) as { title?: unknown })
  return {
    lesson: lesson.replace(/\r\n?/g, '\n'),
    introduction: drawn?.introduction ?? '',
    title: about.title,
    variables: drawn?.variables ?? [],
    bindings: drawn?.questions ?? {},
  }
}

function questionFromNode(node: MarkdownNode, above: FormPart[], quiz: ParsedQuiz): FormQuestion {
  const { attributes, kind } = requireKnownQuestion(node)
  const id = attributes.id ?? ''
  const prompt = attributes.prompt ?? ''
  const answer = attributes.answer ?? ''
  const options = kind === 'multiple-choice' ? choicesAsWritten(node, quiz.lesson) : undefined
  const binding = quiz.bindings[id] ?? {}
  const value = quiz.variables.find(variable => variable.name === binding.answerVariable)
  if (binding.answerVariable !== undefined && (kind !== 'numeric' || !value)) {
    throw new Error('a question names an answer that can be changed only there')
  }
  const formula = value?.kind === 'calculated' && isOnlyAnAnswer(value.name, quiz) ? value : null
  return {
    id,
    kind,
    above,
    prompt: binding.prompt ?? prompt,
    ...(options ? { options: binding.options ?? options } : {}),
    answer: formula?.formula ?? value?.name ?? answer,
    ...(kind === 'numeric' ? { tolerance: attributes.tolerance ?? '0' } : {}),
    points: attributes.points ?? '',
    kept: {
      prompt,
      ...(options ? { options } : {}),
      ...(binding.prompt === undefined ? {} : { override: binding.prompt }),
      ...(binding.options ? { overrides: binding.options } : {}),
      answer,
      ...(formula ? { value: formula.name, label: formula.label } : {}),
    },
  }
}

const SETTINGS = ['id', 'prompt', 'answer', 'tolerance', 'points']

function requireKnownQuestion({ name, attributes }: MarkdownNode) {
  const kind = PAPER_KINDS.find(known => known === name)
  if (!kind) throw new Error(`it has a ${name} question, which Egret cannot print`)
  if (Object.keys(attributes ?? {}).some(setting => !SETTINGS.includes(setting))) {
    throw new Error('a question has a setting that can be changed only there')
  }
  // A question that says no points is worth one.
  return { kind, attributes: { points: '1', ...attributes } as NonNullable<typeof attributes> }
}

const choicesAsWritten = (node: MarkdownNode, lesson: string): string[] =>
  (node.children ?? [])
    .flatMap(list => list.children ?? [])
    .map(choice =>
      linesOf(choice, lesson)
        .replace(/^\s*[-*]\s+/, '')
        .trimEnd(),
    )

/** Whether a calculated value is one question's answer and nothing else. It is then shown as that
 * question's formula; the other values are listed. */
function isOnlyAnAnswer(name: string, quiz: ParsedQuiz): boolean {
  const bindings = Object.values(quiz.bindings)
  const texts = [
    quiz.lesson,
    quiz.introduction,
    ...bindings.flatMap(({ prompt, options }) => [prompt ?? '', ...(options ?? [])]),
  ]
  const formulas = quiz.variables.flatMap(one => (one.kind === 'calculated' ? [one.formula] : []))
  return (
    !texts.some(text => text.includes(`[[${name}]]`)) &&
    !formulas.some(formula => namesInFormula(formula).includes(name)) &&
    bindings.filter(binding => binding.answerVariable === name).length === 1
  )
}

/** A kind that Egret does not know is passed on, for the check of the form to refuse. */
function valueForForm(variable: Variable): FormValue {
  const { name, label } = variable
  if (variable.kind === 'choice') return { kind: 'choice', name, label, choices: variable.choices }
  if (variable.kind !== 'number') {
    return { kind: variable.kind, name, label, formula: variable.formula }
  }
  // A number that says no step goes up by one.
  const { min, max, step = 1 } = variable
  const typed = (value: number | null) => String(value ?? '')
  return { kind: 'number', name, label, min: typed(min), max: typed(max), step: typed(step) }
}
