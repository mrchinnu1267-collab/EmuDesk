const ANALYTICS_STORAGE_KEY = 'desk.monetizationAnalytics';

const ALLOWED_EVENTS = new Set([
  'ad_requested',
  'ad_rendered',
  'ad_unavailable',
  'sponsor_displayed',
  'sponsor_clicked',
]);

function readStats() {
  try {
    const raw = localStorage.getItem(ANALYTICS_STORAGE_KEY);
    if (!raw) return { development: {}, production: {} };
    const parsed = JSON.parse(raw);
    return {
      development: parsed?.development && typeof parsed.development === 'object' ? parsed.development : {},
      production: parsed?.production && typeof parsed.production === 'object' ? parsed.production : {},
    };
  } catch {
    return { development: {}, production: {} };
  }
}

/**
 * Privacy-conscious monetization analytics.
 * Tracks only aggregate event counts (no screen data, keystrokes, passwords, or device IDs).
 * Separates development test events from production events and never counts failed loads as impressions.
 */
export function trackMonetizationEvent(eventName, { placement = 'unknown', isDev = false, enabled = true } = {}) {
  if (!enabled || !ALLOWED_EVENTS.has(eventName)) return null;
  const envKey = isDev ? 'development' : 'production';
  const key = `${eventName}:${String(placement).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const stats = readStats();
  stats[envKey][key] = (stats[envKey][key] || 0) + 1;
  try {
    localStorage.setItem(ANALYTICS_STORAGE_KEY, JSON.stringify(stats));
  } catch {
    // ignore storage errors
  }
  return { env: envKey, key, count: stats[envKey][key] };
}

export function getMonetizationAnalyticsSnapshot() {
  return readStats();
}

export function getCampaignPerformanceSummary({ isDev = false } = {}) {
  const stats = readStats();
  const bucket = isDev ? stats.development : stats.production;
  const byCampaign = {};

  for (const [k, count] of Object.entries(bucket || {})) {
    const [event, campaignId] = k.split(':');
    if (!campaignId || (event !== 'sponsor_displayed' && event !== 'sponsor_clicked')) continue;
    if (!byCampaign[campaignId]) {
      byCampaign[campaignId] = { campaignId, impressions: 0, clicks: 0, ctrPercent: 0 };
    }
    if (event === 'sponsor_displayed') byCampaign[campaignId].impressions += count;
    if (event === 'sponsor_clicked') byCampaign[campaignId].clicks += count;
  }

  return Object.values(byCampaign).map((row) => ({
    ...row,
    ctrPercent: row.impressions > 0 ? Number(((row.clicks / row.impressions) * 100).toFixed(2)) : 0,
  }));
}

export function clearMonetizationAnalytics() {
  try {
    localStorage.removeItem(ANALYTICS_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function formatCampaignPerformanceReport({ isDev = false, format = 'json' } = {}) {
  const rows = getCampaignPerformanceSummary({ isDev });
  if (format === 'csv') {
    const header = 'campaign_id,impressions,clicks,ctr_percent';
    const lines = rows.map((r) => `${r.campaignId},${r.impressions},${r.clicks},${r.ctrPercent}`);
    return [header, ...lines].join('\n');
  }
  return JSON.stringify(
    {
      environment: isDev ? 'development' : 'production',
      generatedAt: new Date().toISOString(),
      campaigns: rows,
    },
    null,
    2
  );
}
