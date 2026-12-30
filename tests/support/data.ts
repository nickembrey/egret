/** Fresh folders for a test to work in. */
import { cp, mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const emptyFolder = (): Promise<string> => mkdtemp(join(tmpdir(), 'egret-test-'))

/** A fresh data folder holding the made-up sample quiz. */
export async function sampleData(): Promise<string> {
  const data = await emptyFolder()
  // The tests are run from their bundles in dist-test, which lies beside this folder.
  const sample = new URL('../tests/fixtures/sample-quiz', import.meta.url)
  await cp(sample, join(data, 'quizzes', 'sample-quiz'), { recursive: true })
  return data
}

/** Puts a quiz in a data folder. `values` is what changes from paper to paper, when something does.
 */
export async function addQuiz(
  data: string,
  slug: string,
  lesson: string,
  values?: object,
): Promise<void> {
  const folder = join(data, 'quizzes', slug)
  await mkdir(folder, { recursive: true })
  await writeFile(join(folder, 'lesson.md'), lesson)
  if (values) {
    await writeFile(join(folder, 'written-quiz-values.json'), JSON.stringify(values))
  }
}
