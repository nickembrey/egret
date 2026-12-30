import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { makeNewFolder } from '../../src/storage/data-folder'
import { emptyFolder } from '../support/data'

test('a new folder is made once, and the second time its name is taken', async () => {
  const data = await emptyFolder()
  assert.equal(await makeNewFolder(data, 'fresh', 'one'), true)
  assert.equal(await makeNewFolder(data, 'fresh', 'one'), false)
})

test('a file where a folder on the way belongs is an error, not a name that is taken', async () => {
  const data = await emptyFolder()
  await writeFile(join(data, 'in-the-way'), 'a file')
  await assert.rejects(makeNewFolder(data, 'in-the-way', 'one'), /EEXIST|ENOTDIR/)
})
