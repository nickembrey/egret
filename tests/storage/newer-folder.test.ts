import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { refuseNewerFolder } from '../../src/storage/data-folder'
import { sampleData } from '../support/data'

/** A data folder whose `folder.json`, which says what Egret it needs, has this text. */
async function dataThatSays(text: string): Promise<string> {
  const data = await sampleData()
  await writeFile(join(data, 'folder.json'), text)
  return data
}

test('a data folder that needs nothing later than this Egret, or names no need, is read', async () => {
  await refuseNewerFolder(await sampleData())
  await refuseNewerFolder(await dataThatSays('{"needs":1}'))
})

test('a data folder that needs a later Egret is refused', async () => {
  const data = await dataThatSays('{"needs":2}')
  await assert.rejects(refuseNewerFolder(data), /a later Egret has used/)
})

test('a data folder whose need cannot be understood is refused', async () => {
  for (const text of ['{"needs":"2"}', 'null', '{']) {
    await assert.rejects(refuseNewerFolder(await dataThatSays(text)), /does not say/, text)
  }
})
