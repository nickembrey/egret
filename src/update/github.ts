/** What Egret asks of GitHub, and only when the instructor asks for it: the branches of the copy of
 * Egret's code that it is updated from, the newest commit of one of them, and the files of that
 * commit. It sends nothing but those questions. */
import { messageOf } from '../shared/errors'

/** A branch of a copy, with its newest commit. */
export interface Branch {
  name: string
  commit: string
}

export interface Commit {
  commit: string
  title: string
  committed: string
}

/** A copy as `owner/name`, from that or from its address on GitHub. */
export function parseCopyName(said: string): string {
  const [, copy] =
    /^(?:https:\/\/github\.com\/)?([a-z\d](?:[a-z\d-]{0,38})\/(?!\.{1,2}(?:\.git)?\/?$)[\w.-]{1,100}?)(?:\.git)?\/?$/i.exec(
      said.trim(),
    ) ?? []
  if (!copy) throw new Error('name the copy as owner/name, as in its address on github.com')
  return copy
}

/** What a download of Egret's code may come to. */
const MOST_DOWNLOADED_BYTES = 200_000_000

async function askGitHub(copy: string, path: string, wait: number): Promise<Response> {
  const response = await fetch(`https://api.github.com/repos/${copy}${path}`, {
    headers: { accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(wait),
  }).catch((error: Error) => {
    throw new Error(`GitHub could not be reached: ${whyNoAnswer(error)}`)
  })
  if (response.ok) return response
  await response.body?.cancel()
  if (response.status === 404) {
    throw new Error(
      `GitHub shows no such thing at ${copy}: the copy or its branch is not there, or is private`,
    )
  }
  if (
    response.status === 429 ||
    (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0')
  ) {
    throw new Error(
      'GitHub answers only so many questions an hour from one place, and that many were asked; try again in an hour',
    )
  }
  throw new Error(`GitHub answered with an error (${response.status})`)
}

function whyNoAnswer(error: Error): string {
  if (error.name === 'TimeoutError') return 'it took too long to answer'
  return error.cause instanceof Error ? error.cause.message : error.message
}

const COMMIT = /^[0-9a-f]{40}$/

const unexpected = (): never => {
  throw new Error('GitHub answered with something Egret does not understand')
}

export async function fetchBranches(copy: string): Promise<Branch[]> {
  const branches: Branch[] = []
  for (let page = 1; ; page++) {
    const some = (await (
      await askGitHub(copy, `/branches?per_page=100&page=${page}`, 30_000)
    ).json()) as { name?: unknown; commit?: { sha?: unknown } }[]
    if (!Array.isArray(some)) return unexpected()
    for (const { name, commit } of some) {
      branches.push(
        typeof name === 'string' && typeof commit?.sha === 'string' && COMMIT.test(commit.sha)
          ? { name, commit: commit.sha }
          : unexpected(),
      )
    }
    if (some.length < 100) return branches
  }
}

/** The newest commit of a branch. */
export async function fetchNewestCommit(copy: string, branch: string): Promise<Commit> {
  const { commit } = (await (
    await askGitHub(copy, `/branches/${encodeURIComponent(branch)}`, 30_000)
  ).json()) as {
    commit?: { sha?: unknown; commit?: { message?: unknown; committer?: { date?: unknown } } }
  }
  const { message, committer } = commit?.commit ?? {}
  if (
    typeof commit?.sha !== 'string' ||
    !COMMIT.test(commit.sha) ||
    typeof message !== 'string' ||
    typeof committer?.date !== 'string'
  ) {
    return unexpected()
  }
  return { commit: commit.sha, title: message.split('\n')[0]!, committed: committer.date }
}

/** The files of a commit, as the zip file GitHub makes of them. */
export async function fetchFiles(copy: string, commit: string): Promise<Uint8Array> {
  const response = await askGitHub(copy, `/zipball/${commit}`, 600_000)
  const parts: Uint8Array[] = []
  let size = 0
  try {
    for await (const part of response.body as unknown as AsyncIterable<Uint8Array>) {
      size += part.length
      if (size > MOST_DOWNLOADED_BYTES) throw new Error('it is larger than Egret should ever be')
      parts.push(part)
    }
  } catch (error) {
    throw new Error(`the download from GitHub did not finish: ${messageOf(error)}`)
  }
  return Buffer.concat(parts)
}
