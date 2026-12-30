import { refuse } from '../shared/errors'
import type { Updater } from '../update/updater'
import { settled } from './change'
import { type Answer, type Asked, input, json } from './http'

/** Updating, as far as the page needs it: the updater, and what puts another version in this one's
 * place. */
export interface Updating {
  updater: Updater
  leave: (id: string) => void
}

/** Does what the version screen asks for, at the addresses under /api/update. GitHub is asked for
 * something only by the last three: the branches, one branch's newest commit, and that commit's
 * files. */
export async function updateRoute(
  { updater }: Updating,
  request: Asked,
  url: URL,
): Promise<Answer> {
  const asked = `${request.method} ${url.pathname.slice('/api/update'.length)}`
  const texts = async (...names: string[]) => {
    const sent = await input(request)
    if (
      Object.keys(sent).length !== names.length ||
      !names.every(name => typeof sent[name] === 'string')
    ) {
      refuse(`send ${names.join(', ')}`)
    }
    return names.map(name => sent[name] as string)
  }
  if (asked === 'GET ') return json(await updater.state())
  if (asked === 'POST /copy') {
    return json({ copy: await updater.useCopy((await texts('copy'))[0]!) })
  }
  if (asked === 'POST /switch') {
    const [to] = await texts('to')
    await updater.usable(to!)
    await settled()
    return json({ to })
  }
  if (asked === 'POST /branches') return json(await updater.branches())
  if (asked === 'POST /newest') return json(await updater.newest((await texts('branch'))[0]!))
  if (asked === 'POST /prepare') {
    const [copy, branch, commit] = await texts('copy', 'branch', 'commit')
    await updater.prepare(copy!, branch!, commit!)
    return json({ ready: commit })
  }
  return refuse('not found', 404)
}
