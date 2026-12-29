export type QuestionTextPart = { kind: 'text' | 'formula'; value: string }

/** A question's prompt or choice as plain text and the LaTeX between double
 * dollar signs. Dollar signs that enclose no formula are ordinary text. */
export function questionTextParts(text: string): QuestionTextPart[] {
  return text.split(/(\$\$[^$]*[^$\s][^$]*\$\$)/).flatMap((value, index): QuestionTextPart[] =>
    index % 2 ? [{ kind: 'formula', value: value.slice(2, -2).trim() }] : value ? [{ kind: 'text', value }] : [])
}
