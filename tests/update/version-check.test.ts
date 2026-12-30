import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { sampleData } from '../support/data'

// Before an update uses a version, it runs that version's own `check` command, which says whether
// it starts and can read the data folder.

test('Egret as it is built here passes the check', async () => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  execFileSync(process.execPath, ['build.mjs'], { cwd: root, stdio: 'ignore' })
  const program = join(root, 'dist', 'program.mjs')
  const { status, stderr } = spawnSync(
    process.execPath,
    [program, 'check', '--data', await sampleData()],
    { encoding: 'utf8', timeout: 30_000 },
  )
  assert.deepEqual([status, stderr], [0, ''])
})
