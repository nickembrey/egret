/** A stand-in for GitHub, which answers in place of `fetch`, so that no test uses the network. */
import type { TestContext } from 'node:test'
import { zipSync } from 'fflate'

/** The copy of Egret's code that the stand-in holds. */
export const COPY = 'someone/egret'

/** The full name of a made-up commit, which is one digit over and over. */
export const commitOf = (digit: string): string => digit.repeat(40)

/** Branches by name, each with its newest commit and the files of that commit. */
export type Branches = Record<string, { commit: string; files: Record<string, string> }>

/** Answers what is asked of GitHub until the test ends, and nothing else. The list it returns grows
 * by the path of each question. */
export function standInForGitHub(t: TestContext, branches: Branches): string[] {
  const asked: string[] = []
  const realFetch = globalThis.fetch
  t.mock.method(globalThis, 'fetch', async (address: string | URL, options?: RequestInit) => {
    const url = new URL(address)
    if (url.host !== 'api.github.com') return realFetch(address, options)
    asked.push(url.pathname)
    return answerTo(url.pathname.replace(`/repos/${COPY}/`, ''), branches)
  })
  return asked
}

function answerTo(question: string, branches: Branches): Response {
  if (question === 'branches') return Response.json(listOf(branches))
  const [kind, name = ''] = question.split('/')
  const branch = branches[decodeURIComponent(name)]
  if (kind === 'branches' && branch) return Response.json(newestOf(branch.commit))
  const wanted = Object.values(branches).find(({ commit }) => commit === name)
  if (kind === 'zipball' && wanted) return new Response(zipOf(name, wanted.files))
  return Response.json({ message: 'Not Found' }, { status: 404 })
}

const listOf = (branches: Branches) =>
  Object.entries(branches).map(([name, { commit }]) => ({ name, commit: { sha: commit } }))

const newestOf = (commit: string) => ({
  commit: {
    sha: commit,
    commit: {
      message: 'A change\n\nWhy it was made',
      committer: { date: '2026-12-28T10:00:00Z' },
    },
  },
})

/** GitHub puts the files of a commit in one folder, named for the copy and the commit. */
function zipOf(commit: string, files: Record<string, string>): Uint8Array {
  const folder = `someone-egret-${commit.slice(0, 7)}`
  const text = new TextEncoder()
  return zipSync(
    Object.fromEntries(
      Object.entries(files).map(([name, content]) => [`${folder}/${name}`, text.encode(content)]),
    ),
  )
}
