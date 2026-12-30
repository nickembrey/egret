/** What a part of the paper says. */
import type { Node } from 'prosemirror-model'

/** Words as they stand in a question or a listing: a value is named in brackets. */
export const wordsIn = (node: Node): string =>
  node.textBetween(0, node.content.size, '\n', value => `[[${value.attrs.name}]]`)
