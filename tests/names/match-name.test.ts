import assert from 'node:assert/strict'
import test from 'node:test'
import { matchStudent } from '../../src/names/match-name'

// Made-up names, some of them easy to take for one another.
const ROSTER = [
  'Ada Example',
  'Adam Example',
  'José Hernández',
  "Renée O'Connor",
  'Mary-Kate Smith-Jones',
  'Li Wei',
  'Wei Li',
  'Dana Sample',
  'Dane Sample',
  'Bo Xu',
]

/** Checks which student of a roster each reading is taken to be, or that it is nobody. */
function readingsMean(students: Record<string, string | null>, roster = ROSTER): void {
  for (const [read, student] of Object.entries(students)) {
    assert.equal(matchStudent(read, roster), student, read)
  }
}

test("a reading with a student's words is that student, whatever the capitals and accents", () => {
  readingsMean({
    'Ada Example': 'Ada Example',
    'JOSE HERNANDEZ': 'José Hernández',
    'josé hernández': 'José Hernández',
  })
})

test('the words may come in any order, with their punctuation or without it', () => {
  readingsMean({
    'Hernández, José': 'José Hernández',
    'Hernandez Jose': 'José Hernández',
    'Renee OConnor': "Renée O'Connor",
    'mary kate smith jones': 'Mary-Kate Smith-Jones',
    'Smith-Jones, Mary-Kate': 'Mary-Kate Smith-Jones',
  })
})

test('a roster kept family name first means the same names, wherever a suffix is put', () => {
  readingsMean({ 'Jose Hernandez': 'Hernández, José' }, ['Hernández, José', 'Example, Ada'])
  const james = 'Smith, James Jr.'
  readingsMean({ 'James Smith Jr.': james, 'James Smith Jr': james }, [james])
  readingsMean({ 'Juan de la Cruz Jr.': 'de la Cruz, Juan Jr.' }, [
    'de la Cruz, Juan Jr.',
    'Juan de la Cruz Sr.',
  ])
})

test('capitals and small letters of every alphabet are the same letters', () => {
  readingsMean({ 'ALİ YILDIRIM': 'Ali Yıldırım' }, ['Ali Yıldırım'])
  // ß has a capital of its own, ẞ, and is also written out as SS.
  readingsMean({ 'Anna Groß': 'ANNA GROẞ' }, ['ANNA GROẞ', 'Anna Grohs'])
  readingsMean({ 'ANNA WEISS': 'Anna Weiß' }, ['Anna Weiß'])
  readingsMean({ 'Anna Weiß': 'Weiss, Anna' }, ['Weiss, Anna'])
})

test('apostrophes of every kind are the same, and so is an accent typed for one', () => {
  readingsMean({ 'O’Connor Renee': 'Renée OʼConnor' }, ['Renée OʼConnor'])
  readingsMean({ 'O´Connor Renee': "Renée O'Connor" })
})

test('letters typed in a wide form are the letters they stand for', () => {
  readingsMean({ 'Ｌｉ　Ｗｅｉ': 'Li Wei' }, ['Li Wei'])
})

test('full stops part initials, so A.L. is A. L. and not Al', () => {
  readingsMean({ 'A.L. Green': 'A. L. Green', 'Al Green': 'Al Green' }, ['A. L. Green', 'Al Green'])
})

test('any other reading is the student whose name is the fewest letters away', () => {
  readingsMean({ 'Ada Exampel': 'Ada Example', 'Josè Hernandes': 'José Hernández' })
})

test('words run together, or left out on the paper or in the reading, count for nothing', () => {
  readingsMean({
    AdaExample: 'Ada Example',
    'MaryKate Smith-Jones': 'Mary-Kate Smith-Jones',
    Renée: "Renée O'Connor",
    'Mary-Kate': 'Mary-Kate Smith-Jones',
  })
  // Whichever of the words comes first, and whichever is left out.
  readingsMean(
    { 'Diaz Anna': 'Ana Maria Diaz', 'Ana Dias': 'Ana Maria Diaz', 'Bo Rios Q': 'Rios, Bo' },
    ['Ana Maria Diaz', 'Rios, Bo', 'Cy Teller'],
  )
})

test('a reading as close to one student as to another is nobody', () => {
  readingsMean({ 'Dan Sample': null, Example: null, Sample: null })
})

test('a reading with more than two in five of its letters off is nobody', () => {
  readingsMean({ 'Bo Rios': null, 'Quentin Zbrowski': null, 'Bo Ng': null })
})

test('nobody is found for an empty reading, or on an empty roster', () => {
  readingsMean({ '  ': null })
  readingsMean({ 'Ada Example': null }, [])
})

test('the student whose words were read is offered over one whose name merely holds them', () => {
  readingsMean({ 'Bao Tran': 'Bao Tran' }, ['Bao Tran Le', 'Bao Tran'])
})

test('a line of very many words, which is no name, takes no time to speak of', () => {
  readingsMean({ 'Ada Exampel': 'Ada Example' }, ['a '.repeat(90), 'Ada Example'])
})

test('two lines that differ at all are two students, and the very same line twice is one', () => {
  readingsMean({ 'Bo Xu': 'Bo Xu' }, [...ROSTER, 'Bo Xu'])
  // Lines with the same words, one with the family name first, or with a space at its end.
  readingsMean({ 'Jose Hernandez': null }, [...ROSTER, 'HERNANDEZ, JOSE'])
  readingsMean({ 'ANA PEÑA': null }, ['Ana Peña', 'Ana Peña '])
})

test('of students with the same words, the one written just as read is meant, or nobody', () => {
  readingsMean({ 'Ana Peña': 'Ana Peña', 'Ana Pena': 'Ana Pena', 'ana pena': null }, [
    'Ana Pena',
    'Ana Peña',
  ])
  // ß and ss are the same, so a reading in capitals could be either.
  readingsMean({ 'ANNA WEISS': null, 'Anna Weiß': 'Anna Weiß' }, ['Anna Weiß', 'Anna Weiss'])
})

test('of students with the same words in another order, the order read decides', () => {
  readingsMean({
    'Li Wei': 'Li Wei',
    'Wei Li': 'Wei Li',
    'LI WEI': 'Li Wei',
    // A comma, in any form, puts the family name first.
    'Wei, Li': 'Li Wei',
    'Wei，Li': 'Li Wei',
  })
})
