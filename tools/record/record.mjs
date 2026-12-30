/** Records what Egret does, so that two versions of it can be compared:
 *
 *   node tools/record/record.mjs <a built Egret> <a new folder> [commands] [course] [papers]
 *
 * It runs every command, and asks the page's server everything the page can ask, on a made-up
 * course: all but fetching another version of Egret and going back to one, which `tests/update`
 * try. The new folder gets a note of each answer in `notes`, and the data folder as it is at the
 * end in `data`. Recorded twice, the same Egret gives the same two folders, so whatever `diff -r`
 * finds between the recordings of two versions is a change in what Egret does. Record both on the
 * same kind of computer: the last digits of a reading's confidence may differ from one to another.
 * / */
import { cp, mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { recordCommands } from './commands.mjs'
import { recordCourse } from './course.mjs'
import { Egret } from './egret.mjs'
import { recordPapers } from './papers.mjs'
import { filesOf, QUIZZES } from './quizzes.mjs'

const PARTS = { commands: recordCommands, course: recordCourse, papers: recordPapers }

const [folder, out] = process.argv.slice(2, 4).map(given => resolve(given))
const asked = process.argv.slice(4)
if (!out) throw new Error('usage: node tools/record/record.mjs <a built Egret> <a new folder>')
await mkdir(out)

/** Each part has a data folder of its own, so that they run side by side. */
async function part(name, work) {
  const data = join(out, name, 'data')
  const sample = fileURLToPath(new URL('../../tests/fixtures/sample-quiz', import.meta.url))
  await cp(sample, join(data, 'quizzes', 'sample-quiz'), { recursive: true })
  for (const [slug, quiz] of Object.entries(QUIZZES)) {
    await mkdir(join(data, 'quizzes', slug), { recursive: true })
    for (const [file, text] of Object.entries(filesOf(quiz))) {
      await writeFile(join(data, 'quizzes', slug, file), text)
    }
  }
  await work(new Egret({ folder, data, notes: join(out, name, 'notes') }))
}

await Promise.all(
  Object.entries(PARTS)
    .filter(([name]) => !asked.length || asked.includes(name))
    .map(([name, work]) => part(name, work)),
)
