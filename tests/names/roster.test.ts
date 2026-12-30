import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { loadRoster, rosterForScreen, saveRoster } from '../../src/names/roster'
import { sampleData } from '../support/data'

const rosterFile = (data: string) => join(data, 'roster.txt')

/** Saves a list as a screen does that has just read the one in the folder. */
const saveAnew = async (data: string, students: unknown) =>
  saveRoster(data, (await rosterForScreen(data)).fingerprint, students)

test('a folder without a roster has no students', async () => {
  assert.deepEqual((await rosterForScreen(await sampleData())).students, [])
})

test('the list is saved as roster.txt, a student on each line, without spare spaces', async () => {
  const data = await sampleData()
  await saveAnew(data, ['Abbott, Wren', '', '  Sol\tHartwell ', 'Ana Peña'])
  assert.equal(await readFile(rosterFile(data), 'utf8'), 'Abbott, Wren\nSol Hartwell\nAna Peña\n')
})

test('a list changed by hand since the screen read it is not written over', async () => {
  const data = await sampleData()
  await saveAnew(data, ['Ana Peña'])
  const { fingerprint } = await rosterForScreen(data)
  await writeFile(rosterFile(data), 'Mina Okafor\r\n')
  await assert.rejects(saveRoster(data, fingerprint, ['Sol Hartwell']), /changed elsewhere/)
  assert.deepEqual(await loadRoster(data), ['Mina Okafor'])
})

test('what is no list of names is refused, and the list there is kept', async () => {
  const data = await sampleData()
  await writeFile(rosterFile(data), 'Mina Okafor\r\n')
  for (const wrong of ['Sol Hartwell', [7], ['a'.repeat(201)], undefined]) {
    await assert.rejects(saveAnew(data, wrong))
  }
  assert.deepEqual(await loadRoster(data), ['Mina Okafor'])
})
