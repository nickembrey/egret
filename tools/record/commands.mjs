/** Every command as it is typed, with what it takes and what it refuses. Updating from GitHub has
 * tests of its own. */
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { answer, printedPages, zipOf } from './handed-in.mjs'

/** Quizzes no papers can be made of, each for a reason of its own. */
const REFUSED_QUIZZES = [
  'empty',
  'written',
  'broken',
  'twice',
  'link',
  'picture',
  'formula',
  'formula-asked',
  'diagram',
  'aligned',
  'nested',
  'ticks',
  'quoted',
  'wide',
  'html',
  'foreign',
  'huge',
  'undefined',
  'uneven',
  'circular',
  'not-json',
  'bad-title',
  'nowhere',
  '../quizzes/plain',
]

const REFUSED_PARTS = [
  'arrays',
  'arrays:9',
  'arrays:0',
  'arrays:1,1',
  'arrays:1,2',
  'nowhere:1',
  'link:1',
  'loose:1',
]

/** Changes of the grading of the sample, some of them refused. */
const REGRADINGS = [
  ['points:division=5', 'tolerance:loop-count=1'],
  ['points:division=5'],
  ['answer:division=5'],
  ['from:division=quotient'],
  ['answer:keyword=0', 'answer:while-zero=false'],
  ['formula:last=count * step'],
  ['formula:last=count *'],
  ['formula:nothing=1'],
  ['formula:limit=1'],
  ['points:nothing=1'],
  ['points:division=-1'],
  ['points:division=x'],
  ['answer:division=x'],
  ['answer:keyword=9'],
  ['answer:keyword=true'],
  ['answer:while-zero=1'],
  ['tolerance:keyword=1'],
  ['from:division=nothing'],
  ['from:keyword=count'],
  ['points:division=1', 'points:division=2'],
  ['division=2'],
  ['points:__proto__=1'],
]

export async function recordCommands(egret) {
  await listing(egret)
  const codes = await printing(egret)
  await reading(egret, codes)
  await regrading(egret, codes)
  await egret.command('check')
  await egret.command('quizzes')
}

async function listing(egret) {
  await egret.command()
  await egret.command('--help')
  await egret.command('dance')
  await egret.command('quizzes')
  for (const quiz of ['arrays', 'everything', 'plain', 'loose', 'link', 'broken', 'nowhere']) {
    await egret.command('headings', quiz)
  }
  await egret.command('headings')
  await egret.command('serve', '--port', 'x')
  await egret.command('update', '--copy', 'not a copy')
}

function codeIn(said) {
  const code = /Printing (\w{4})/.exec(said)?.[1]
  if (!code) throw new Error(`no papers were made: ${said}`)
  return code
}

async function printing(egret) {
  const sample = codeIn(await egret.command('print', 'sample-quiz', '--copies', '3'))
  const everything = codeIn(await egret.command('print', 'everything', '--copies', '2', '--duplex'))
  const exam = codeIn(
    await egret.command(
      'exam',
      'arrays:2,6',
      'plain:2',
      'everything:2',
      '--title',
      'Midterm',
      '--copies',
      '2',
    ),
  )
  for (const quiz of ['symbols', 'fenced', 'loose', 'plain', 'arrays']) {
    await egret.command('print', quiz, '--copies', '1')
  }
  for (const quiz of REFUSED_QUIZZES) await egret.command('print', quiz, '--copies', '1')
  for (const copies of ['0', '501', 'many']) {
    await egret.command('print', 'plain', '--copies', copies)
  }
  await egret.command('print', 'plain')
  for (const part of REFUSED_PARTS) {
    await egret.command('exam', part, '--title', 'Exam', '--copies', '1')
  }
  await egret.command('exam', 'arrays:1', 'arrays:2', '--title', 'Exam', '--copies', '1')
  await egret.command('exam', 'arrays:1', '--title', ' ', '--copies', '1')
  await egret.command('exam', 'arrays:1', '--copies', '1')
  return { sample, everything, exam }
}

/** Reads one paper of each printing: the sample's as pictures, the exam's in a zip file with a file
 * that is no scan. */
async function reading(egret, { sample, everything, exam }) {
  const at = name => join(egret.data, '..', name)
  await writeFile(join(egret.data, 'roster.txt'), 'Wren Abbott\nOkafor, Mina\n\nDev Marlowe\n')
  const written = {
    name: 'Wren Abbott',
    instead: {
      'loop-count': '4',
      'loop-last': '12',
      division: '5',
      keyword: [1],
      'while-zero': [1],
    },
  }
  const sides = (await printedPages(egret.data, sample)).filter(side => side.paper === 1)
  for (const side of sides) {
    answer(side, [], written)
    await writeFile(at(`page-${side.page}.png`), side.canvas.toBuffer('image/png'))
  }
  await egret.command('read', at('page-1.png'), at('page-2.png'), at('nowhere.png'))
  const first = (await printedPages(egret.data, exam))[0]
  answer(first, [], {
    name: 'Mina Okafor',
    instead: Object.fromEntries(
      first.boxes.map(box => [box.key, box.kind === 'numeric' ? '7' : [0]]),
    ),
  })
  await writeFile(
    at('scans.zip'),
    zipOf({
      'one/exam.png': first.canvas.toBuffer('image/png'),
      'notes.txt': Buffer.from('no scan'),
    }),
  )
  await egret.command('read', at('scans.zip'), '--no-names')
  await egret.command('read', join(egret.data, 'printings', everything, 'papers.pdf'))
  await egret.command('read', join(egret.data, 'roster.txt'))
  await egret.command('read')
  for (const code of [sample, exam, everything, 'ZZZZ', 'zz']) await egret.command('grades', code)
  await egret.command('grades')
}

async function regrading(egret, { sample, everything, exam }) {
  for (const [code, quiz] of [
    [sample, 'sample-quiz'],
    [everything, 'everything'],
    [exam, 'arrays'],
    [sample, 'arrays'],
    ['ZZZZ', 'arrays'],
  ]) {
    await egret.command('regrade', code, quiz)
  }
  for (const change of REGRADINGS) await egret.command('regrade', sample, 'sample-quiz', ...change)
  await egret.command(
    'regrade',
    everything,
    'everything',
    'answer:half=3',
    'tolerance:half=0',
    'points:part-1=0.1',
    'points:part-2=0.2',
  )
  await egret.command('regrade', exam, 'arrays', 'formula:top=size')
  await egret.command('regrade', sample)
  for (const code of [sample, exam]) await egret.command('grades', code)
  await egret.command('regrade', sample, 'sample-quiz')
}
