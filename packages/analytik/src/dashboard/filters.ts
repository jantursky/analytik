import type { Filters } from '../shared/types'
import { PROP_PREFIX } from '../shared/dimensions'
import type { Dimension } from '../shared/types'
import { languageTag, msg, t } from './i18n'
import { valueLabel } from './values'
import { DIMENSION_LABELS } from './dimension-labels'

/**
 * The filter syntax of the API as the editor and the chips see it: `a|b` is either, a leading `!` turns the whole list
 * around, `*x*` contains and `x*` starts with. Properties are matched exactly, so their values are taken as they are.
 */

export type Operator = 'is' | 'not' | 'contains' | 'notContains'

export const OPERATOR_LABELS: Record<Operator, string> = {
  is: msg('is'),
  not: msg('is not'),
  contains: msg('contains'),
  notContains: msg('does not contain'),
}

export type Match = 'is' | 'contains' | 'starts'

export interface ParsedFilter {
  negated: boolean
  values: { match: Match; text: string }[]
}

export const isProp = (dimension: string): boolean => dimension.startsWith(PROP_PREFIX)

export function parseFilter(dimension: string, raw: string): ParsedFilter {
  const negated = raw.startsWith('!')
  const parts = (negated ? raw.slice(1) : raw).split('|')
  return {
    negated,
    values: parts.map((part) => {
      if (!isProp(dimension)) {
        if (part.length >= 3 && part.startsWith('*') && part.endsWith('*'))
          return { match: 'contains', text: part.slice(1, -1) }
        if (part.endsWith('*')) return { match: 'starts', text: part.slice(0, -1) }
      }
      return { match: 'is', text: part }
    }),
  }
}

/** The filter value an operator and its values stand for. */
export function formatFilter(operator: Operator, values: readonly string[]): string {
  const contains = operator === 'contains' || operator === 'notContains'
  const list = values.map((value) => (contains ? `*${value}*` : value)).join('|')
  return operator === 'not' || operator === 'notContains' ? `!${list}` : list
}

/**
 * What the editor shows for a stored filter. A list that only contains is edited as "contains"; anything else as "is",
 * with the `*` of a value kept, so saving it unchanged writes the same filter.
 */
export function editable(dimension: string, raw: string): { operator: Operator; values: string[] } {
  const { negated, values } = parseFilter(dimension, raw)
  const contains = values.every((value) => value.match === 'contains')
  const written = (value: ParsedFilter['values'][number]): string => {
    if (contains || value.match === 'is') return value.text
    return value.match === 'contains' ? `*${value.text}*` : `${value.text}*`
  }
  const operator = contains ? (negated ? 'notContains' : 'contains') : negated ? 'not' : 'is'
  return { operator, values: values.map(written) }
}

export function dimensionLabel(dimension: string): string {
  if (isProp(dimension)) return dimension.slice(PROP_PREFIX.length)
  return dimension in DIMENSION_LABELS ? t(DIMENSION_LABELS[dimension as Dimension]) : dimension
}

const CLAUSES: Record<Match, [plain: string, negated: string]> = {
  is: [msg('{dimension} is {value}'), msg('{dimension} is not {value}')],
  contains: [msg('{dimension} contains {value}'), msg('{dimension} does not contain {value}')],
  starts: [msg('{dimension} starts with {value}'), msg('{dimension} does not start with {value}')],
}

/** A filter as a sentence, such as "Channel is not Direct" or "Country is Germany or Austria". */
export function describeFilter(dimension: string, raw: string): string {
  const { negated, values } = parseFilter(dimension, raw)
  const list = (items: string[], type: 'conjunction' | 'disjunction'): string =>
    new Intl.ListFormat(languageTag(), { type }).format(items)
  const clauses = (['is', 'contains', 'starts'] as const).flatMap((match) => {
    const texts = values
      .filter((value) => value.match === match)
      .map((value) => (value.text ? valueLabel(dimension, value.text) : t('(none)')))
    if (texts.length === 0) return []
    return [
      t(CLAUSES[match][negated ? 1 : 0], { dimension: dimensionLabel(dimension), value: list(texts, 'disjunction') }),
    ]
  })
  // Excluded values are all left out, so their clauses hold together.
  return list(clauses, negated ? 'conjunction' : 'disjunction')
}

/** Every filter of a set as one line. */
export const describeFilters = (filters: Filters): string =>
  Object.entries(filters)
    .flatMap(([dimension, value]) => (value == null ? [] : [describeFilter(dimension, value)]))
    .join(', ')
