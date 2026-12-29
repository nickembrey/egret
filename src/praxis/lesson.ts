/**
 * Lesson question parser + grader.
 *
 * Source of truth for question/directive syntax inside a lesson's Markdown
 * body. Both the server (grading) and the web app (rendering) import from
 * here so behavior cannot drift.
 *
 * Supported directive names and attributes:
 *
 *   :::multiple-choice{id="q1" prompt="..." answer="0"}
 *   - Option A
 *   - Option B (correct)
 *   - Option C
 *   :::
 *
 *   :::true-false{id="q2" prompt="..." answer="true"}
 *   :::
 *
 *   :::numeric{id="q3" prompt="..." answer="42" tolerance="0.01"}
 *   :::
 *
 *   :::text{id="q4" prompt="..." answer="leaf" case="insensitive"}
 *   :::
 *
 *   :::manual{id="q5" prompt="..." points="5" required="true"}
 *   :::
 *
 *   :::manual{id="q5d" prompt="..." points="5" diagram="mermaid"}
 *   :::
 *
 *   :::interactive{id="q6" widget="minimax-tree" target="best-move" prompt="..."}
 *   :::
 *
 *   :::reflection{id="r1" prompt="..." required="false"}
 *   :::
 *
 *   :::file-upload{id="f1" prompt="..." accept=".zip,.gd" required="true"}
 *   :::
 *
 * `diagram="mermaid"` (manual and reflection only) marks a written answer as
 * Mermaid source, so the student's answer box offers a diagram preview. It is
 * presentation only: grading, completion and saving are unchanged.
 *
 * The `answer` field for interactive questions is NOT stored in the lesson —
 * the widget computes and reports whether the student's action was correct.
 * See `interactive-answer` in the grading section.
 *
 * File uploads are not graded (like reflections). The student's answer
 * for a file-upload directive is the string `upload:<uuid>` referencing
 * a row in the `lesson_uploads` table. The actual binary lives there;
 * this layer only knows the reference.
 */
import { unified } from 'unified'
import { decodeString } from 'micromark-util-decode-string'
import remarkDirective from 'remark-directive'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkParse from 'remark-parse'
import type { PublicQuizValue } from './quiz-values.js'
import { questionTextParts } from './question-formulas.js'

export type QuestionKind =
  | 'multiple-choice'
  | 'true-false'
  | 'numeric'
  | 'text'
  | 'manual'
  | 'interactive'
  | 'reflection'
  | 'file-upload'

export interface MultipleChoiceQuestion {
  kind: 'multiple-choice'
  id: string
  prompt: string
  /** Option labels in order. */
  options: string[]
  /** Index of the correct option (0-based). */
  answerIndex: number
  /** Optional score weight. Omitted legacy content is worth one point. */
  points?: number
}

export interface TrueFalseQuestion {
  kind: 'true-false'
  id: string
  prompt: string
  answer: boolean
  points?: number
}

export interface NumericQuestion {
  kind: 'numeric'
  id: string
  prompt: string
  answer: number
  /** Absolute tolerance. Default 0 (exact match). */
  tolerance: number
  points?: number
}

export interface TextQuestion {
  kind: 'text'
  id: string
  prompt: string
  answer: string
  caseSensitive: boolean
  points?: number
}

/** Written answers whose source the student's answer box can preview. */
export type AnswerDiagram = 'mermaid'

export interface ManualQuestion {
  kind: 'manual'
  id: string
  prompt: string
  /** Maximum points an instructor may award. */
  points: number
  /** If true, the student cannot submit a blank response. */
  required: boolean
  /** Private instructor guidance, retained with this exact quiz revision. */
  rubric?: string
  /** Present only when the author asked for a diagram answer. */
  diagram?: AnswerDiagram
}

export interface InteractiveQuestion {
  kind: 'interactive'
  id: string
  prompt: string
  widget: string
  /** Opaque string identifying what the widget should check. */
  target: string
}

export interface ReflectionQuestion {
  kind: 'reflection'
  id: string
  prompt: string
  /** If true, completion is blocked until a non-empty answer is provided. */
  required: boolean
  /** Present only when the author asked for a diagram answer. */
  diagram?: AnswerDiagram
}

export interface FileUploadQuestion {
  kind: 'file-upload'
  id: string
  prompt: string
  /**
   * Comma-separated list of allowed file extensions (e.g. ".zip,.gd").
   * Empty string means "any file type accepted up to the system cap".
   * The client passes this verbatim to the file picker's `accept`
   * attribute; the server re-validates by extension AND magic bytes.
   */
  accept: string
  /** If true, completion is blocked until an upload has been bound. */
  required: boolean
  /**
   * Per-question size cap in bytes. If unset (0), the server's system
   * cap (LESSON_UPLOAD_MAX_BYTES) applies.
   */
  maxBytes: number
}

export type LessonQuestion =
  | MultipleChoiceQuestion
  | TrueFalseQuestion
  | NumericQuestion
  | TextQuestion
  | ManualQuestion
  | InteractiveQuestion
  | ReflectionQuestion
  | FileUploadQuestion

export type PublicLessonQuestion =
  | Omit<MultipleChoiceQuestion, 'answerIndex'>
  | Omit<TrueFalseQuestion, 'answer'>
  | Omit<NumericQuestion, 'answer'>
  | Omit<TextQuestion, 'answer'>
  | Omit<ManualQuestion, 'rubric'>
  | InteractiveQuestion
  | ReflectionQuestion
  | FileUploadQuestion

/** Questions that count toward "all graded correct" completion. */
export function isGraded(
  q: LessonQuestion,
  graderVersion = LESSON_GRADER_VERSION,
): boolean {
  // Reflections and file uploads are reviewed by humans. Current interactive
  // widgets expose their target to the browser and remain outside automatic
  // completion until the server can verify them. Legacy revisions retain the
  // historical sentinel behavior.
  return (
    q.kind !== 'reflection' &&
    q.kind !== 'file-upload' &&
    q.kind !== 'manual' &&
    (
      q.kind !== 'interactive' ||
      graderVersion === LEGACY_LESSON_GRADER_VERSION
    )
  )
}

/**
 * Sentinel prefix used in the answer string of a file-upload question to
 * reference the corresponding row in `lesson_uploads`. The full answer
 * shape is `upload:<uuid>`. Any other value (including empty) means "no
 * upload bound".
 */
export const UPLOAD_REF_PREFIX = 'upload:'
/** Shared with metadata-only SQL projections of saved upload references. */
export const UPLOAD_REF_ID_PATTERN = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const uploadRefIdPattern = new RegExp(`^${UPLOAD_REF_ID_PATTERN}$`)

/** True iff `raw` looks like a well-formed upload reference. */
export function isUploadRef(raw: string): boolean {
  if (!raw.startsWith(UPLOAD_REF_PREFIX)) return false
  const id = raw.slice(UPLOAD_REF_PREFIX.length)
  // RFC 4122 UUID, any version. Lowercase per Postgres `uuid` text repr.
  return uploadRefIdPattern.test(id)
}

/** Extract the UUID from an upload reference, or null if malformed. */
export function parseUploadRef(raw: string): string | null {
  if (!isUploadRef(raw)) return null
  return raw.slice(UPLOAD_REF_PREFIX.length)
}

// ===================== PARSER =====================
//
// A quote-aware parser over canonical question nodes in the Markdown AST.
// Directive prompts may contain braces and character references, so a regular
// expression cannot safely identify the closing brace or private metadata.

const QUESTION_KINDS = new Set<QuestionKind>([
  'multiple-choice',
  'true-false',
  'numeric',
  'text',
  'manual',
  'interactive',
  'reflection',
  'file-upload',
])

interface DirectiveAttribute {
  key: string
  rawValue: string
  value: string
}

function tokenizeAttributes(raw: string): DirectiveAttribute[] {
  const tokens: DirectiveAttribute[] = []
  let index = 0
  let needsSeparator = false

  while (index < raw.length) {
    const separatorStart = index
    while (index < raw.length && /\s/.test(raw[index]!)) index++
    if (index >= raw.length) break
    if (needsSeparator && index === separatorStart) {
      throw new Error('Malformed lesson directive attributes')
    }

    const keyStart = index
    while (index < raw.length && /[\w-]/.test(raw[index]!)) index++
    if (index === keyStart) throw new Error('Malformed lesson directive attributes')
    const key = raw.slice(keyStart, index)

    while (index < raw.length && /\s/.test(raw[index]!)) index++
    if (raw[index] !== '=') throw new Error('Malformed lesson directive attributes')
    index++
    while (index < raw.length && /\s/.test(raw[index]!)) index++
    if (raw[index] !== '"') throw new Error('Malformed lesson directive attributes')
    index++

    let value = ''
    let closed = false
    while (index < raw.length) {
      const character = raw[index]!
      if (character === '"') {
        index++
        closed = true
        break
      }
      value += character
      index++
    }
    if (!closed) throw new Error('Malformed lesson directive attributes')
    tokens.push({ key, rawValue: value, value: decodeString(value) })
    needsSeparator = true
  }

  return tokens
}

interface DirectiveOpening {
  indent: string
  kind: QuestionKind
  rawAttributes: string
  attributes: DirectiveAttribute[]
}

function parseDirectiveOpening(line: string): DirectiveOpening | null {
  // Canonical persisted questions begin at column zero so the established
  // runtime parser consumes exactly the same directive.
  const marker = line.match(/^():::([a-z-]+)/)
  if (!marker) return null

  const kind = marker[2] as QuestionKind
  if (!QUESTION_KINDS.has(kind)) return null
  if (line[marker[0].length] !== '{') {
    throw new Error(`Malformed ${kind} lesson directive`)
  }

  let index = marker[0].length + 1
  const attributesStart = index
  let quoted = false
  while (index < line.length) {
    const character = line[index]!
    if (character === '"') {
      quoted = !quoted
    } else if (character === '}' && !quoted) {
      const trailing = line.slice(index + 1)
      if (trailing.trim()) throw new Error(`Malformed ${kind} lesson directive`)
      return {
        indent: marker[1]!,
        kind,
        rawAttributes: line.slice(attributesStart, index),
        attributes: tokenizeAttributes(line.slice(attributesStart, index)),
      }
    }
    index++
  }

  throw new Error(`Malformed ${kind} lesson directive`)
}

const QUESTION_ATTRIBUTES: Record<QuestionKind, ReadonlySet<string>> = {
  'multiple-choice': new Set(['id', 'prompt', 'answer', 'points']),
  'true-false': new Set(['id', 'prompt', 'answer', 'points']),
  numeric: new Set(['id', 'prompt', 'answer', 'tolerance', 'points']),
  text: new Set(['id', 'prompt', 'answer', 'case', 'points']),
  manual: new Set(['id', 'prompt', 'points', 'required', 'rubric', 'diagram']),
  interactive: new Set(['id', 'prompt', 'widget', 'target']),
  reflection: new Set(['id', 'prompt', 'required', 'diagram']),
  'file-upload': new Set(['id', 'prompt', 'accept', 'required', 'maxBytes']),
}

function parseAttributes(
  tokens: DirectiveAttribute[],
  kind: QuestionKind,
  strict: boolean,
  compilerGeneration: 1 | 2,
): Record<string, string> {
  const out: Record<string, string> = {}
  for (const token of tokens) {
    if (strict && !QUESTION_ATTRIBUTES[kind].has(token.key)) {
      throw new Error(`${kind} lesson directive has unknown attribute ${token.key}`)
    }
    if (strict && Object.hasOwn(out, token.key)) {
      throw new Error(`${kind} lesson directive has duplicate attribute ${token.key}`)
    }
    if (
      strict &&
      token.key === 'id' &&
      (
        token.rawValue.length > 64 ||
        !/^[\w.-]+$/.test(token.rawValue) ||
        Object.hasOwn(Object.prototype, token.rawValue)
      )
    ) {
      throw new Error(
        `${kind} lesson directive ${token.rawValue} requires an id of at most 64 characters using only letters, numbers, underscore, dot, or dash`,
      )
    }
    // LaTeX needs braces. Allowing them in a prompt's formulas postdates v1 and
    // leaves every previously accepted v2 source's output unchanged.
    const outsideFormulas = compilerGeneration === 2 && token.key === 'prompt'
      ? questionTextParts(token.rawValue).filter(part => part.kind === 'text').map(part => part.value).join('')
      : token.rawValue
    if (
      strict &&
      (
        outsideFormulas.includes('}') ||
        token.rawValue !== decodeString(token.rawValue)
      )
    ) {
      throw new Error(
        `${kind} lesson directive attributes must round-trip through the runtime parser`,
      )
    }
    out[token.key] = token.value
  }
  return out
}

interface MarkdownNode {
  type?: string
  name?: string
  value?: string
  ordered?: boolean
  attributes?: Record<string, string | null | undefined> | null
  children?: MarkdownNode[]
  position?: {
    start?: { line?: number; column?: number }
    end?: { line?: number; column?: number }
  }
}

interface MarkdownStructure {
  directiveLines: Set<number>
  directiveEndLines: Map<number, number>
  nestedQuestionLines: Set<number>
  unknownContainerDirectiveLines: Set<number>
  invalidQuestionBodyLines: Set<number>
  inertLines: Set<number>
  inlineCodeRangesByLine: Map<number, Array<[number, number]>>
  optionsByDirectiveLine: Map<number, string[]>
  invalidMultipleChoiceLines: Set<number>
}

function markdownTree(markdown: string, formulas = false): MarkdownNode {
  const parser = unified().use(remarkParse).use(remarkGfm).use(remarkDirective)
  if (formulas) parser.use(remarkMath, { singleDollarTextMath: false })
  return parser.parse(markdown) as MarkdownNode
}

/** Where the parts of a lesson's source are, as the compiler divides it, also
 * where a question is not written correctly yet. A formula is one block, as on
 * the page. Lines count from 0. */
export function lessonParts(markdown: string): {
  blocks: { from: number; to: number }[]
  directives: { from: number; to: number; id: string | null; closed: boolean }[]
} {
  const lines = markdown.split('\n'), tree = markdownTree(markdown)
  const placed = ({ position }: MarkdownNode) => ({ from: (position?.start?.line ?? 1) - 1, to: (position?.end?.line ?? 1) - 1 })
  const directives: ReturnType<typeof lessonParts>['directives'] = []
  const visit = (node: MarkdownNode): void => {
    const question = /Directive$/.test(node.type ?? '') && QUESTION_KINDS.has(node.name as QuestionKind)
    if (question || node.type === 'containerDirective') {
      const at = placed(node)
      directives.push({ ...at, id: node.attributes?.id ?? null, closed: at.to > at.from && /^[\s>]*:{3,}\s*$/.test(lines[at.to]!) })
    }
    node.children?.forEach(visit)
  }
  visit(tree)
  return { blocks: (markdownTree(markdown, markdown.includes('$$')).children ?? []).map(placed), directives }
}

function markdownStructure(markdown: string, formulas = false): MarkdownStructure {
  const sourceLines = markdown.split('\n')
  const tree = markdownTree(markdown, formulas)
  const directiveLines = new Set<number>()
  const directiveEndLines = new Map<number, number>()
  const nestedQuestionLines = new Set<number>()
  const unknownContainerDirectiveLines = new Set<number>()
  const invalidQuestionBodyLines = new Set<number>()
  const inertLines = new Set<number>()
  const inlineCodeRangesByLine = new Map<number, Array<[number, number]>>()
  const optionsByDirectiveLine = new Map<number, string[]>()
  const invalidMultipleChoiceLines = new Set<number>()

  function textContent(node: MarkdownNode): string {
    if (node.type === 'text' || node.type === 'inlineCode') return node.value ?? ''
    return (node.children ?? []).map(textContent).join('')
  }

  function visit(node: MarkdownNode, discardingAncestor = false): void {
    const start = (node.position?.start?.line ?? 0) - 1
    const end = (node.position?.end?.line ?? 0) - 1
    const isDirective =
      node.type === 'containerDirective' ||
      node.type === 'leafDirective' ||
      node.type === 'textDirective'
    const isQuestion =
      isDirective && QUESTION_KINDS.has(node.name as QuestionKind)
    if (
      start >= 0 &&
      isQuestion
    ) {
      directiveLines.add(start)
      directiveEndLines.set(start, end)
      if (discardingAncestor) nestedQuestionLines.add(start)
      if (
        node.name !== 'multiple-choice' &&
        (node.children ?? []).length > 0
      ) {
        invalidQuestionBodyLines.add(start)
      }
      if (node.name === 'multiple-choice') {
        const children = node.children ?? []
        const lists = children.filter((child) => child.type === 'list')
        const list = lists[0]
        const listItems = (list?.children ?? []).filter(
          (child) => child.type === 'listItem',
        )
        const isFlat =
          children.length === 1 &&
          lists.length === 1 &&
          list?.ordered !== true &&
          listItems.length === (list?.children ?? []).length &&
          listItems.every(
            (item) =>
              item.children?.length === 1 &&
              item.children[0]?.type === 'paragraph' &&
              /^\s*[-*]\s+/.test(
                sourceLines[(item.position?.start?.line ?? 0) - 1] ?? '',
              ),
          )
        if (!isFlat) invalidMultipleChoiceLines.add(start)
        const options = (list?.children ?? [])
          .filter((child) => child.type === 'listItem')
          .map((item) => {
            const paragraph = (item.children ?? []).find(
              (child) => child.type === 'paragraph',
            )
            return paragraph ? textContent(paragraph).trim() : ''
          })
          .filter(Boolean)
        const runtimeOptions = (list?.children ?? [])
          .filter((child) => child.type === 'listItem')
          .map((item) => {
            const sourceLine =
              sourceLines[(item.position?.start?.line ?? 0) - 1] ?? ''
            return sourceLine.match(/^\s*[-*]\s+(.*?)\s*$/)?.[1] ?? ''
          })
        if (
          options.length !== (list?.children ?? []).length ||
          options.some((option, index) => option !== runtimeOptions[index]) ||
          runtimeOptions.some((option) => /^\[[ xX]\](?:\s|$)/.test(option))
        ) {
          invalidMultipleChoiceLines.add(start)
        }
        optionsByDirectiveLine.set(start, options)
      }
    }
    if (
      start >= 0 &&
      node.type === 'containerDirective' &&
      node.name !== 'widget' &&
      !QUESTION_KINDS.has(node.name as QuestionKind)
    ) {
      unknownContainerDirectiveLines.add(start)
    }
    if (start >= 0 && end >= start && node.type === 'code') {
      for (let line = start; line <= end; line++) inertLines.add(line)
    }
    if (
      start >= 0 &&
      end >= start &&
      node.type === 'inlineCode' &&
      node.position?.start?.column !== undefined &&
      node.position.end?.column !== undefined
    ) {
      for (let line = start; line <= end; line++) {
        const ranges = inlineCodeRangesByLine.get(line) ?? []
        const rangeStart =
          line === start ? node.position.start.column - 1 : 0
        const rangeEnd =
          line === end
            ? node.position.end.column - 1
            : sourceLines[line]?.length ?? 0
        ranges.push([rangeStart, rangeEnd])
        inlineCodeRangesByLine.set(line, ranges)
      }
    }
    const discardsChildren =
      isDirective &&
      (node.name === 'widget' || QUESTION_KINDS.has(node.name as QuestionKind))
    for (const child of node.children ?? []) {
      visit(child, discardingAncestor || discardsChildren)
    }
  }

  visit(tree)
  return {
    directiveLines,
    directiveEndLines,
    nestedQuestionLines,
    unknownContainerDirectiveLines,
    invalidQuestionBodyLines,
    inertLines,
    inlineCodeRangesByLine,
    optionsByDirectiveLine,
    invalidMultipleChoiceLines,
  }
}

/** Lesson pages typeset LaTeX between double dollar signs. A formula left open
 * runs on to the end of the text, so a question inside it would be graded but
 * never shown. Source without double dollar signs is unaffected. */
export function assertFormulasLeaveQuestions(markdown: string, structure: MarkdownStructure = markdownStructure(markdown)): void {
  if (!markdown.includes('$$')) return
  const shown = markdownStructure(markdown, true), lines = markdown.split('\n')
  for (const line of structure.directiveLines) {
    if (shown.directiveEndLines.get(line) !== structure.directiveEndLines.get(line)) {
      const id = parseDirectiveOpening(lines[line]!)?.attributes.find(attribute => attribute.key === 'id')?.value
      throw new Error(`Question ${id} is inside a formula: close the formula before it with $$ on a line of its own`)
    }
  }
}

function hasQuestionDirectiveSyntax(
  line: string,
  ignoredRanges: Array<[number, number]> = [],
): boolean {
  const scannable = ignoredRanges.reduce(
    (source, [start, end]) =>
      source.slice(0, start) + ' '.repeat(end - start) + source.slice(end),
    line,
  )
  return /(?:^|[^:\\]):{2,}(?:multiple-choice|true-false|numeric|text|manual|interactive|reflection|file-upload)(?:\{|(?=\s|$))/.test(
    scannable,
  )
}

const RUNTIME_DIRECTIVE_OPEN_RE =
  /^:::(multiple-choice|true-false|numeric|text|manual|interactive|reflection|file-upload)\{([^}]*)\}\s*$/
const V1_RUNTIME_DIRECTIVE_OPEN_RE =
  /^:::(multiple-choice|true-false|numeric|text|interactive|reflection|file-upload)\{([^}]*)\}\s*$/

function parseDecimalNumber(raw: string | undefined): number | null {
  const value = raw?.trim()
  if (!value || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value)) {
    return null
  }
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return null
  return Object.is(parsed, -0) ? 0 : parsed
}

function parseAnswerIndex(raw: string | undefined): number | null {
  const value = raw?.trim()
  if (!value || !/^(?:0|[1-9]\d*)$/.test(value)) return null
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) ? parsed : null
}

function parsePoints(raw: string | undefined): number | null {
  if (raw === undefined) return null
  const points = parseDecimalNumber(raw)
  return points !== null && points > 0 ? points : null
}

function parseLessonQuestionsInternal(
  markdown: string,
  strict: boolean,
  structure = markdownStructure(markdown),
  compilerGeneration: 1 | 2 = 2,
): LessonQuestion[] {
  const lines = markdown.split('\n')
  const {
    directiveLines,
    directiveEndLines,
    nestedQuestionLines,
    unknownContainerDirectiveLines,
    invalidQuestionBodyLines,
    inertLines,
    inlineCodeRangesByLine,
    optionsByDirectiveLine,
    invalidMultipleChoiceLines,
  } = structure
  const questions: LessonQuestion[] = []
  const questionIds = new Set<string>()

  for (let i = 0; i < lines.length; i++) {
    if (
      strict &&
      !directiveLines.has(i) &&
      (compilerGeneration === 1 ? V1_RUNTIME_DIRECTIVE_OPEN_RE : RUNTIME_DIRECTIVE_OPEN_RE).test(lines[i]!)
    ) {
      throw new Error(
        'Runtime-shaped lesson directives must use canonical Markdown syntax',
      )
    }
    if (inertLines.has(i)) continue
    if (strict && unknownContainerDirectiveLines.has(i)) {
      throw new Error('Unknown lesson container directive')
    }
    const opening = directiveLines.has(i)
      ? parseDirectiveOpening(lines[i]!)
      : null
    if (!opening) {
      if (
        strict &&
        (
          directiveLines.has(i) ||
          hasQuestionDirectiveSyntax(
            lines[i]!,
            inlineCodeRangesByLine.get(i),
          )
        )
      ) {
        throw new Error(
          'Lesson question directives must use canonical Markdown syntax',
        )
      }
      continue
    }
    if (strict && nestedQuestionLines.has(i)) {
      throw new Error(
        'Lesson question directives cannot be nested inside rendered directives',
      )
    }

    const kind = opening.kind
    // The first strict compiler predates manual responses and score weights.
    // Share only the unchanged grammar; never assign newer syntax v1 identity.
    if (compilerGeneration === 1 && (kind === 'manual' || opening.attributes.some(
      attribute => attribute.key === 'points' || attribute.key === 'rubric',
    ))) {
      throw new Error('Lesson compiler v1 does not support manual responses, points or rubrics')
    }
    // Diagram answers postdate v1 and legacy content. Adding them to the v2
    // grammar leaves every previously accepted v2 source's output unchanged.
    if (compilerGeneration === 1 && opening.attributes.some(attribute => attribute.key === 'diagram')) {
      throw new Error('Lesson compiler v1 does not support diagram answers')
    }
    if (
      strict &&
      opening.rawAttributes !==
        opening.attributes
          .map((attribute) => `${attribute.key}="${attribute.rawValue}"`)
          .join(' ')
    ) {
      throw new Error(
        `${kind} lesson directive attributes must use canonical runtime syntax`,
      )
    }
    const attrs = parseAttributes(opening.attributes, kind, strict, compilerGeneration)

    // The Markdown AST owns the directive boundary. A raw trimmed-line scan
    // can mistake an indented code-block example for the closing fence.
    const j = directiveEndLines.get(i) ?? lines.length
    if (strict && (j >= lines.length || !/^ {0,3}:::\s*$/.test(lines[j]!))) {
      throw new Error(`Unterminated ${kind} lesson directive`)
    }
    if (
      strict &&
      lines.slice(i + 1, j).some((line) => line.trim() === ':::')
    ) {
      throw new Error(
        `${kind} lesson directive contains a noncanonical closing fence`,
      )
    }
    const id = attrs.id
    if (!id) {
      if (strict) throw new Error(`${kind} lesson directive requires id`)
      i = j
      continue
    }
    if (
      strict &&
      (
        id.length > 64 ||
        !/^[\w.-]+$/.test(id) ||
        Object.hasOwn(Object.prototype, id)
      )
    ) {
      throw new Error(
        `${kind} lesson directive ${id} requires an id of at most 64 characters using only letters, numbers, underscore, dot, or dash`,
      )
    }
    if (strict && questionIds.has(id)) {
      throw new Error(`Duplicate lesson question id: ${id}`)
    }
    questionIds.add(id)
    const prompt = attrs.prompt ?? ''
    if (strict && !attrs.prompt?.trim()) {
      throw new Error(`${kind} lesson directive ${id} requires prompt`)
    }
    if (strict && invalidQuestionBodyLines.has(i)) {
      throw new Error(
        `${kind} lesson directive ${id} must not contain body content`,
      )
    }
    const points = parsePoints(attrs.points)
    if (strict && attrs.points !== undefined && points === null) {
      throw new Error(
        `${kind} lesson directive ${id} requires points to be a positive finite number`,
      )
    }
    if (strict && attrs.diagram !== undefined && attrs.diagram !== 'mermaid') {
      throw new Error(`${kind} lesson directive ${id} requires diagram="mermaid"`)
    }
    const diagram = attrs.diagram === 'mermaid' ? { diagram: 'mermaid' as const } : {}

    switch (kind) {
      case 'multiple-choice': {
        if (strict && invalidMultipleChoiceLines.has(i)) {
          throw new Error(
            `multiple-choice lesson directive ${id} requires one flat option list`,
          )
        }
        const options = optionsByDirectiveLine.get(i) ?? []
        const answerIndex = parseAnswerIndex(attrs.answer)
        if (
          answerIndex !== null &&
          Number.isInteger(answerIndex) &&
          answerIndex >= 0 &&
          answerIndex < options.length
        ) {
          questions.push({
            kind,
            id,
            prompt,
            options,
            answerIndex,
            ...(points === null ? {} : { points }),
          })
        } else if (strict) {
          throw new Error(
            `multiple-choice lesson directive ${id} requires an in-range integer answer`,
          )
        }
        break
      }
      case 'true-false': {
        if (strict && attrs.answer !== 'true' && attrs.answer !== 'false') {
          throw new Error(
            `true-false lesson directive ${id} requires answer="true" or answer="false"`,
          )
        }
        const answer = (attrs.answer ?? '').toLowerCase() === 'true'
        questions.push({
          kind,
          id,
          prompt,
          answer,
          ...(points === null ? {} : { points }),
        })
        break
      }
      case 'numeric': {
        const answer = parseDecimalNumber(attrs.answer)
        const tolerance = attrs.tolerance === undefined
          ? 0
          : parseDecimalNumber(attrs.tolerance)
        if (answer !== null) {
          if (strict && (tolerance === null || tolerance < 0)) {
            throw new Error(
              `numeric lesson directive ${id} requires a non-negative finite tolerance`,
            )
          }
          questions.push({
            kind,
            id,
            prompt,
            answer,
            tolerance: tolerance !== null && tolerance >= 0 ? tolerance : 0,
            ...(points === null ? {} : { points }),
          })
        } else if (strict) {
          throw new Error(
            `numeric lesson directive ${id} requires a finite answer`,
          )
        }
        break
      }
      case 'text': {
        if (strict && (attrs.answer === undefined || attrs.answer.trim() === '')) {
          throw new Error(
            `text lesson directive ${id} requires a non-blank answer`,
          )
        }
        if (
          strict &&
          attrs.case !== undefined &&
          attrs.case !== 'sensitive' &&
          attrs.case !== 'insensitive'
        ) {
          throw new Error(
            `text lesson directive ${id} requires case="sensitive" or case="insensitive"`,
          )
        }
        const answer = attrs.answer ?? ''
        const caseSensitive = (attrs.case ?? 'insensitive').toLowerCase() === 'sensitive'
        questions.push({
          kind,
          id,
          prompt,
          answer,
          caseSensitive,
          ...(points === null ? {} : { points }),
        })
      }
        break
      case 'manual': {
        if (strict && points === null) {
          throw new Error(
            `manual lesson directive ${id} requires points to be a positive finite number`,
          )
        }
        if (
          strict &&
          attrs.required !== undefined &&
          attrs.required !== 'true' &&
          attrs.required !== 'false'
        ) {
          throw new Error(
            `manual lesson directive ${id} requires required="true" or required="false"`,
          )
        }
        if (points !== null) {
          questions.push({
            kind,
            id,
            prompt,
            points,
            required: (attrs.required ?? 'true') === 'true',
            ...(attrs.rubric === undefined ? {} : { rubric: attrs.rubric }),
            ...diagram,
          })
        }
        break
      }
      case 'interactive': {
        const widget = attrs.widget ?? ''
        const target = attrs.target ?? ''
        if (strict && (!widget.trim() || !target.trim())) {
          throw new Error(
            `interactive lesson directive ${id} requires non-blank widget and target`,
          )
        }
        if (strict && target.includes(':')) {
          throw new Error(
            `interactive lesson directive ${id} target cannot contain a colon`,
          )
        }
        if (widget && target) {
          questions.push({ kind, id, prompt, widget, target })
        } else if (strict) {
          throw new Error(
            `interactive lesson directive ${id} requires widget and target`,
          )
        }
        break
      }
      case 'reflection': {
        if (
          strict &&
          attrs.required !== undefined &&
          attrs.required !== 'true' &&
          attrs.required !== 'false'
        ) {
          throw new Error(
            `reflection lesson directive ${id} requires required="true" or required="false"`,
          )
        }
        const required = (attrs.required ?? 'false').toLowerCase() === 'true'
        questions.push({ kind, id, prompt, required, ...diagram })
        break
      }
      case 'file-upload': {
        if (
          strict &&
          attrs.required !== undefined &&
          attrs.required !== 'true' &&
          attrs.required !== 'false'
        ) {
          throw new Error(
            `file-upload lesson directive ${id} requires required="true" or required="false"`,
          )
        }
        const accept = attrs.accept ?? ''
        const required = (attrs.required ?? 'false').toLowerCase() === 'true'
        const maxBytesRaw = Number.parseInt(attrs.maxBytes ?? '0', 10)
        if (
          strict &&
          attrs.maxBytes !== undefined &&
          (!/^[1-9]\d*$/.test(attrs.maxBytes) || !Number.isSafeInteger(maxBytesRaw))
        ) {
          throw new Error(
            `file-upload lesson directive ${id} requires a positive integer maxBytes`,
          )
        }
        const maxBytes = Number.isFinite(maxBytesRaw) && maxBytesRaw > 0 ? maxBytesRaw : 0
        questions.push({ kind, id, prompt, accept, required, maxBytes })
        break
      }
    }

    if (!strict) i = j
  }

  return questions
}

/**
 * Validate authored lesson content before it can be persisted.
 *
 * Runtime parsing intentionally remains the established permissive parser
 * below. This gate rejects authoring mistakes without creating a second
 * persisted grading representation.
 */
export function validateLessonSource(markdown: string): void {
  const structure = markdownStructure(markdown)
  parseLessonQuestionsInternal(markdown, true, structure)
  assertFormulasLeaveQuestions(markdown, structure)
}

export const LESSON_COMPILER_VERSION = 'lesson-compiler-v2'
export const PREVIOUS_LESSON_COMPILER_VERSION = 'lesson-compiler-v1'
export const LEGACY_LESSON_COMPILER_VERSION = 'lesson-compiler-legacy-v1'
export const LEGACY_LESSON_GRADER_VERSION = 'lesson-grader-v1'
export const PREVIOUS_LESSON_GRADER_VERSION = 'lesson-grader-v2'
export const LESSON_GRADER_VERSION = 'lesson-grader-v3'

function assertSupportedLessonGraderVersion(graderVersion: string): void {
  if (
    graderVersion !== LEGACY_LESSON_GRADER_VERSION &&
    graderVersion !== PREVIOUS_LESSON_GRADER_VERSION &&
    graderVersion !== LESSON_GRADER_VERSION
  ) {
    throw new Error(`Unsupported lesson grader version: ${graderVersion}`)
  }
}

export interface CompiledLesson {
  compilerVersion: string
  graderVersion: string
  revisionVersion: string
  gradingSpec: LessonQuestion[]
  publicQuestions: PublicLessonQuestion[]
  publicBody: string
  /** Resolved attempt values only; private formulas never enter this projection. */
  quizValues?: PublicQuizValue[]
}

/** Rewrite public question presentation while keeping its original position and
 * identity. Generated attributes are entity-escaped for remark-directive. */
export function rewritePublicLessonQuestions(markdown: string, questions: PublicLessonQuestion[]): string {
  const structure = markdownStructure(markdown), lines = markdown.split('\n')
  const byId = new Map(questions.map(question => [question.id, question]))
  const escape = (value: string) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
    .replaceAll('\r', '&#13;').replaceAll('\n', '&#10;')
  for (const start of [...structure.directiveLines].sort((a, b) => b - a)) {
    const opening = parseDirectiveOpening(lines[start]!)
    const question = byId.get(opening?.attributes.find(attribute => attribute.key === 'id')?.value ?? '')
    if (!opening || !question) continue
    const attributes = opening.attributes.map(attribute => `${attribute.key}="${escape(attribute.key === 'prompt' ? question.prompt : attribute.value)}"`)
    if (!opening.attributes.some(attribute => attribute.key === 'prompt')) attributes.push(`prompt="${escape(question.prompt)}"`)
    const replacement = [`:::${opening.kind}{${attributes.join(' ')}}`]
    if (question.kind === 'multiple-choice') replacement.push(...question.options.map(option =>
      `- ${option.replace(/[\\`*_[\]<>!]/g, '\\$&').replaceAll('\n', ' ')}`))
    else replacement.push(...lines.slice(start + 1, structure.directiveEndLines.get(start) ?? start + 1))
    replacement.push(':::')
    lines.splice(start, (structure.directiveEndLines.get(start) ?? start) - start + 1, ...replacement)
  }
  return lines.join('\n')
}

export function lessonRevisionVersion(
  compilerVersion: string,
  graderVersion: string,
): string {
  return `${compilerVersion}+${graderVersion}`
}

export function publicQuestionsFrom(
  questions: LessonQuestion[],
): PublicLessonQuestion[] {
  return questions.map((question) => {
    switch (question.kind) {
      case 'multiple-choice': {
        const { answerIndex: _answerIndex, ...publicQuestion } = question
        return publicQuestion
      }
      case 'true-false':
      case 'numeric':
      case 'text': {
        const { answer: _answer, ...publicQuestion } = question
        return publicQuestion
      }
      case 'manual': {
        const { rubric: _rubric, ...publicQuestion } = question
        return publicQuestion
      }
      default:
        return question
    }
  })
}

function publicBodyFrom(
  markdown: string,
  directiveLines: Set<number>,
): string {
  return markdown
    .split('\n')
    .map((line, index) => {
      if (!directiveLines.has(index)) return line
      const opening = parseDirectiveOpening(line)
      if (!opening) return line

      const publicAttributes = opening.attributes
        .filter((attribute) => attribute.key !== 'answer' && attribute.key !== 'rubric')
        .map((attribute) => {
          const value = attribute.value
            .replaceAll('&', '&amp;')
            .replaceAll('"', '&quot;')
          return `${attribute.key}="${value}"`
        })
        .join(' ')

      return `${opening.indent}:::${opening.kind}{${publicAttributes}}`
    })
    .join('\n')
}

/**
 * Compile one authored lesson into the private grading contract and the
 * answer-free representation that can be persisted for students.
 */
export function compileLesson(
  markdown: string,
  graderVersion = LESSON_GRADER_VERSION,
): CompiledLesson {
  const compilerVersion = LESSON_COMPILER_VERSION
  const structure = markdownStructure(markdown)
  const gradingSpec = parseLessonQuestionsInternal(markdown, true, structure)
  assertFormulasLeaveQuestions(markdown, structure)
  const publicBody = publicBodyFrom(markdown, structure.directiveLines)
  return {
    compilerVersion,
    graderVersion,
    revisionVersion: lessonRevisionVersion(compilerVersion, graderVersion),
    gradingSpec,
    publicQuestions: publicQuestionsFrom(gradingSpec),
    publicBody,
  }
}

/** Reproduce the first strict compiler for recorded revisions only. Its grammar
 * is the pre-ca9c775b contract: no manual questions, weights or private rubrics.
 * New authoring continues to use compileLesson, never this compatibility path.
 */
export function compileLessonV1(
  markdown: string,
  graderVersion = PREVIOUS_LESSON_GRADER_VERSION,
): CompiledLesson {
  if (graderVersion !== LEGACY_LESSON_GRADER_VERSION && graderVersion !== PREVIOUS_LESSON_GRADER_VERSION) {
    throw new Error('Lesson compiler v1 requires its original grader version')
  }
  const compilerVersion = PREVIOUS_LESSON_COMPILER_VERSION
  const structure = markdownStructure(markdown)
  const gradingSpec = parseLessonQuestionsInternal(markdown, true, structure, 1)
  return {
    compilerVersion, graderVersion,
    revisionVersion: lessonRevisionVersion(compilerVersion, graderVersion),
    gradingSpec, publicQuestions: publicQuestionsFrom(gradingSpec),
    publicBody: publicBodyFrom(markdown, structure.directiveLines),
  }
}

// ===================== RUNTIME PARSER =====================
//
// Keep the established runtime interpretation unchanged. Strict validation is
// an ingestion gate only; stored lessons continue to use the same parser for
// rendering, upload checks, and grading.

function parseRuntimeAttributes(raw: string): Record<string, string> {
  const out: Record<string, string> = {}
  const re = /(\w[\w-]*)="([^"]*)"/g
  let match: RegExpExecArray | null
  while ((match = re.exec(raw)) !== null) {
    out[match[1]!] = match[2]!
      .replaceAll('&quot;', '"')
      .replaceAll('&amp;', '&')
  }
  return out
}

function parseCompleteLegacyAttributes(raw: string): Record<string, string> {
  const out = Object.create(null) as Record<string, string>
  const re = /(\w[\w-]*)="([^"]*)"/g
  let cursor = 0
  let match: RegExpExecArray | null
  while ((match = re.exec(raw)) !== null) {
    if (raw.slice(cursor, match.index).trim()) {
      throw new Error('Legacy lesson contains malformed directive attributes')
    }
    const key = match[1]!
    if (Object.hasOwn(out, key)) {
      throw new Error('Legacy lesson contains duplicate directive attributes')
    }
    out[key] = match[2]!
      .replaceAll('&quot;', '"')
      .replaceAll('&amp;', '&')
    cursor = re.lastIndex
  }
  if (raw.slice(cursor).trim()) {
    throw new Error('Legacy lesson contains malformed directive attributes')
  }
  return out
}

function parseRuntimeOptions(body: string): string[] {
  const out: string[] = []
  for (const line of body.split('\n')) {
    const match = line.match(/^\s*[-*]\s+(.*?)\s*$/)
    if (match) out.push(match[1]!)
  }
  return out
}

/** Extract questions permissively from already-validated stored lesson content. */
export function parseLessonQuestions(markdown: string): LessonQuestion[] {
  const lines = markdown.split('\n')
  const questions: LessonQuestion[] = []

  for (let i = 0; i < lines.length; i++) {
    const openMatch = lines[i]!.match(RUNTIME_DIRECTIVE_OPEN_RE)
    if (!openMatch) continue

    const kind = openMatch[1]! as QuestionKind
    const attrs = parseRuntimeAttributes(openMatch[2]!)
    let j = i + 1
    const inner: string[] = []
    while (j < lines.length) {
      if (lines[j]!.trim() === ':::') break
      inner.push(lines[j]!)
      j++
    }
    const body = inner.join('\n')
    const id = attrs.id
    if (!id) {
      i = j
      continue
    }
    const prompt = attrs.prompt ?? ''
    const points = parsePoints(attrs.points)

    switch (kind) {
      case 'multiple-choice': {
        const options = parseRuntimeOptions(body)
        const answerIndex = Number.parseInt(attrs.answer ?? '', 10)
        if (
          Number.isFinite(answerIndex) &&
          answerIndex >= 0 &&
          answerIndex < options.length
        ) {
          questions.push({
            kind,
            id,
            prompt,
            options,
            answerIndex,
            ...(points === null ? {} : { points }),
          })
        }
        break
      }
      case 'true-false': {
        const answer = (attrs.answer ?? '').toLowerCase() === 'true'
        questions.push({
          kind,
          id,
          prompt,
          answer,
          ...(points === null ? {} : { points }),
        })
        break
      }
      case 'numeric': {
        const answer = Number.parseFloat(attrs.answer ?? 'NaN')
        const tolerance = Number.parseFloat(attrs.tolerance ?? '0')
        if (Number.isFinite(answer)) {
          questions.push({
            kind,
            id,
            prompt,
            answer,
            tolerance: Number.isFinite(tolerance) ? tolerance : 0,
            ...(points === null ? {} : { points }),
          })
        }
        break
      }
      case 'text': {
        const answer = attrs.answer ?? ''
        const caseSensitive =
          (attrs.case ?? 'insensitive').toLowerCase() === 'sensitive'
        questions.push({
          kind,
          id,
          prompt,
          answer,
          caseSensitive,
          ...(points === null ? {} : { points }),
        })
        break
      }
      case 'manual': {
        const points = parsePoints(attrs.points)
        if (points !== null) {
          questions.push({
            kind,
            id,
            prompt,
            points,
            required: (attrs.required ?? 'true').toLowerCase() === 'true',
            ...(attrs.rubric === undefined ? {} : { rubric: attrs.rubric }),
          })
        }
        break
      }
      case 'interactive': {
        const widget = attrs.widget ?? ''
        const target = attrs.target ?? ''
        if (widget && target) {
          questions.push({ kind, id, prompt, widget, target })
        }
        break
      }
      case 'reflection': {
        const required = (attrs.required ?? 'false').toLowerCase() === 'true'
        questions.push({ kind, id, prompt, required })
        break
      }
      case 'file-upload': {
        const accept = attrs.accept ?? ''
        const required = (attrs.required ?? 'false').toLowerCase() === 'true'
        const maxBytesRaw = Number.parseInt(attrs.maxBytes ?? '0', 10)
        const maxBytes =
          Number.isFinite(maxBytesRaw) && maxBytesRaw > 0 ? maxBytesRaw : 0
        questions.push({ kind, id, prompt, accept, required, maxBytes })
        break
      }
    }

    i = j
  }

  return questions
}

function legacyPublicBodyFrom(markdown: string): string {
  return markdown
    .split('\n')
    .map((line) => {
      const opening = line.match(RUNTIME_DIRECTIVE_OPEN_RE)
      if (!opening) return line

      const attributes = parseCompleteLegacyAttributes(opening[2]!)
      delete attributes.answer
      delete attributes.rubric
      const publicAttributes = Object.entries(attributes)
        .map(([key, value]) => {
          const escaped = value
            .replaceAll('&', '&amp;')
            .replaceAll('"', '&quot;')
          return `${key}="${escaped}"`
        })
        .join(' ')
      const indent = line.match(/^\s*/)?.[0] ?? ''
      return `${indent}:::${opening[1]}{${publicAttributes}}`
    })
    .join('\n')
}

function requireCompleteLegacyQuestionCorpus(
  markdown: string,
  gradingSpec: LessonQuestion[],
): void {
  const candidate = /^\s*:+\s*(multiple-choice|true-false|numeric|text|manual|interactive|reflection|file-upload)(?:\{|(?=\s|$))/
  const containerCandidate = /^\s*:+\s*([^:\s{]+)(?:\{|(?=\s|$))/
  const lines = markdown.split('\n')
  const structure = markdownStructure(markdown)
  const nestedContainerCandidate = /:+\s*[^:\s{]+(?:\{|(?=\s|$))/
  const nestedQuestionCandidate = /:+\s*(?:multiple-choice|true-false|numeric|text|manual|interactive|reflection|file-upload)(?:\{|(?=\s|$))/
  for (let i = 0; i < lines.length; i++) {
    if (structure.inertLines.has(i)) continue
    const scannable = (structure.inlineCodeRangesByLine.get(i) ?? []).reduce(
      (source, [start, end]) =>
        source.slice(0, start) + ' '.repeat(end - start) + source.slice(end),
      lines[i]!,
    )
    if (
      (nestedContainerCandidate.test(scannable) &&
        !containerCandidate.test(scannable)) ||
      (nestedQuestionCandidate.test(scannable) && !candidate.test(scannable))
    ) {
      throw new Error('Legacy lesson contains an unsupported nested directive')
    }
    const container = scannable.match(containerCandidate)
    if (
      container &&
      container[1] !== 'widget' &&
      !QUESTION_KINDS.has(container[1] as QuestionKind)
    ) {
      throw new Error(`Legacy lesson contains unsupported directive ${container[1]}`)
    }
  }

  let openingCount = 0
  const questionIds = new Set<string>()
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    if (!candidate.test(line)) continue
    const opening = line.match(RUNTIME_DIRECTIVE_OPEN_RE)
    if (!opening) {
      throw new Error('Legacy lesson contains an unparseable question directive')
    }
    const attributes = parseCompleteLegacyAttributes(opening[2]!)
    const kind = opening[1]! as QuestionKind
    for (const attribute of Object.keys(attributes)) {
      if (!QUESTION_ATTRIBUTES[kind].has(attribute) || attribute === 'diagram') {
        throw new Error(
          `Legacy ${kind} question has unknown attribute ${attribute}`,
        )
      }
    }
    let closingIndex = i + 1
    while (closingIndex < lines.length && lines[closingIndex]!.trim() !== ':::') {
      if (candidate.test(lines[closingIndex]!)) {
        throw new Error('Legacy lesson contains an unterminated question directive')
      }
      closingIndex++
    }
    if (closingIndex === lines.length) {
      throw new Error('Legacy lesson contains an unterminated question directive')
    }

    const id = attributes.id
    if (
      id &&
      (
        id.length > 64 ||
        !/^[\w.-]+$/.test(id) ||
        id === 'prototype' ||
        Object.hasOwn(Object.prototype, id)
      )
    ) {
      throw new Error(
        `Legacy ${kind} question ${id} requires an id of at most 64 characters using only letters, numbers, underscore, dot, or dash and not a reserved property name`,
      )
    }
    if (id && questionIds.has(id)) {
      throw new Error('Legacy lesson contains duplicate question ids')
    }
    if (id) questionIds.add(id)

    if (
      attributes.required !== undefined &&
      !/^(?:true|false)$/.test(attributes.required)
    ) {
      throw new Error('Legacy lesson has an invalid required attribute')
    }
    if (
      attributes.case !== undefined &&
      !/^(?:sensitive|insensitive)$/.test(attributes.case)
    ) {
      throw new Error('Legacy lesson has an invalid case attribute')
    }
    if (attributes.maxBytes !== undefined) {
      const maxBytes = Number(attributes.maxBytes)
      if (
        !/^\d+$/.test(attributes.maxBytes) ||
        !Number.isSafeInteger(maxBytes) ||
        maxBytes <= 0
      ) {
        throw new Error('Legacy lesson has an invalid maxBytes attribute')
      }
    }
    if (attributes.points !== undefined && parsePoints(attributes.points) === null) {
      throw new Error('Legacy lesson has an invalid points attribute')
    }
    if (
      opening[1] === 'multiple-choice' &&
      parseAnswerIndex(attributes.answer) === null
    ) {
      throw new Error('Legacy multiple-choice question has an invalid answer')
    }
    if (opening[1] === 'numeric') {
      const answer = parseDecimalNumber(attributes.answer)
      const tolerance = attributes.tolerance === undefined
        ? 0
        : parseDecimalNumber(attributes.tolerance)
      if (answer === null || tolerance === null || tolerance < 0) {
        throw new Error('Legacy numeric question has an invalid answer')
      }
    }
    if (
      opening[1] === 'true-false' &&
      !/^(?:true|false)$/i.test(attributes.answer ?? '')
    ) {
      throw new Error('Legacy true-false question has an invalid answer')
    }
    if (
      opening[1] === 'text' &&
      !(attributes.answer ?? '').trim()
    ) {
      throw new Error('Legacy text question has an invalid answer')
    }
    openingCount++
    i = closingIndex
  }
  if (gradingSpec.length !== openingCount) {
    throw new Error('Legacy lesson contains a question the runtime parser omitted')
  }
}

/**
 * Compile a stored pre-validation lesson through the historical permissive
 * parser. This boundary is intentionally distinct from the authoring compiler:
 * new content must never acquire legacy parsing semantics accidentally.
 */
export function compileLegacyLesson(markdown: string): CompiledLesson {
  const compilerVersion = LEGACY_LESSON_COMPILER_VERSION
  const graderVersion = LEGACY_LESSON_GRADER_VERSION
  const gradingSpec = parseLessonQuestions(markdown)
  requireCompleteLegacyQuestionCorpus(markdown, gradingSpec)
  return {
    compilerVersion,
    graderVersion,
    revisionVersion: lessonRevisionVersion(compilerVersion, graderVersion),
    gradingSpec,
    publicQuestions: publicQuestionsFrom(gradingSpec),
    publicBody: legacyPublicBodyFrom(markdown),
  }
}

// ===================== GRADER =====================

export interface GradeResult {
  /** Per-graded-question correctness map. */
  perQuestion: Record<string, boolean | number>
  correctCount: number
  gradedCount: number
  allGradedCorrect: boolean
}

/**
 * Grade a submission against the question list extracted from the lesson.
 * `answers` is what the student sent: {[questionId]: string}.
 *
 * Rules:
 *   - multiple-choice: answer is the stringified index (e.g. "2"), matched
 *     against `answerIndex`.
 *   - true-false: answer is "true" or "false" (case-insensitive).
 *   - numeric: answer parsed as float, compared with tolerance.
 *   - text: compared case-sensitively or insensitively, trimmed both sides.
 *   - interactive: answer is the exact "<target>:correct" widget sentinel.
 *   - reflection (non-graded): skipped.
 *
 * Any graded question the student didn't answer counts as wrong.
 */
export function gradeSubmission(
  questions: LessonQuestion[],
  answers: Record<string, string>,
  graderVersion = LESSON_GRADER_VERSION,
): GradeResult {
  assertSupportedLessonGraderVersion(graderVersion)

  const perQuestion: Record<string, boolean | number> = {}

  for (const q of questions) {
    if (!isGraded(q, graderVersion)) continue
    const raw = answers[q.id] ?? ''
    const ok = gradeOne(q, raw, graderVersion)
    perQuestion[q.id] = ok
  }

  const pointScore = scoreLessonGradeResults(
    questions,
    perQuestion,
    graderVersion,
  )
  return {
    perQuestion,
    correctCount: pointScore.fullCreditCount,
    gradedCount: pointScore.questionCount,
    allGradedCorrect: pointScore.allFullCredit,
  }
}

export interface LessonPointScore {
  pointsEarned: number
  pointsPossible: number
  pendingManualCount: number
  fullCreditCount: number
  questionCount: number
  allFullCredit: boolean
}

/** The questions that count toward a score, each with its weight. */
export function scoredQuestions(questions: LessonQuestion[], graderVersion = LESSON_GRADER_VERSION) {
  return questions
    .filter((question) => question.kind === 'manual' || isGraded(question, graderVersion))
    .map((question) => ({ question, points: 'points' in question ? (question.points ?? 1) : 1 }))
}

/** Convert immutable question weights plus stored auto/manual verdicts into a score. */
export function scoreLessonGradeResults(
  questions: LessonQuestion[],
  results: unknown,
  graderVersion = LESSON_GRADER_VERSION,
): LessonPointScore {
  assertSupportedLessonGraderVersion(graderVersion)
  const validatedResults = validateStoredLessonGradeResults(
    questions,
    results,
    graderVersion,
  )

  let pointsEarned = 0
  let pointsPossible = 0
  let pendingManualCount = 0
  let fullCreditCount = 0
  let questionCount = 0

  for (const { question, points } of scoredQuestions(questions, graderVersion)) {
    const manual = question.kind === 'manual'
    pointsPossible += points
    questionCount++
    const result = validatedResults[question.id]

    if (manual) {
      if (result === undefined) {
        pendingManualCount++
        continue
      }
      if (typeof result !== 'number') {
        throw new Error(`Malformed lesson grade results: invalid manual score for "${question.id}"`)
      }
      pointsEarned += result
      if (result === points) fullCreditCount++
      continue
    }

    if (result === true) {
      pointsEarned += points
      fullCreditCount++
    }
  }

  return {
    pointsEarned,
    pointsPossible,
    pendingManualCount,
    fullCreditCount,
    questionCount,
    allFullCredit:
      pointsPossible > 0 &&
      pendingManualCount === 0 &&
      pointsEarned === pointsPossible,
  }
}

function validateStoredLessonGradeResults(
  questions: LessonQuestion[],
  results: unknown,
  graderVersion: string,
): Record<string, boolean | number> {
  if (!results || typeof results !== 'object' || Array.isArray(results)) {
    throw new Error('Malformed lesson grade results: expected an object')
  }

  const storedResults = results as Record<string, unknown>
  const questionsById = new Map<string, LessonQuestion>()
  for (const question of questions) {
    if (questionsById.has(question.id)) {
      throw new Error(`Malformed lesson grading specification: duplicate question id "${question.id}"`)
    }
    questionsById.set(question.id, question)
  }

  for (const [questionId, result] of Object.entries(storedResults)) {
    const question = questionsById.get(questionId)
    if (!question) {
      throw new Error(`Malformed lesson grade results: unknown question id "${questionId}"`)
    }
    if (question.kind === 'manual') {
      if (
        typeof result !== 'number' ||
        !Number.isFinite(result) ||
        result < 0 ||
        result > question.points
      ) {
        throw new Error(`Malformed lesson grade results: invalid manual score for "${questionId}"`)
      }
      continue
    }
    if (!isGraded(question, graderVersion) || typeof result !== 'boolean') {
      throw new Error(`Malformed lesson grade results: invalid automatic result for "${questionId}"`)
    }
  }

  for (const question of questions) {
    if (
      isGraded(question, graderVersion) &&
      typeof storedResults[question.id] !== 'boolean'
    ) {
      throw new Error(`Malformed lesson grade results: missing automatic result for "${question.id}"`)
    }
  }

  return storedResults as Record<string, boolean | number>
}

function gradeOne(
  q: LessonQuestion,
  raw: string,
  graderVersion: string,
): boolean {
  switch (q.kind) {
    case 'multiple-choice': {
      const idx = Number.parseInt(raw, 10)
      return Number.isFinite(idx) && idx === q.answerIndex
    }
    case 'true-false': {
      const v = raw.trim().toLowerCase()
      if (v !== 'true' && v !== 'false') return false
      return (v === 'true') === q.answer
    }
    case 'numeric': {
      const v = Number.parseFloat(raw)
      if (!Number.isFinite(v)) return false
      return Math.abs(v - q.answer) <= q.tolerance
    }
    case 'text': {
      const a = raw.trim()
      const expected = q.answer.trim()
      return q.caseSensitive ? a === expected : a.toLowerCase() === expected.toLowerCase()
    }
    case 'manual':
      return true
    case 'interactive': {
      // The legacy implementation accepted the browser-visible sentinel.
      // Current revisions fail closed until the server can verify interaction.
      return graderVersion === LEGACY_LESSON_GRADER_VERSION
        ? raw === `${q.target}:correct`
        : false
    }
    case 'reflection':
    case 'file-upload':
      // Both are reviewed by humans, not auto-graded. They never count
      // against `allGradedCorrect` (see `isGraded`), but if `gradeOne`
      // is ever called on them defensively, the safe answer is true.
      return true
  }
}

/** True iff all `required` reflection prompts have non-empty answers. */
export function allRequiredReflectionsAnswered(
  questions: LessonQuestion[],
  answers: Record<string, string>,
): boolean {
  for (const q of questions) {
    if (q.kind !== 'reflection') continue
    if (!q.required) continue
    const v = (answers[q.id] ?? '').trim()
    if (!v) return false
  }
  return true
}

/** True iff every required instructor-graded response is non-blank. */
export function allRequiredManualAnswersProvided(
  questions: LessonQuestion[],
  answers: Record<string, string>,
): boolean {
  return questions.every(
    (question) =>
      question.kind !== 'manual' ||
      !question.required ||
      !!(answers[question.id] ?? '').trim(),
  )
}

/**
 * True iff all `required` file-upload directives have an answer that
 * matches the upload-ref shape. Empty / unset / non-ref strings count
 * as missing.
 */
export function allRequiredFileUploadsBound(
  questions: LessonQuestion[],
  answers: Record<string, string>,
): boolean {
  for (const q of questions) {
    if (q.kind !== 'file-upload') continue
    if (!q.required) continue
    const v = (answers[q.id] ?? '').trim()
    if (!isUploadRef(v)) return false
  }
  return true
}
