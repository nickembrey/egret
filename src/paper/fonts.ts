/** The fonts of a paper, and which characters they can print. */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { create } from 'fontkit'
import type { Inline } from '../quiz/inlines'

const packages = createRequire(import.meta.url)

export const fontFolder = join(dirname(packages.resolve('dejavu-fonts-ttf/package.json')), 'ttf')

export const FONT_FILES = {
  body: 'DejaVuSans.ttf',
  bold: 'DejaVuSans-Bold.ttf',
  italic: 'DejaVuSans-Oblique.ttf',
  boldItalic: 'DejaVuSans-BoldOblique.ttf',
  mono: 'DejaVuSansMono.ttf',
  monoBold: 'DejaVuSansMono-Bold.ttf',
} as const

type FontName = keyof typeof FONT_FILES

/** The file of a font papers are set in, for a page that shows a paper as it is printed. Any other
 * name has none. */
export const fontFile = (name: string): string | null =>
  (Object.values(FONT_FILES) as string[]).includes(name) ? join(fontFolder, name) : null

const charactersIn = new Map<FontName, { hasGlyphForCodePoint(code: number): boolean }>()

/** A character the font it is drawn in lacks would print as an empty box, so it is refused by name.
 */
const RIGHT_TO_LEFT =
  /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Samaritan}\p{Script=Mandaic}\p{Script=Adlam}]/u

export function requirePrintable(text: string, font: FontName) {
  if (!charactersIn.has(font)) {
    charactersIn.set(font, create(readFileSync(join(fontFolder, FONT_FILES[font]))))
  }
  // Text written right to left would print with its words in the wrong order.
  const backwards = RIGHT_TO_LEFT.exec(text)?.[0]
  if (backwards) {
    throw new Error(
      `the quiz text is written right to left ("${backwards}"), which Egret cannot print in order`,
    )
  }
  for (const character of text) {
    const code = character.codePointAt(0)!
    if (code === 10) continue
    if (!charactersIn.get(font)!.hasGlyphForCodePoint(code)) {
      throw new Error(
        `the quiz text has a character Egret's fonts cannot print: "${character}" (U+${code.toString(16).toUpperCase().padStart(4, '0')})`,
      )
    }
  }
}

export function fontOf(run: Inline): FontName {
  if (run.code) return run.bold ? 'monoBold' : 'mono'
  return run.bold ? (run.italic ? 'boldItalic' : 'bold') : run.italic ? 'italic' : 'body'
}
