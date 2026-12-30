/** The files an instructor drops on the page or chooses, with their folders. */
import type { Dropped } from '../memory'
import { type Child, h } from './element'
import { inOrder } from './wording'

export interface GivenFile {
  /** Its place in what was given, with `/` between folders. */
  name: string
  file: File
}

/** Files given together, and the names of the hidden ones among them, which are passed over. */
export interface Given {
  files: GivenFile[]
  leftOut: string[]
}

const isHidden = (name: string): boolean =>
  name.split('/').some(part => part.startsWith('.') || part === '__MACOSX')

/** Whether a hidden file is the instructor's own, and so is said when it is passed over, and not
 * what a Mac leaves beside files. */
const isTheirs = (name: string): boolean =>
  !name
    .split('/')
    .some(part => part === '.DS_Store' || part === '__MACOSX' || part.startsWith('._'))

/** Says which hidden files were left out, when any were. */
export function leftOutInWords(names: string[]): string[] {
  if (!names.length) return []
  const more = names.length > 5 ? ` and ${names.length - 5} more` : ''
  const some = names.slice(0, 5).join(', ')
  return [`Left out, since names that start with a dot are hidden: ${some}${more}.`]
}

/** The files dropped, those in dropped folders too. */
export async function filesDropped(dropped: Dropped[]): Promise<Given> {
  const given: Given = { files: [], leftOut: [] }
  for (const entry of dropped) await addDropped(given, entry)
  given.files.sort((one, other) => inOrder(one.name, other.name))
  return given
}

async function addDropped(given: Given, entry: Dropped): Promise<void> {
  const name = 'fullPath' in entry ? entry.fullPath.replace(/^\//, '') : entry.name
  if (isHidden(entry.name)) {
    if (isTheirs(entry.name)) given.leftOut.push(name)
  } else if (entry instanceof File) {
    given.files.push({ name, file: entry })
  } else if (entry.isFile) {
    given.files.push({ name, file: await fileOf(entry as FileSystemFileEntry) })
  } else {
    for await (const inside of entriesOf(entry as FileSystemDirectoryEntry)) {
      await addDropped(given, inside)
    }
  }
}

const fileOf = (entry: FileSystemFileEntry): Promise<File> =>
  new Promise((resolve, reject) => {
    entry.file(resolve, reject)
  })

/** A browser gives a folder's files some at a time, and none once all are given. */
async function* entriesOf(folder: FileSystemDirectoryEntry): AsyncGenerator<FileSystemEntry> {
  const reader = folder.createReader()
  for (;;) {
    const some = await new Promise<FileSystemEntry[]>((resolve, reject) => {
      reader.readEntries(resolve, reject)
    })
    if (!some.length) return
    yield* some
  }
}

/** A button that opens the browser's own choice of files, or of a folder, and hands on what is
 * chosen. */
export function chooseButton(
  label: string,
  options: { primary?: true; multiple?: true; accept?: string; webkitdirectory?: true },
  take: (given: Given) => unknown,
): Child {
  const { primary, ...kinds } = options
  const input = h('input', {
    type: 'file',
    ...kinds,
    onchange: () => {
      const all = [...input.files!].map(file => ({
        name: file.webkitRelativePath || file.name,
        file,
      }))
      input.value = ''
      if (!all.length) return
      const names = all.map(({ name }) => name)
      take({
        files: all.filter(({ name }) => !isHidden(name)),
        leftOut: names.filter(name => isHidden(name) && isTheirs(name)),
      })
    },
  })
  const button = { class: primary ? 'primary' : null, onclick: () => input.click() }
  return [input, h('button', button, label)]
}
