/** What the version screen asks for. GitHub is asked for something only by three of these: for the
 * branches, for one branch's newest commit, and for that commit's files. */
import { refuse } from '../../shared/errors'
import { type Asked, sentObject, type Updating } from '../asked'
import { lastChangeMade } from '../change'
import { answerJson, type PageAnswer } from '../http'

const updatingOf = ({ updating }: Asked): Updating => updating ?? refuse('not found', 404)
const updaterOf = (asked: Asked) => updatingOf(asked).updater

/** The texts a request sends, which are to be these and no others. */
async function sentTexts(asked: Asked, ...names: string[]): Promise<string[]> {
  const sent = await sentObject(asked)
  const exactly = Object.keys(sent).length === names.length
  if (!exactly || !names.every(name => typeof sent[name] === 'string')) {
    refuse(`send ${names.join(', ')}`)
  }
  return names.map(name => sent[name] as string)
}

export const show = async (asked: Asked) => answerJson(await updaterOf(asked).state())

export async function useCopy(asked: Asked) {
  const updater = updaterOf(asked)
  const [copy] = await sentTexts(asked, 'copy')
  return answerJson({ copy: await updater.useCopy(copy!) })
}

export const listBranches = async (asked: Asked) => answerJson(await updaterOf(asked).branches())

export async function newestOf(asked: Asked) {
  const updater = updaterOf(asked)
  const [branch] = await sentTexts(asked, 'branch')
  return answerJson(await updater.newest(branch!))
}

export async function prepare(asked: Asked) {
  const updater = updaterOf(asked)
  const [copy, branch, commit] = await sentTexts(asked, 'copy', 'branch', 'commit')
  await updater.prepare(copy!, branch!, commit!)
  return answerJson({ ready: commit })
}

/** Puts another version in this one's place. The page hears that it comes before this one ends. */
export async function switchTo(asked: Asked): Promise<PageAnswer> {
  const { updater, leave } = updatingOf(asked)
  const [to] = await sentTexts(asked, 'to')
  await updater.usable(to!)
  await lastChangeMade()
  return { ...answerJson({ to }), afterwards: () => leave(to!) }
}
