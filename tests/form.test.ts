import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { sampleData } from './support'
import { previewPaper } from '../src/course/preview'
import type { QuizForm } from '../src/quiz/editor/form'
import { requireSameQuestions, openAsForm } from '../src/quiz/editor/same-quiz'
import { filesFromForm } from '../src/quiz/editor/to-files'
import type { QuizFiles } from '../src/quiz/files'
import { parseQuiz } from '../src/quiz/parse'

const files = (lesson: string, values: unknown = null): QuizFiles => ({
  lesson,
  values: values === null ? null : JSON.stringify(values),
  meta: null,
})
const shown = (made: ReturnType<typeof openAsForm>): QuizForm =>
  'form' in made ? made.form : assert.fail(made.why)
const sampleFiles = async (data: string): Promise<QuizFiles> => {
  const at = (name: string) => readFile(join(data, 'quizzes', 'sample-quiz', name), 'utf8')
  return { lesson: await at('lesson.md'), values: await at('written-quiz-values.json'), meta: null }
}

test('a quiz has a form only when the form gives the same quiz back, and what a form writes reads as the same form', async () => {
  const data = await sampleData()
  const sample = await sampleFiles(data)
  const form = shown(openAsForm('sample-quiz', sample))
  const again = shown(openAsForm('sample-quiz', filesFromForm('sample-quiz', form, sample)))
  const bare = (one: QuizForm) => ({
    ...one,
    questions: one.questions.map(({ kept: _kept, ...rest }) => rest),
  })
  assert.deepEqual(bare(again), bare(form))
  // Code with a fence in it, a listing with no language, and text around them.
  const listing =
    '# T\n\nBefore.\n\n````md\n```\ninner\n```\n````\n\n:::numeric{id="a" prompt="One & two?" answer="3" tolerance="0.5" points="2"}\n:::\n\nAfter.\n'
  const read = shown(openAsForm('t', files(listing)))
  assert.deepEqual(
    [read.questions[0]!.above.map(one => [one.kind, one.text]), read.end.map(one => one.text)],
    [
      [
        ['text', '# T\n\nBefore.'],
        ['code', '```\ninner\n```'],
      ],
      ['After.'],
    ],
  )
  // What the forms do not cover is edited as text, with the reason.
  const why = (made: ReturnType<typeof openAsForm>) => ('why' in made ? made.why : 'it has a form')
  assert.match(
    why(openAsForm('t', files(':::text{id="a" prompt="Say" answer="x"}\n:::\n'))),
    /text question/,
  )
  assert.match(
    why(openAsForm('t', files('# Broken\n\n:::numeric{id="a" prompt="x" answer="1"\n:::\n'))),
    /not written as Egret reads one/,
  )
  // An introduction reads as the first text, and stays what the papers show.
  const introduced = files(':::numeric{id="a" prompt="Double it?" answer="1"}\n:::\n', {
    variables: [
      { kind: 'number', name: 'n', label: 'N', min: 1, max: 3, step: 1 },
      { kind: 'calculated', name: 'd', label: 'D', formula: 'n * 2' },
    ],
    introduction: 'Take [[n]].',
    questions: { a: { answerVariable: 'd' } },
  })
  assert.deepEqual(
    [
      shown(openAsForm('t', introduced)).questions[0]!.above[0]!.text,
      shown(openAsForm('t', introduced)).questions[0]!.answer,
    ],
    ['Take [[n]].', 'n * 2'],
  )
})

test('whatever is typed in a form is there when the quiz is opened again, whether or not papers can be made of it', () => {
  const words = [
    'What does cout << "hi" print?',
    'a } b',
    '&quot; &amp; &',
    'back\\\\slash \\" end',
    '',
    '[[n]] {x="y"}',
    '::: x',
    '# a',
    '`"`',
  ]
  for (const values of [
    [],
    [{ kind: 'number' as const, name: 'n', label: 'N', min: '1', max: '3', step: '1' }],
  ]) {
    for (const said of words) {
      const form: QuizForm = {
        title: 'T',
        end: [{ kind: 'text', text: 'End.' }],
        values,
        questions: [
          {
            id: 'a',
            kind: 'multiple-choice',
            above: [{ kind: 'code', text: 'x;', lang: 'cpp' }],
            prompt: said,
            options: [said, 'b'],
            answer: '',
            points: '',
          },
          {
            id: 'b',
            kind: 'numeric',
            above: [{ kind: 'text', text: 'Next.' }],
            prompt: said,
            answer: '4',
            tolerance: '0',
            points: '2',
          },
        ],
      }
      const made = filesFromForm('t', form, null)
      requireSameQuestions('t', form, made)
      const { questions, end } = shown(openAsForm('t', made))
      assert.deepEqual(
        [
          questions.map(one => [
            one.above.map(part => part.text),
            one.prompt,
            one.options,
            one.answer,
            one.points,
          ]),
          end.map(part => part.text),
        ],
        [
          [
            [['x;'], said, [said, 'b'], '', ''],
            [['Next.'], said, undefined, '4', '2'],
          ],
          ['End.'],
        ],
        said,
      )
    }
  }
  // Numbers half typed stay as typed.
  const half = filesFromForm(
    't',
    {
      title: 'T',
      end: [],
      questions: [],
      values: [{ kind: 'number', name: 'n', label: 'N', min: '', max: '1x', step: '' }],
    },
    null,
  )
  assert.deepEqual(shown(openAsForm('t', half)).values, [
    { kind: 'number', name: 'n', label: 'N', min: '', max: '1x', step: '' },
  ])
  // A listing opened in the text above a question and not closed would take the question in.
  const open: QuizForm = {
    title: 'T',
    end: [],
    values: [],
    questions: [
      {
        id: 'a',
        kind: 'numeric',
        above: [{ kind: 'text', text: '```\nint x;' }],
        prompt: 'How many?',
        answer: '1',
        tolerance: '0',
        points: '1',
      },
    ],
  }
  assert.throws(
    () => requireSameQuestions('t', open, filesFromForm('t', open, null)),
    /would be lost/,
  )
})

test("a form's words that a quiz's text cannot hold stand beside its values, and are refused in plain words without values", async () => {
  const numbered = (prompt: string, options?: string[]): QuizForm => ({
    title: 'T',
    end: [],
    values: [{ kind: 'number', name: 'n', label: 'N', min: '1', max: '3', step: '1' }],
    questions: [
      {
        id: 'a',
        kind: options ? 'multiple-choice' : 'numeric',
        above: [],
        prompt,
        ...(options ? { options } : { tolerance: '0' }),
        answer: options ? '1' : '[[n]] + 1',
        points: '1',
      },
    ],
  })
  for (const form of [
    numbered('What does cout << "[[n]]" print, {in} braces?'),
    numbered('Pick [[n]]', ['`a`', '#include <iostream>', '*x*']),
  ]) {
    const made = filesFromForm('t', form, null)
    const source = parseQuiz('t', made.lesson, made.values, made.meta)
    const back = shown(openAsForm('t', made))
    assert.deepEqual(
      [back.questions[0]!.prompt, back.questions[0]!.options, back.questions[0]!.answer],
      [
        form.questions[0]!.prompt,
        form.questions[0]!.options,
        form.questions[0]!.answer.replace('[[n]]', 'n'),
      ],
    )
    assert.equal(source.title, 'T')
  }
  const plain = { ...numbered('Say "hi"'), values: [] }
  plain.questions[0]!.answer = '4'
  assert.match(
    (await previewPaper('t', filesFromForm('t', plain, null), 1, plain)).problem!,
    /^Question 1: .*quotation mark/,
  )
  // A formula that works out on some papers only is said before any are made.
  const uneven = numbered('Half of [[n]]?')
  uneven.questions[0]!.answer = 'n / 7'
  assert.match(
    (await previewPaper('t', filesFromForm('t', uneven, null), 1, uneven)).problem!,
    /question 1: the answer .* does not fit/i,
  )
  const good = await previewPaper(
    't',
    filesFromForm('t', numbered('Next after [[n]]?'), null),
    5,
    null,
  )
  assert.deepEqual(
    [
      good.problem,
      good.pages.length,
      good.points,
      good.answers.length,
      good.pages[0]!.picture.startsWith('data:image/png;base64,'),
    ],
    [undefined, 1, 1, 1, true],
  )
})
