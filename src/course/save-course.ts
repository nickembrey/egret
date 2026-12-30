/** Saves the course's outline as a screen changed it. */
import { rmdir } from 'node:fs/promises'
import { listQuizSlugs } from '../quiz/files'
import { refuse } from '../shared/errors'
import { safePath, writeWhole } from '../storage/data-folder'
import { COURSE, coursePath, REMOVED } from '../storage/paths'
import { moveToRemoved } from '../storage/removed'
import { checkedCourse, courseAsText, loadCourse, writeCourse } from './outline'
import { classesOf, itemsOf } from './parts'
import type { Course, CourseClass, Item } from './schema'

/** Saves the outline whole, as a screen changed it. `fingerprint` is of the outline that screen
 * read. What is no longer in
 * the outline is moved to "Removed", with the outline as it was. */
export async function saveCourse(data: string, fingerprint: unknown, sent: unknown): Promise<void> {
  const { course: before, fingerprint: now } = await loadCourse(data)
  if (fingerprint !== now) {
    refuse('the course has changed since this screen was read; nothing was saved', 409)
  }
  const next = keepOwnPlaces(checkedCourse(sent), before, await knownQuizzes(data, before))
  const { items, headings, title } = whatIsGone(before, next)
  if (title === undefined) return writeCourse(data, next)
  const paths = items.flatMap(item => ('path' in item ? [coursePath(...item.path)] : []))
  await moveToRemoved(data, title, paths, async folder => {
    await writeWhole(data, courseAsText(before), REMOVED, folder, COURSE)
    await writeCourse(data, next)
  })
  for (const heading of headings) {
    if ('folder' in heading && heading.folder) await removeIfEmpty(data, heading.folder, next)
  }
}

/** The quizzes an outline may name: those of the data folder, and those it names already. */
async function knownQuizzes(data: string, before: Course): Promise<Set<string>> {
  return new Set([
    ...(await listQuizSlugs(data)),
    ...itemsOf(before).flatMap(item => (item.kind === 'quiz' ? [item.quiz] : [])),
    ...before.folders.flatMap(folder => folder.quizzes),
  ])
}

/** Where a thing is kept is Egret's to say, so that is taken from the outline as it was: a screen
 * can name, move and remove a file, and add links and quizzes, but can point at no file. */
function keepOwnPlaces(sent: Course, before: Course, quizzes: Set<string>): Course {
  const folders = new Map(classesOf(before).map(one => [one.id, one.folder]))
  const items = new Map(itemsOf(before).map(item => [item.id, item]))
  const units = sent.units.map(unit => ({
    ...unit,
    classes: unit.classes.map(one => ({
      ...one,
      folder: folders.get(one.id),
      items: one.items.map(item => itemToSave(item, items.get(item.id), quizzes)),
    })),
  }))
  if (sent.folders.some(folder => folder.quizzes.some(quiz => !quizzes.has(quiz)))) {
    refuse('a folder names a quiz that is not in the data folder')
  }
  return { ...sent, units }
}

function itemToSave(sent: Item, before: Item | undefined, quizzes: Set<string>): Item {
  if (before && before.kind !== sent.kind) {
    return refuse('a thing in the outline cannot become another kind of thing')
  }
  if (sent.kind === 'file' || sent.kind === 'folder') {
    return before
      ? ({ ...before, name: sent.name, section: sent.section } as Item)
      : refuse('a file is added by sending it')
  }
  if (sent.kind === 'quiz' && !quizzes.has(sent.quiz)) {
    return refuse(`there is no quiz ${sent.quiz} in the data folder`)
  }
  return sent
}

/** The units, classes and things of the outline that are no longer in it, and what to call them all
 * together: undefined when nothing is gone. A quiz taken out of a class is still in the list of
 * quizzes, so nothing of it is set aside. */
function whatIsGone(before: Course, next: Course) {
  const kept = new Set([...itemsOf(next), ...next.units, ...classesOf(next)].map(({ id }) => id))
  const items = itemsOf(before).filter(item => item.kind !== 'quiz' && !kept.has(item.id))
  const headings = [...before.units, ...classesOf(before)].filter(({ id }) => !kept.has(id))
  const [item] = items
  return {
    items,
    headings,
    title: headings[0]?.title ?? (item && 'name' in item ? item.name : undefined),
  }
}

/** The folder of a class that is gone goes too when nothing is left in it. */
async function removeIfEmpty(
  data: string,
  folder: NonNullable<CourseClass['folder']>,
  course: Course,
): Promise<void> {
  if (itemsOf(course).some(item => 'path' in item && item.path[0] === folder)) return
  await safePath(data, ...coursePath(folder))
    .then(rmdir)
    .catch(() => undefined)
}
