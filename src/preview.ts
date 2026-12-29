import { TRUE_FALSE } from './blocks'
import { inWords, type QuizFiles, type QuizForm } from './form'
import { checkFits, renderPapers } from './pdf'
import { composePaper } from './printing'
import { drawValues, materialize, parseQuiz, plainly, points } from './quiz'
import { pngOf, scanPages } from './scan'

/** Draws that come out the same each time for the same seed, so a paper on show keeps its numbers while it is edited. */
export function draws(seed: number): (exclusiveMaximum: number) => number {
  let state = seed >>> 0
  return most => {
    state = (state + 0x6d2b79f5) >>> 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return Math.floor(((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296 * most)
  }
}

export interface Preview { problem?: string; pages: { picture: string; points: number }[]; points: number; answers: { id: string; page: number; prompt: string; answer: string }[] }

/** One paper of a quiz as it would be printed: the same pages, with a code no paper has, so that no scan of one is ever
 * taken for a paper. Other draws are tried too, since a formula can work out on one paper and not on the next. */
export async function preview(slug: string, files: QuizFiles, seed: number, form: QuizForm | null): Promise<Preview> {
  const wrong = (error: unknown) => { const { message } = plainly(error); return form ? inWords(message, form) : message }
  if (!files.lesson.trim()) return { problem: 'Add a question to see the paper.', pages: [], points: 0, answers: [] }
  try {
    const source = parseQuiz(slug, files.lesson, files.values, files.meta), values = drawValues(source, draws(seed))
    const paper = composePaper({ code: 'SAMPLE', title: source.title, parts: [{ quiz: slug }] }, [source], { number: 1, values: [values] })
    const { pdf, layouts } = await renderPapers([paper.content]), pages: Preview['pages'] = []
    const pageOf = (id: string) => layouts[0]!.boxes.find(box => box.kind !== 'name' && box.key === id)!.page
    const asked = [...paper.questions.values()]
    const sum = (list: typeof asked) => Math.round(list.reduce((total, one) => total + points(one), 0) * 1e6) / 1e6
    for await (const { gray } of scanPages(pdf)) {
      const number = pages.length + 1
      pages.push({ picture: `data:image/png;base64,${pngOf(gray).toString('base64')}`, points: sum(asked.filter(one => pageOf(one.id) === number)) })
    }
    let problem: string | undefined
    if (source.values) for (let other = 1; other <= 40 && !problem; other++) {
      try { for (const one of materialize(source, drawValues(source, draws(seed + other * 7919))).questions) checkFits(one) } catch (error) { problem = `With some numbers this cannot be printed: ${wrong(error)}` }
    }
    return { ...(problem ? { problem } : {}), pages, points: sum(asked), answers: asked.map(one => ({ id: one.id, page: pageOf(one.id), prompt: paper.prompts.get(one.id)!,
      answer: one.kind === 'numeric' ? String(one.answer) : one.kind === 'true-false' ? TRUE_FALSE[one.answer ? 0 : 1]! : paper.options.get(one.id)![one.answerIndex]! })) }
  } catch (error) { return { problem: wrong(error), pages: [], points: 0, answers: [] } }
}
