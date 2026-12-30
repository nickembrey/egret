/** The files the walk through a course adds to it, all made up. */
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { zipSync } from 'fflate'
import PDFDocument from 'pdfkit'

const SAMPLE = fileURLToPath(new URL('../../tests/fixtures/sample-quiz', import.meta.url))

export async function makeUploads(folder) {
  const put = async (path, content) => {
    await mkdir(dirname(join(folder, path)), { recursive: true })
    await writeFile(join(folder, path), content)
  }
  await cp(SAMPLE, join(folder, 'counting-loops'), { recursive: true })
  await put('counting-loops/meta.json', '{"title":"Counting Loops"}')
  await put('Lab one/src/main.cpp', 'int main() {}')
  await put('Lab one/README.md', 'Read me')
  await put('Dotted/.DS_Store', 'x')
  await put('Dotted/.vscode/settings.json', '{}')
  await put('Dotted/a.txt', 'a')
  await put('For loops.pdf', await threePages())
  await put(
    'week3.zip',
    zipSync({
      'week-3/lesson.md': await readFile(join(SAMPLE, 'lesson.md')),
      'week-3/written-quiz-values.json': await readFile(join(SAMPLE, 'written-quiz-values.json')),
      'week-3/meta.json': Buffer.from('{"title":"Week three"}'),
    }),
  )
}

async function threePages() {
  const pdf = new PDFDocument()
  const parts = []
  pdf.on('data', part => parts.push(part))
  const ended = new Promise(done => pdf.on('end', done))
  pdf.text('one').addPage().text('two').addPage().text('three').end()
  await ended
  return Buffer.concat(parts)
}
