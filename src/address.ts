interface Link {
  type: string
  url?: string
  value?: string
  children?: Link[]
}

/** Whether a link says its own address and nothing else, as one that Markdown makes of an address
 * in the text does. On paper it is those words. A link with words of its own hides an address that
 * a paper cannot show. */
export function saysItsAddress(link: Link): boolean {
  const words = (node: Link): string => node.value ?? (node.children ?? []).map(words).join('')
  const said = words(link)
  return ['', 'http://', 'mailto:'].some(before => link.url === before + said)
}
