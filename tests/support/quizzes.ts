/** Made-up quizzes, as Egret reads them. */
import { join } from 'node:path'
import { loadQuiz } from '../../src/quiz/files'
import { parseQuiz } from '../../src/quiz/parse'
import type { QuizSource } from '../../src/quiz/quiz'

interface OfTheQuiz {
  /** The name of the quiz's folder. */
  slug?: string
  /** The title its meta.json gives. Without one the quiz has no meta.json. */
  title?: string
  /** What changes from paper to paper, when something does. */
  values?: object
}

/** A quiz whose text is these parts, with an empty line between them. */
export function quizOf(parts: string[], { slug = 'q', title, values }: OfTheQuiz = {}): QuizSource {
  const meta = title === undefined ? null : JSON.stringify({ title })
  return parseQuiz(slug, parts.join('\n\n') + '\n', values ? JSON.stringify(values) : null, meta)
}

/** A quiz of a data folder. */
export const quizIn = (data: string, slug: string): Promise<QuizSource> =>
  loadQuiz(join(data, 'quizzes', slug), slug)
