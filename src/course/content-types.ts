/** What a browser may show of a class's files: PDFs, pictures and plain text, each as only that.
 * Everything else, a web page or an SVG picture included, is a download, so that no file added to a
 * class can act as Egret's page. */
const SHOWN_IN_BROWSER: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  ...Object.fromEntries(
    'txt md csv tsv log json c h cc cpp hpp cxx ino py java js ts css sql sh r m tex yml yaml'
      .split(' ')
      .map(ending => [ending, 'text/plain; charset=utf-8']),
  ),
}

export const DOWNLOAD = 'application/octet-stream'

export const contentTypeOf = (file: string): string => {
  const ending = /\.([a-z0-9]+)$/.exec(file.toLowerCase())?.[1] ?? ''
  return Object.hasOwn(SHOWN_IN_BROWSER, ending) ? SHOWN_IN_BROWSER[ending]! : DOWNLOAD
}
