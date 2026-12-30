/** Everything the page can ask for. Of two addresses that fit, the one that stands first answers.
 */
import { refuse } from '../shared/errors'
import { findRoute, type Routes } from './address'
import * as course from './answers/course'
import * as printings from './answers/printings'
import * as quizzes from './answers/quizzes'
import * as scans from './answers/scans'
import * as versions from './answers/versions'
import type { Running } from './asked'
import { answerJson, type PageAnswer, type PageRequest } from './http'

const ROUTES: Routes = {
  'GET /': ({ page }) => ({ type: 'text/html; charset=utf-8', body: page }),
  'GET /api/run': ({ run }) => answerJson({ run }),

  'GET /api/course': course.showCourse,
  'POST /api/course': course.saveOutline,
  'POST /api/course/files': course.addToClass,
  'POST /api/course/folders': course.addFolderToClass,
  'POST /api/course/folders/:folder': course.addToFolder,
  'GET /files/course/:id/*': course.showFile,
  'GET /api/students': course.showStudents,
  'POST /api/students': course.saveStudents,

  'POST /api/quizzes': quizzes.add,
  'POST /api/quizzes/zip': quizzes.addFromZip,
  'GET /api/quizzes/:quiz': quizzes.show,
  'POST /api/quizzes/:quiz': quizzes.save,
  'POST /api/quizzes/:quiz/preview': quizzes.preview,
  'POST /api/quizzes/:quiz/remove': quizzes.remove,

  'GET /api/printings': printings.list,
  'POST /api/print': printings.print,
  'GET /files/printings/:code/papers.pdf': printings.papersFile,
  'GET /api/printings/:code': printings.show,
  'POST /api/printings/:code/papers/:number': printings.correctPaper,
  'GET /files/printings/:code/crops/:number/:picture': printings.picture,
  'GET /api/printings/:code/grades.csv': printings.grades,

  'POST /api/scans': scans.readOne,
  'POST /api/zips': scans.readZip,
  'POST /api/names': scans.readNamesOn,

  'GET /api/update': versions.show,
  'POST /api/update/copy': versions.useCopy,
  'POST /api/update/branches': versions.listBranches,
  'POST /api/update/newest': versions.newestOf,
  'POST /api/update/prepare': versions.prepare,
  'POST /api/update/switch': versions.switchTo,
}

/** Does what the page asks for at an address. */
export async function answerRequest(
  running: Running,
  request: PageRequest,
  url: URL,
): Promise<PageAnswer> {
  const found = findRoute(ROUTES, request.method, url.pathname)
  if (!found) return refuse('not found', 404)
  const { answer, parts, rest } = found
  return answer({ ...running, request, url, parts, rest })
}
