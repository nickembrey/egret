/** Text of made-up quizzes. */

/** A true-or-false question, as a quiz's text has it. */
export const trueFalse = (
  id: string,
  { prompt = `Statement ${id} holds.`, answer = 'true', points = '1' } = {},
): string =>
  `:::true-false{id="${id}" prompt="${prompt}" answer="${answer}" points="${points}"}\n:::`

/** A question whose answer is a number, as a quiz's text has it. */
export const numeric = (
  id: string,
  { prompt = 'How many?', answer = '1', tolerance = '0' } = {},
): string =>
  `:::numeric{id="${id}" prompt="${prompt}" answer="${answer}" tolerance="${tolerance}"}\n:::`

/** A quiz's text: its title, and its parts with an empty line between them. */
export const lesson = (title: string, ...parts: string[]): string =>
  [`# ${title}`, ...parts].join('\n\n') + '\n'
