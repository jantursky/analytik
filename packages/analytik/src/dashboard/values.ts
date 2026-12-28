import { countryName } from './format'
import { msg, t } from './i18n'

/**
 * Values recorded from a fixed list, under the dimension or field that holds them. They are translated on display
 * only: filters, the address and CSV files keep the recorded value.
 */
const FIXED: Record<string, Record<string, string>> = {
  channel: {
    Direct: msg('Direct'),
    'Organic Search': msg('Organic Search'),
    'Organic Social': msg('Organic Social'),
    AI: msg('AI'),
    Referral: msg('Referral'),
    Email: msg('Email'),
    Paid: msg('Paid'),
  },
  device: { Desktop: msg('Desktop'), Mobile: msg('Mobile'), Tablet: msg('Tablet') },
  type: {
    pageview: msg('Pageview'),
    goal: msg('Goal'),
    outbound: msg('Outbound link'),
    revenue: msg('Revenue'),
    identify: msg('Sign-in'),
  },
}

/** A recorded value as the dashboard shows it; values that are not from a fixed list stay as they are. */
export function valueLabel(dimension: string, value: string): string {
  if (dimension === 'country' && value) return countryName(value)
  const label = FIXED[dimension]?.[value]
  return label ? t(label) : value
}
