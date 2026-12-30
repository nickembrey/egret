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

/** Scripts written right to left, whose words would print in the wrong order. */
const RIGHT_TO_LEFT =
  /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Samaritan}\p{Script=Mandaic}\p{Script=Adlam}]/u

/** A character the font it is drawn in lacks would print as an empty box, so it is refused by name.
 */
export function requirePrintable(text: string, font: FontName): void {
  const backwards = RIGHT_TO_LEFT.exec(text)?.[0]
  if (backwards) {
    throw new Error(
      `the quiz text is written right to left ("${backwards}"), which Egret cannot print in order`,
    )
  }
  const has = charactersOf(font)
  const lacking = [...text].find(
    character => character !== '\n' && !has.hasGlyphForCodePoint(character.codePointAt(0)!),
  )
  if (lacking !== undefined) {
    const code = lacking.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')
    throw new Error(
      `the quiz text has a character Egret's fonts cannot print: "${lacking}" (U+${code})`,
    )
  }
}

interface Characters {
  hasGlyphForCodePoint(code: number): boolean
}

const charactersRead = new Map<FontName, Characters>()

function charactersOf(font: FontName): Characters {
  let characters = charactersRead.get(font)
  if (!characters) {
    characters = create(readFileSync(join(fontFolder, FONT_FILES[font])))
    charactersRead.set(font, characters)
  }
  return characters
}

export function fontOf({ code, bold, italic }: Inline): FontName {
  if (code) return bold ? 'monoBold' : 'mono'
  if (bold) return italic ? 'boldItalic' : 'bold'
  return italic ? 'italic' : 'body'
}
