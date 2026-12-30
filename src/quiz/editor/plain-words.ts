/** Which words can stand in a quiz's text as they are. In a quiz whose papers draw values any
 * others stand beside its values instead, as Praxis has them, and plain words stand in the text. */

export const standsAsPrompt = (words: string): boolean =>
  !/["}\n]/.test(words) &&
  !/&(?:#\d+|#x[\da-f]+|\w+);/i.test(words) &&
  !/\\[!-/:-@[-`{-~]/.test(words)

export const standsAsChoice = (words: string): boolean =>
  !/[\n\\`*_~<]|https?:|www\.|\S@\S|!?\[[^\]]*\](?!\])\(|&\w+;|^\s*(?:[-+>#|]|\d+[.)]|\[[ xX]\])/.test(
    words,
  )

/** What is left of some words when only letters, digits and plain signs are kept. */
export const toPlainWords = (words: string, otherwise: string): string =>
  words
    .replace(/[^\p{L}\p{N} ,.?()=+/-]+/gu, ' ')
    .replace(/^[\s\d.)+-]+/, '')
    .replace(/\s+/g, ' ')
    .trim() || otherwise
