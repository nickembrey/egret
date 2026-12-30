/** Egret's page. Each screen has an address of its own, and is in a folder of its own beside this
 * file; `navigation.ts` shows the one asked for. */
import { courseScreen } from './course/course-screen'
import { memory } from './memory'
import { startNavigation } from './navigation'
import { printingScreen } from './printing/printing-screen'
import { quizScreen } from './quiz/quiz-screen'
import { scansScreen } from './scans/scans-screen'
import { watchForFiles } from './shared/dragging'
import { h } from './shared/element'
import { studentsScreen } from './students/students-screen'
import { versionScreen } from './version/version-screen'

/** The bird of the header is the browser tab's picture too. */
function setTabPicture(): void {
  const bird = document.getElementById('egret')!.outerHTML
  const icon = document.getElementById('icon') as HTMLLinkElement
  icon.href = `data:image/svg+xml,${encodeURIComponent(bird)}`
}

setTabPicture()
// The example is no program on the visitor's computer to update.
if (!IN_EXAMPLE) {
  document
    .querySelector('header')!
    .append(h('a', { class: 'about', href: '#version' }, 'Version and updates'))
}
watchForFiles()
startNavigation({
  // The page's own address: the first class, or the start of a course.
  '': { tab: 'to-course', isOfCourse: true, read: () => courseScreen('start') },
  c: {
    tab: 'to-course',
    isOfCourse: true,
    read(id) {
      memory.lastClass = id
      return courseScreen('class', id)
    },
  },
  u: { tab: 'to-course', isOfCourse: true, read: id => courseScreen('unit', id) },
  q: { tab: 'to-course', isOfCourse: true, read: () => courseScreen('quizzes') },
  e: { tab: 'to-course', read: slug => quizScreen(decodeURIComponent(slug)) },
  students: { tab: 'to-course', read: studentsScreen },
  s: { tab: 'to-scans', isKept: true, read: async () => scansScreen() },
  p: { tab: 'to-scans', read: printingScreen },
  version: { read: versionScreen },
})
