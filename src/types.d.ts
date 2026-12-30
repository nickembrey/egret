/** What Egret uses of the font package, which says nothing of its types. */
declare module 'fontkit' {
  export function create(font: Uint8Array): { hasGlyphForCodePoint(code: number): boolean }
}
