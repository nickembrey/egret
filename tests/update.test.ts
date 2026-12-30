import assert from 'node:assert/strict'
import { access, mkdir, mkdtemp, readFile, readdir, realpath, writeFile } from 'node:fs/promises'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { zipSync } from 'fflate'
import { sampleData } from './support'
import { refuseNewerFolder } from '../src/storage/data-folder'
import { parseCopyName } from '../src/update/github'
import { updater } from '../src/update/updater'
import { readChosenVersion, FIRST } from '../src/update/versions'
import { serve } from '../src/web/server'

// Updating is tested against a stand-in for GitHub that answers in place of `fetch`, with small
// programs that keep to what an update asks of a version: the package's name, its build, and what
// its program answers. They have no packages, so npm needs no network. The starter is run as it is
// on an instructor's computer, as a program of its own.

/** A program that serves a page saying `name`, and changes to the version asked for at /switch. */
const PROGRAM = (name: string, broken = '') => `
import { createServer } from 'node:http'
const [command] = process.argv.slice(2), port = process.argv.lastIndexOf('--port')
${broken}
if (command === 'serve') {
  const server = createServer((request, response) => {
    const to = new URL(request.url, 'http://x').searchParams.get('to')
    if (to) response.once('close', () => process.send({ switch: to }, () => process.exit()))
    response.end(JSON.stringify({ name: ${JSON.stringify(name)}, trouble: process.env.EGRET_TROUBLE }))
  })
  server.listen(Number(process.argv[port + 1]), '127.0.0.1', () => { process.send({ open: server.address().port }); console.log('open ' + server.address().port) })
  process.once('disconnect', () => process.exit())
}
`
const files = (program: string, more: Record<string, string> = {}): Record<string, string> => ({
  'package.json': JSON.stringify({
    name: 'egret',
    version: '0.1.0',
    scripts: { build: 'node build.mjs' },
  }),
  'package-lock.json': JSON.stringify({
    name: 'egret',
    version: '0.1.0',
    lockfileVersion: 3,
    requires: true,
    packages: { '': { name: 'egret', version: '0.1.0' } },
  }),
  'build.mjs': "import { cpSync } from 'node:fs'\ncpSync('src', 'dist', { recursive: true })\n",
  'src/program.mjs': program,
  ...more,
})
async function put(folder: string, content: Record<string, string>): Promise<void> {
  for (const [name, text] of Object.entries(content)) {
    await mkdir(dirname(join(folder, name)), { recursive: true })
    await writeFile(join(folder, name), text)
  }
}
/** Egret as first installed: a folder with a built program in it. */
async function installed(): Promise<string> {
  const first = await realpath(await mkdtemp(join(tmpdir(), 'egret-first-')))
  await put(first, { ...files(PROGRAM('first')), 'dist/program.mjs': PROGRAM('first') })
  return first
}

const COPY = 'someone/egret'
const sha = (digit: string) => digit.repeat(40)
/** GitHub as Egret asks it: each branch with its commit's files. Every address asked for is kept in
 * `asked`. */
function github(
  context: TestContext,
  branches: Record<string, { commit: string; files: Record<string, string> }>,
) {
  const asked: string[] = []
  const real = globalThis.fetch
  context.mock.method(globalThis, 'fetch', async (address: string | URL, options?: RequestInit) => {
    const url = new URL(address)
    if (url.host !== 'api.github.com') return real(address, options)
    asked.push(url.pathname)
    const path = url.pathname.replace(`/repos/${COPY}/`, '')
    const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status })
    if (path === 'branches') {
      return json(
        Object.entries(branches).map(([name, { commit }]) => ({ name, commit: { sha: commit } })),
      )
    }
    const branch = path.startsWith('branches/')
      ? branches[decodeURIComponent(path.slice(9))]
      : undefined
    if (branch) {
      return json({
        commit: {
          sha: branch.commit,
          commit: {
            message: 'A change\n\nWhy it was made',
            committer: { date: '2026-12-28T10:00:00Z' },
          },
        },
      })
    }
    const made = path.startsWith('zipball/')
      ? Object.values(branches).find(({ commit }) => commit === path.slice(8))
      : undefined
    if (made) {
      return new Response(
        zipSync(
          Object.fromEntries(
            Object.entries(made.files).map(([name, text]) => [
              `someone-egret-${made.commit.slice(0, 7)}/${name}`,
              new TextEncoder().encode(text),
            ]),
          ),
        ),
      )
    }
    return json({ message: 'Not Found' }, 404)
  })
  return asked
}
/** Everything in a folder, by path, with its content. */
async function whole(folder: string): Promise<Record<string, string>> {
  const found = (await readdir(folder, { recursive: true, withFileTypes: true })).filter(entry =>
    entry.isFile(),
  )
  return Object.fromEntries(
    await Promise.all(
      found.map(async entry => {
        const path = join(entry.parentPath, entry.name)
        return [path, await readFile(path, 'base64')] as const
      }),
    ),
  )
}
const gone = (path: string) =>
  access(path).then(
    () => false,
    () => true,
  )

test('a branch is fetched, built and checked beside the running version, and the data folder stays as it was', async context => {
  const first = await installed()
  const data = await sampleData()
  const before = await whole(data)
  const asked = github(context, { 'a/b': { commit: sha('a'), files: files(PROGRAM('next')) } })
  const updates = updater(data, { first, running: FIRST, trouble: '' })
  // No copy is taken for granted, and nothing is asked of GitHub before the instructor asks.
  await assert.rejects(updates.branches(), /which copy on GitHub/)
  assert.equal(await updates.useCopy(`https://github.com/${COPY}`), COPY)
  assert.deepEqual([(await updates.state()).copy, asked], [COPY, []])
  assert.deepEqual(await updates.branches(), [{ name: 'a/b', commit: sha('a') }])
  assert.deepEqual(await updates.newest('a/b'), {
    commit: sha('a'),
    title: 'A change',
    committed: '2026-12-28T10:00:00Z',
  })
  await updates.prepare(COPY, 'a/b', sha('a'))
  const { others, running, step } = await updates.state()
  assert.deepEqual(
    [running.id, step, others],
    [
      FIRST,
      null,
      [
        {
          id: sha('a'),
          copy: COPY,
          branch: 'a/b',
          commit: sha('a'),
          title: 'A change',
          committed: '2026-12-28T10:00:00Z',
        },
      ],
    ],
  )
  await updates.usable(sha('a'))
  // It is not used until it is asked for, and one built already is not fetched again.
  assert.deepEqual(await readChosenVersion(first), { current: FIRST, previous: null })
  await updates.prepare(COPY, 'a/b', sha('a'))
  assert.equal(asked.filter(path => path.includes('zipball')).length, 1)
  assert.deepEqual(await whole(data), before)
})

test('a version that cannot be had, built or started leaves nothing behind and says why', async context => {
  const first = await installed()
  const data = await sampleData()
  const lacksLock = files(PROGRAM('x'))
  delete lacksLock['package-lock.json']
  const branches = {
    main: { commit: sha('a'), files: files(PROGRAM('x')) },
    other: { commit: sha('b'), files: { 'package.json': '{"name":"something-else"}' } },
    unlocked: { commit: sha('c'), files: lacksLock },
    unbuilt: {
      commit: sha('d'),
      files: files(PROGRAM('x'), { 'build.mjs': "throw new Error('the build broke')" }),
    },
    refuses: {
      commit: sha('e'),
      files: files(
        PROGRAM(
          'x',
          "if (command === 'check') { console.error('egret: a later Egret has used the data folder'); process.exit(1) }",
        ),
      ),
    },
    outside: { commit: sha('f'), files: files(PROGRAM('x'), { '../../outside.txt': 'x' }) },
    newer: {
      commit: sha('1'),
      files: files(PROGRAM('x'), {
        'package.json': JSON.stringify({
          name: 'egret',
          version: '0.1.0',
          engines: { node: '>=99' },
          scripts: { build: 'node build.mjs' },
        }),
      }),
    },
  }
  github(context, branches)
  const updates = updater(data, { first, running: FIRST, trouble: '' })
  await updates.useCopy(COPY)
  const fails = async (branch: keyof typeof branches, why: RegExp) => {
    await assert.rejects(updates.prepare(COPY, branch, branches[branch].commit), why, branch)
    assert.deepEqual(
      [
        (await updates.state()).others,
        (await updates.state()).step,
        await gone(join(first, '.versions', `${branches[branch].commit}.new`)),
      ],
      [[], null, true],
      branch,
    )
  }
  await fails('other', /does not hold Egret/)
  await fails('unlocked', /packages of this version could not be installed\./)
  await fails('unbuilt', /could not be built\.\n[^]*the build broke/)
  await fails('refuses', /cannot be used here\.\negret: a later Egret has used the data folder/)
  await fails('outside', /outside its folder/)
  await fails('newer', /could not be installed\.\n[^]*EBADENGINE/)
  // What was shown is what is fetched: a branch that moved since, a copy that was changed since, or
  // a branch that is gone, is not.
  await assert.rejects(updates.prepare(COPY, 'main', sha('9')), /has changed on GitHub/)
  await assert.rejects(updates.prepare('else/egret', 'main', sha('a')), /was changed since/)
  await assert.rejects(updates.prepare(COPY, 'gone', sha('a')), /is not there, or is private/)
  await assert.rejects(updates.usable(sha('a')), /not on this computer/)
  // An Egret kept inside the data folder is not updated, since that would write there.
  await assert.rejects(
    updater(dirname(first), { first, running: FIRST, trouble: '' }).prepare(COPY, 'main', sha('a')),
    /inside the data folder/,
  )
})

test('one version is fetched at a time, and those no longer in use are cleared', async context => {
  const first = await installed()
  const data = await sampleData()
  github(context, {
    one: { commit: sha('a'), files: files(PROGRAM('one')) },
    two: { commit: sha('b'), files: files(PROGRAM('two')) },
  })
  const updates = updater(data, { first, running: FIRST, trouble: '' })
  await updates.useCopy(COPY)
  const making = updates.prepare(COPY, 'one', sha('a'))
  await assert.rejects(updates.prepare(COPY, 'two', sha('b')), /being fetched already/)
  await making
  await updates.prepare(COPY, 'two', sha('b'))
  assert.deepEqual(
    (await updates.state()).others.map(one => one.branch),
    ['two'],
  )
})

test('GitHub out of reach, or unwilling, is said as that', async context => {
  const updates = updater(await sampleData(), {
    first: await installed(),
    running: FIRST,
    trouble: '',
  })
  await updates.useCopy(COPY)
  let answer: () => Promise<Response>
  const answers = (next: typeof answer) => {
    answer = next
  }
  context.mock.method(globalThis, 'fetch', () => answer())
  answers(async () => {
    throw new TypeError('fetch failed', {
      cause: new Error('getaddrinfo ENOTFOUND api.github.com'),
    })
  })
  await assert.rejects(updates.branches(), /GitHub could not be reached: getaddrinfo/)
  answers(
    async () => new Response('{}', { status: 403, headers: { 'x-ratelimit-remaining': '0' } }),
  )
  await assert.rejects(updates.branches(), /try again in an hour/)
  answers(async () => new Response('{}', { status: 500 }))
  await assert.rejects(updates.branches(), /an error \(500\)/)
  answers(async () => new Response('{"message":"?"}'))
  await assert.rejects(updates.branches(), /does not understand/)
})

test('a copy is named by its owner and name, or its address, and by nothing else', () => {
  for (const said of [
    'a/b',
    ' a/b ',
    'https://github.com/a/b',
    'https://github.com/a/b.git',
    'https://github.com/a/b/',
  ]) {
    assert.equal(parseCopyName(said), 'a/b', said)
  }
  for (const said of [
    '',
    'a',
    'a/..',
    'a/.',
    'a/b/c',
    '../b',
    'https://example.com/a/b',
    'http://github.com/a/b',
    'a/b?x',
    'a/b#x',
    '-a/b',
    'a b/c',
  ]) {
    assert.throws(() => parseCopyName(said), /owner\/name/, said)
  }
})

test('a data folder that needs a later Egret is refused, and one that names no need is read', async () => {
  const data = await sampleData()
  await refuseNewerFolder(data)
  await writeFile(join(data, 'folder.json'), '{"needs":1}')
  await refuseNewerFolder(data)
  for (const [text, why] of [
    ['{"needs":2}', /a later Egret has used/],
    ['{"needs":"2"}', /does not say/],
    ['null', /does not say/],
    ['{', /does not say/],
  ] as const) {
    await writeFile(join(data, 'folder.json'), text)
    await assert.rejects(refuseNewerFolder(data), why, text)
  }
})

test('only the page of this run can ask for an update', async context => {
  const asked = github(context, {})
  const first = await installed()
  const left: string[] = []
  const { server, link } = await serve(await sampleData(), 0, undefined, {
    updater: updater(await sampleData(), { first, running: FIRST, trouble: '' }),
    leave: id => left.push(id),
  })
  try {
    const { run } = (await (await fetch(`${link}api/run`)).json()) as { run: string }
    const ask = async (path: string, headers: Record<string, string>, sent?: unknown) =>
      (
        await fetch(
          `${link}api/update${path}`,
          sent === undefined
            ? { headers }
            : { method: 'POST', headers, body: JSON.stringify(sent) },
        )
      ).status
    assert.deepEqual(
      [
        await ask('/copy', {}, { copy: COPY }),
        await ask('/copy', { 'x-egret': 'another run' }, { copy: COPY }),
        await ask('', {}),
      ],
      [403, 409, 409],
    )
    assert.equal(await gone(join(first, '.versions')), true)
    assert.deepEqual(
      [
        await ask('', { 'x-egret': run }),
        await ask('/branches', { 'x-egret': run }),
        await ask('/copy', { 'x-egret': run }, { copy: COPY, more: 'x' }),
        await ask('/copy', { 'x-egret': run }, { copy: COPY }),
      ],
      [200, 404, 400, 200],
    )
    // A version that is not here is not changed to.
    assert.deepEqual(
      [await ask('/switch', { 'x-egret': run }, { to: sha('a') }), left, asked],
      [400, [], []],
    )
  } finally {
    server.close()
  }
  // An Egret that offers no updates has none of these addresses.
  const without = await serve(await sampleData(), 0)
  try {
    const { run } = (await (await fetch(`${without.link}api/run`)).json()) as { run: string }
    assert.equal(
      (await fetch(`${without.link}api/update`, { headers: { 'x-egret': run } })).status,
      404,
    )
  } finally {
    without.server.close()
  }
})

test('the starter changes versions at the same address, keeps the choice, and returns when the other does not open', async () => {
  const first = await installed()
  const versions = {
    a: PROGRAM('a'),
    b: PROGRAM(
      'b',
      "if (command === 'serve') { process.send({ failed: 'it broke' }, () => process.exit(1)); await new Promise(() => setTimeout(() => {}, 5000)) }",
    ),
    c: PROGRAM(
      'c',
      "if (command === 'serve') await new Promise(() => setTimeout(() => {}, 60000))",
    ),
  }
  for (const [name, program] of Object.entries(versions)) {
    await put(join(first, '.versions', sha(name)), { 'dist/program.mjs': program })
  }
  const script = join(first, 'run.mjs')
  await writeFile(
    script,
    `import { start } from ${JSON.stringify(new URL('./start.mjs', import.meta.url).href)}\nprocess.exitCode = await start(${JSON.stringify(first)}, process.argv.slice(2), 1500)\n`,
  )
  const begin = async (...args: string[]) => {
    const child = spawn(process.execPath, [script, ...args], {
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    const ended = new Promise<number | null>(resolve => child.once('close', resolve))
    let printed = ''
    child.stdout.setEncoding('utf8').on('data', (text: string) => {
      printed += text
    })
    const opened = async () => {
      for (;;) {
        const port = /open (\d+)/.exec(printed)?.[1]
        if (port) return port
        await new Promise(resolve => setTimeout(resolve, 20))
      }
    }
    return { child, ended, opened }
  }
  const { child, ended, opened } = await begin('serve', '--port', '0')
  const address = `http://127.0.0.1:${await opened()}/`
  const now = async (name: string): Promise<{ name: string; trouble: string }> => {
    for (let tries = 0; tries < 400; tries++) {
      const page = await fetch(address).then(
        answer => answer.json() as Promise<{ name: string; trouble: string }>,
        () => null,
      )
      if (page?.name === name) return page
      await new Promise(resolve => setTimeout(resolve, 25))
    }
    throw new Error(`${name} did not come`)
  }
  const change = async (to: string) => {
    await fetch(`${address}?to=${to}`)
    while (
      await fetch(address).then(
        () => true,
        () => false,
      )
    ) {
      await new Promise(resolve => setTimeout(resolve, 5))
    }
  }
  try {
    await now('first')
    await change(sha('a'))
    assert.equal((await now('a')).trouble, '')
    assert.deepEqual(await readChosenVersion(first), { current: sha('a'), previous: FIRST })
    // One that ends at once, and one that never opens: the version before is back, says why, and
    // stays the chosen one.
    await change(sha('b'))
    assert.match((await now('a')).trouble, /not started: it broke\. The version that ran before/)
    await change(sha('c'))
    assert.match((await now('a')).trouble, /did not open in time/)
    assert.deepEqual(await readChosenVersion(first), { current: sha('a'), previous: FIRST })
  } finally {
    child.kill('SIGTERM')
  }
  await ended
  // Stopped from outside, it leaves nothing running.
  await assert.rejects(fetch(address))
  // Back goes to the version before, without starting the one now chosen, and back again.
  assert.equal(await (await begin('back')).ended, 0)
  assert.deepEqual(await readChosenVersion(first), { current: FIRST, previous: sha('a') })
  assert.equal(await (await begin('back')).ended, 0)
  assert.deepEqual(await readChosenVersion(first), { current: sha('a'), previous: FIRST })
})

test('Egret as it is built here passes the check an update makes of a version before using it', async () => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const data = await sampleData()
  execFileSync(process.execPath, ['build.mjs'], { cwd: root, stdio: 'ignore' })
  const { status, stderr } = spawnSync(
    process.execPath,
    [join(root, 'dist', 'program.mjs'), 'check', '--data', data],
    { encoding: 'utf8', timeout: 30_000 },
  )
  assert.deepEqual([status, stderr], [0, ''])
})
