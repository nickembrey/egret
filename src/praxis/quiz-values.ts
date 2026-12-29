import { z } from 'zod'

const name = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,47}$/)
  .refine(value => !Object.hasOwn(Object.prototype, value), 'Choose another variable name')
const finite = z.number().finite().min(-1e9).max(1e9)
const common = { name, label: z.string().trim().min(1).max(100) }
const numberVariable = z.object({ ...common, kind: z.literal('number'), min: finite, max: finite,
  step: z.number().finite().positive().max(1e9).default(1) }).strict()
const choiceVariable = z.object({ ...common, kind: z.literal('choice'),
  choices: z.array(z.string().min(1).max(500)).min(1).max(200) }).strict()
const calculatedVariable = z.object({ ...common, kind: z.literal('calculated'),
  formula: z.string().trim().min(1).max(1_000) }).strict()

export const quizVariableSchema = z.discriminatedUnion('kind', [numberVariable, choiceVariable, calculatedVariable])
export type QuizVariable = z.infer<typeof quizVariableSchema>
export type QuizValue = string | number
export type QuizValues = Record<string, QuizValue>
export type PublicQuizValue = { name: string; label: string; kind: 'randomized' | 'calculated'; value: QuizValue }

/** Decimal steps use an integer lattice, so 0.1 + 0.2 does not produce a
 * surprising displayed endpoint. Precision and draw count are bounded. */
function lattice(variable: z.infer<typeof numberVariable>) {
  const places = (value: number) => {
    const [mantissa, exponent = '0'] = String(value).toLowerCase().split('e')
    return Math.max(0, (mantissa!.split('.')[1]?.length ?? 0) - Number(exponent))
  }
  const precision = Math.max(places(variable.min), places(variable.max), places(variable.step))
  if (precision > 6) throw new Error(`${variable.name}: use at most six decimal places`)
  const scale = 10 ** precision
  const min = Math.round(variable.min * scale), max = Math.round(variable.max * scale)
  const step = Math.round(variable.step * scale)
  if (![min, max, step, max - min].every(Number.isSafeInteger) || step <= 0 || max < min) {
    throw new Error(`${variable.name}: invalid number range`)
  }
  if ((max - min) % step !== 0) throw new Error(`${variable.name}: the step must reach the maximum exactly`)
  const count = (max - min) / step + 1
  if (count > 1_000_000) throw new Error(`${variable.name}: choose a range with at most 1,000,000 values`)
  return { min, step, scale, count }
}

type Expression = { kind: 'literal'; value: QuizValue }
  | { kind: 'reference'; name: string }
  | { kind: 'unary'; operator: '+' | '-'; value: Expression }
  | { kind: 'binary'; operator: string; left: Expression; right: Expression }
  | { kind: 'call'; name: string; args: Expression[] }
const functions: Record<string, { minimum: number; maximum: number; run: (...args: number[]) => number }> = {
  abs: { minimum: 1, maximum: 1, run: Math.abs }, floor: { minimum: 1, maximum: 1, run: Math.floor },
  ceil: { minimum: 1, maximum: 1, run: Math.ceil }, round: { minimum: 1, maximum: 1, run: Math.round },
  min: { minimum: 2, maximum: 20, run: Math.min }, max: { minimum: 2, maximum: 20, run: Math.max },
}

/** A bounded arithmetic grammar, never JavaScript or an eval-like API. */
function parseFormula(source: string): Expression {
  const tokens = source.match(/\s+|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|"(?:[^"\\\r\n]|\\["\\])*"|[A-Za-z][A-Za-z0-9_]*|[()+\-*/%,]|./g)
    ?.filter(token => !/^\s+$/.test(token)) ?? []
  if (!tokens.length || tokens.length > 250) throw new Error('A formula requires 1–250 tokens')
  let position = 0
  const take = () => tokens[position++]
  const parse = (minimum = 0, depth = 0): Expression => {
    if (depth > 32) throw new Error('Formula nesting exceeds 32 levels')
    const token = take()
    let left: Expression
    if (token === '(') {
      left = parse(0, depth + 1)
      if (take() !== ')') throw new Error('Formula has an unclosed parenthesis')
    } else if (token === '+' || token === '-') {
      left = { kind: 'unary', operator: token, value: parse(3, depth + 1) }
    } else if (token && /^(?:\d|\.\d)/.test(token)) {
      const value = Number(token)
      if (!Number.isFinite(value)) throw new Error('Formula contains a non-finite number')
      left = { kind: 'literal', value }
    } else if (token?.startsWith('"') && token.endsWith('"')) {
      left = { kind: 'literal', value: JSON.parse(token) as string }
    } else if (token && /^[A-Za-z][A-Za-z0-9_]*$/.test(token)) {
      if (tokens[position] === '(') {
        const operation = Object.hasOwn(functions, token) ? functions[token] : undefined
        if (!operation) throw new Error(`Unknown formula function: ${token}`)
        take()
        const args: Expression[] = []
        if (tokens[position] !== ')') {
          do { args.push(parse(0, depth + 1)) } while (tokens[position] === ',' && take())
        }
        if (take() !== ')') throw new Error('Formula has an unclosed function call')
        if (args.length < operation.minimum || args.length > operation.maximum) throw new Error(`Invalid argument count for ${token}`)
        left = { kind: 'call', name: token, args }
      } else left = { kind: 'reference', name: token }
    } else throw new Error(`Unexpected formula token: ${token ?? 'end of formula'}`)
    while (position < tokens.length) {
      const operator = tokens[position]!
      const precedence = ['+', '-'].includes(operator) ? 1 : ['*', '/', '%'].includes(operator) ? 2 : 0
      if (precedence === 0 || precedence < minimum) break
      take()
      left = { kind: 'binary', operator, left, right: parse(precedence + 1, depth + 1) }
    }
    return left
  }
  const expression = parse()
  if (position !== tokens.length) throw new Error(`Unexpected formula token: ${tokens[position]}`)
  return expression
}

function references(expression: Expression): string[] {
  switch (expression.kind) {
    case 'reference': return [expression.name]
    case 'unary': return references(expression.value)
    case 'binary': return [...references(expression.left), ...references(expression.right)]
    case 'call': return expression.args.flatMap(references)
    default: return []
  }
}
function numeric(value: QuizValue): number {
  if (typeof value !== 'number') throw new Error('Arithmetic requires numbers; use + to join text')
  return value
}
function bounded(value: QuizValue): QuizValue {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER) throw new Error('Calculated number is outside the supported range')
    return Object.is(value, -0) ? 0 : value
  }
  if (value.length > 2_000) throw new Error('Calculated text exceeds 2,000 characters')
  return value
}
function evaluate(expression: Expression, resolve: (name: string) => QuizValue): QuizValue {
  switch (expression.kind) {
    case 'literal': return expression.value
    case 'reference': return resolve(expression.name)
    case 'unary': return bounded((expression.operator === '-' ? -1 : 1) * numeric(evaluate(expression.value, resolve)))
    case 'call': return bounded(functions[expression.name]!.run(...expression.args.map(arg => numeric(evaluate(arg, resolve)))))
    case 'binary': {
      const left = evaluate(expression.left, resolve), right = evaluate(expression.right, resolve)
      if (expression.operator === '+') return bounded(typeof left === 'string' || typeof right === 'string'
        ? String(left) + String(right) : left + right)
      const a = numeric(left), b = numeric(right)
      if ((expression.operator === '/' || expression.operator === '%') && b === 0) throw new Error('Formula divides by zero')
      return bounded(expression.operator === '-' ? a - b : expression.operator === '*' ? a * b
        : expression.operator === '/' ? a / b : a % b)
    }
  }
}

type Domain = { kind: 'number'; min: number; max: number } | { kind: 'text'; length: number }
/** Conservative bounds reject formulas that could fail for a student's draw.
 * Correlated expressions may need rewriting to make a nonzero divisor explicit. */
function validateDomains(variables: QuizVariable[]) {
  const known = new Map(variables.map(variable => [variable.name, variable])), domains = new Map<string, Domain>()
  const interval = (min: number, max: number): Domain => {
    bounded(min); bounded(max)
    return { kind: 'number', min, max }
  }
  const numbers = (domain: Domain) => {
    if (domain.kind !== 'number') throw new Error('Arithmetic requires numbers; use + to join text')
    return domain
  }
  const textLength = (domain: Domain) => domain.kind === 'text' ? domain.length : 32
  const evaluateDomain = (expression: Expression): Domain => {
    switch (expression.kind) {
      case 'literal': return typeof expression.value === 'number' ? interval(expression.value, expression.value)
        : { kind: 'text', length: expression.value.length }
      case 'reference': return resolve(expression.name)
      case 'unary': {
        const value = numbers(evaluateDomain(expression.value))
        return expression.operator === '-' ? interval(-value.max, -value.min) : value
      }
      case 'call': {
        const args = expression.args.map(arg => numbers(evaluateDomain(arg))), first = args[0]!
        if (expression.name === 'abs') return interval(first.min <= 0 && first.max >= 0 ? 0 : Math.min(Math.abs(first.min), Math.abs(first.max)),
          Math.max(Math.abs(first.min), Math.abs(first.max)))
        const operation = functions[expression.name]!.run
        return interval(operation(...args.map(arg => arg.min)), operation(...args.map(arg => arg.max)))
      }
      case 'binary': {
        const left = evaluateDomain(expression.left), right = evaluateDomain(expression.right)
        if (expression.operator === '+' && (left.kind === 'text' || right.kind === 'text')) {
          const length = textLength(left) + textLength(right)
          if (length > 2000) throw new Error('Calculated text exceeds 2,000 characters for a possible value')
          return { kind: 'text', length }
        }
        const a = numbers(left), b = numbers(right)
        if (expression.operator === '+') return interval(a.min + b.min, a.max + b.max)
        if (expression.operator === '-') return interval(a.min - b.max, a.max - b.min)
        if (expression.operator === '*') {
          const products = [a.min * b.min, a.min * b.max, a.max * b.min, a.max * b.max]
          return interval(Math.min(...products), Math.max(...products))
        }
        if (b.min <= 0 && b.max >= 0) throw new Error('Formula divides by zero for a possible range. Use a divisor whose range stays above or below zero.')
        if (expression.operator === '/') {
          const ratios = [a.min / b.min, a.min / b.max, a.max / b.min, a.max / b.max]
          return interval(Math.min(...ratios), Math.max(...ratios))
        }
        const maximum = Math.max(Math.abs(b.min), Math.abs(b.max))
        return interval(a.min < 0 ? -maximum : 0, a.max > 0 ? maximum : 0)
      }
    }
  }
  const resolve = (name: string): Domain => {
    const cached = domains.get(name)
    if (cached) return cached
    const variable = known.get(name)!
    const domain = variable.kind === 'number' ? interval(variable.min, variable.max)
      : variable.kind === 'choice' ? { kind: 'text' as const, length: Math.max(...variable.choices.map(value => value.length)) }
        : evaluateDomain(parseFormula(variable.formula))
    domains.set(name, domain)
    return domain
  }
  for (const name of known.keys()) resolve(name)
}

export const quizVariablesSchema = z.array(quizVariableSchema).min(1).max(40).superRefine((variables, ctx) => {
  try {
    const known = new Map(variables.map(variable => [variable.name, variable]))
    if (known.size !== variables.length) throw new Error('Variable names must be unique')
    const dependencies = new Map<string, string[]>()
    for (const variable of variables) {
      if (variable.kind === 'number') lattice(variable)
      if (variable.kind === 'choice' && new Set(variable.choices).size !== variable.choices.length) throw new Error(`${variable.name}: choices must be unique`)
      dependencies.set(variable.name, variable.kind === 'calculated' ? references(parseFormula(variable.formula)) : [])
    }
    const completed = new Set<string>(), visiting = new Set<string>()
    const visit = (key: string) => {
      if (!known.has(key)) throw new Error(`Unknown variable: ${key}`)
      if (visiting.has(key)) throw new Error(`Circular calculation involving ${key}`)
      if (completed.has(key)) return
      visiting.add(key)
      for (const dependency of dependencies.get(key)!) visit(dependency)
      visiting.delete(key); completed.add(key)
    }
    for (const key of known.keys()) visit(key)
    validateDomains(variables)
  } catch (error) { ctx.addIssue({ code: 'custom', message: error instanceof Error ? error.message : 'Invalid quiz variables' }) }
})

/** The server supplies a uniform integer draw. Existing attempts pass their
 * retained values instead of calling this function again. */
export function generateQuizValues(input: unknown, draw: (exclusiveMaximum: number) => number): QuizValues {
  const variables = quizVariablesSchema.parse(input)
  const selected: QuizValues = Object.create(null)
  const sample = (count: number) => {
    const index = draw(count)
    if (!Number.isInteger(index) || index < 0 || index >= count) throw new Error('Random draw is outside its range')
    return index
  }
  for (const variable of variables) {
    if (variable.kind === 'number') {
      const { min, step, scale, count } = lattice(variable)
      selected[variable.name] = (min + sample(count) * step) / scale
    } else if (variable.kind === 'choice') selected[variable.name] = variable.choices[sample(variable.choices.length)]!
  }
  return resolveQuizValues(variables, selected)
}

/** Retained inputs are checked against their original definition. Calculations
 * are recomputed and checked, never trusted from browser-provided values. */
export function resolveQuizValues(input: unknown, retained: QuizValues): QuizValues {
  const variables = quizVariablesSchema.parse(input)
  const known = new Map(variables.map(variable => [variable.name, variable]))
  if (Object.keys(retained).some(key => !known.has(key))) throw new Error('Retained values contain an unknown variable')
  const resolved: QuizValues = Object.create(null)
  const resolve = (key: string): QuizValue => {
    if (Object.hasOwn(resolved, key)) return resolved[key]!
    const variable = known.get(key)!
    let value: QuizValue
    if (variable.kind === 'calculated') {
      value = evaluate(parseFormula(variable.formula), resolve)
      if (Object.hasOwn(retained, key) && retained[key] !== value) throw new Error(`Retained calculation differs: ${key}`)
    } else {
      if (!Object.hasOwn(retained, key)) throw new Error(`Missing retained value: ${key}`)
      value = retained[key]!
      if (variable.kind === 'choice') {
        if (typeof value !== 'string' || !variable.choices.includes(value)) throw new Error(`Invalid retained choice: ${key}`)
      } else {
        const { min, step, scale, count } = lattice(variable)
        const index = (Math.round(numeric(value) * scale) - min) / step
        if (!Number.isInteger(index) || index < 0 || index >= count || (min + index * step) / scale !== value) {
          throw new Error(`Invalid retained number: ${key}`)
        }
      }
    }
    resolved[key] = bounded(value)
    return resolved[key]!
  }
  for (const key of known.keys()) resolve(key)
  return resolved
}

export function quizValueReferences(text: string): string[] {
  return [...text.matchAll(/\[\[([A-Za-z][A-Za-z0-9_]{0,47})\]\]/g)].map(match => match[1]!)
}

/** Only explicitly displayed variables leave the server. An answer-only
 * calculation and all formulas stay private. */
export function publicQuizValues(variables: QuizVariable[], values: QuizValues, publicText: string): PublicQuizValue[] {
  const shown = new Set(quizValueReferences(publicText))
  const known = new Map(variables.map(variable => [variable.name, variable]))
  return [...shown].map(key => {
    const variable = known.get(key)
    if (!variable || !Object.hasOwn(values, key)) throw new Error(`Unknown displayed variable: ${key}`)
    return { name: key, label: variable.label, kind: variable.kind === 'calculated' ? 'calculated' : 'randomized', value: values[key]! }
  })
}
