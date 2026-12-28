import type { Migration } from '../types'
import { init } from './0001_init'
import { imported } from './0002_imported'
import { ignoreAdmins } from './0003_ignore_admins'
import { botRequests } from './0004_bot_requests'
import { notifications } from './0005_notifications'
import { shareLinks } from './0006_share_links'
import { annotations } from './0007_annotations'
import { goalTargets } from './0008_goal_targets'
import { vitals } from './0009_vitals'
import { siteSync } from './0010_site_sync'
import { hotIndexes } from './0011_hot_indexes'
import { eventNameIndex } from './0012_event_name_index'
import { outboundWebhooks } from './0013_outbound_webhooks'
import { apiKeys } from './0014_api_keys'
import { apiKeyAllowlist } from './0015_api_key_allowlist'
import { botCounts } from './0016_bot_counts'
import { pathRulesAndDimensions } from './0017_path_rules_dimensions'
import { eventKeys } from './0018_event_keys'
import { versionDimensions } from './0019_version_dimensions'
import { channelRules } from './0020_channel_rules'
import { alertRules } from './0021_alert_rules'
import { searchConsole } from './0022_search_console'
import { domainRating } from './0023_domain_rating'
import { subscriptionStarts } from './0024_subscription_starts'
import { pageGoals } from './0025_page_goals'
import { lockedLinks } from './0026_locked_links'

/** Postgres (Supabase, Neon or self-hosted), applied in order and recorded in `schema_migrations`. */
export const migrations: readonly Migration[] = [
  { version: '0001_init', sql: init({ big: 'BIGINT', real: 'DOUBLE PRECISION' }) },
  { version: '0002_imported', sql: imported() },
  { version: '0003_ignore_admins', sql: ignoreAdmins() },
  { version: '0004_bot_requests', sql: botRequests({ big: 'BIGINT' }) },
  { version: '0005_notifications', sql: notifications({ big: 'BIGINT' }) },
  { version: '0006_share_links', sql: shareLinks({ big: 'BIGINT' }) },
  { version: '0007_annotations', sql: annotations({ big: 'BIGINT' }) },
  { version: '0008_goal_targets', sql: goalTargets() },
  { version: '0009_vitals', sql: vitals({ big: 'BIGINT', real: 'DOUBLE PRECISION' }) },
  { version: '0010_site_sync', sql: siteSync() },
  { version: '0011_hot_indexes', sql: hotIndexes() },
  { version: '0012_event_name_index', sql: eventNameIndex() },
  { version: '0013_outbound_webhooks', sql: outboundWebhooks({ big: 'BIGINT' }) },
  { version: '0014_api_keys', sql: apiKeys({ big: 'BIGINT' }) },
  { version: '0015_api_key_allowlist', sql: apiKeyAllowlist() },
  { version: '0016_bot_counts', sql: botCounts({ big: 'BIGINT' }) },
  { version: '0017_path_rules_dimensions', sql: pathRulesAndDimensions() },
  { version: '0018_event_keys', sql: eventKeys({ big: 'BIGINT' }) },
  { version: '0019_version_dimensions', sql: versionDimensions() },
  { version: '0020_channel_rules', sql: channelRules() },
  { version: '0021_alert_rules', sql: alertRules() },
  { version: '0022_search_console', sql: searchConsole('BIGINT') },
  { version: '0023_domain_rating', sql: domainRating() },
  { version: '0024_subscription_starts', sql: subscriptionStarts('BIGINT') },
  { version: '0025_page_goals', sql: pageGoals() },
  { version: '0026_locked_links', sql: lockedLinks() },
]
