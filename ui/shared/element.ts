/** Builds the page's elements. */

/** What can stand in an element. Null, undefined and false show nothing. */
export type Child = Node | string | number | null | undefined | false | void | readonly Child[]

type Attribute = string | number | boolean | null | undefined | ((event: never) => unknown)

export type Attributes = Record<string, Attribute>

/** Builds an element: h('button', { onclick }, 'Print'). Text is always set as text, never as
 * HTML. */
export function h<Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag,
  attributes: Attributes = {},
  ...children: Child[]
): HTMLElementTagNameMap[Tag] {
  const element = document.createElement(tag)
  for (const [name, value] of Object.entries(attributes)) {
    if (typeof value === 'function') {
      element.addEventListener(name.slice('on'.length), value as EventListener)
    } else if (value === true) {
      element.setAttribute(name, '')
    } else if (value !== false && value !== null && value !== undefined) {
      element.setAttribute(name, String(value))
    }
  }
  element.append(...nodesIn(children))
  return element
}

/** What there is to show in what is given, in order. */
export function nodesIn(children: Child): (Node | string)[] {
  if (children === null || children === undefined || children === false) return []
  if (children instanceof Node) return [children]
  return Array.isArray(children) ? children.flatMap(nodesIn) : [String(children)]
}
