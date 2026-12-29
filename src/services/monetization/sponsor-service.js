import { isDevelopmentMode } from './feature-flags.js';
import { trackMonetizationEvent } from './monetization-analytics.js';
import { SPONSOR_CAMPAIGNS, SPONSOR_REMOTE_CONFIG } from './sponsor-config.js';
import { isValidHttpsUrl, openSafeExternalUrl } from './url-validator.js';

const CAMPAIGN_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;

export function isValidLogoUrl(rawUrl) {
  if (!rawUrl) return true; // optional logo
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith('./') || trimmed.startsWith('/')) {
    return !trimmed.includes('..') && !/[<>'"]/.test(trimmed);
  }
  return isValidHttpsUrl(trimmed);
}

export function isCampaignExpired(campaign, now = new Date()) {
  if (!campaign?.endDate) return false;
  const endMs = Date.parse(`${campaign.endDate}T23:59:59Z`);
  if (!Number.isFinite(endMs)) return true;
  const nowMs = now instanceof Date ? now.getTime() : Date.parse(now);
  return nowMs > endMs;
}

export function inspectSponsorCampaign(campaign, now = new Date()) {
  const reasons = [];
  if (!campaign || typeof campaign !== 'object') {
    return { valid: false, approved: false, enabled: false, expired: false, upcoming: false, active: false, reasons: ['Invalid campaign object'] };
  }
  if (typeof campaign.id !== 'string' || !CAMPAIGN_ID_RE.test(campaign.id.trim())) {
    reasons.push('Invalid or missing campaign id (allowed: a-z, A-Z, 0-9, _, -)');
  }
  if (typeof campaign.name !== 'string' || !campaign.name.trim()) reasons.push('Missing sponsor name');
  if (typeof campaign.description !== 'string' || !campaign.description.trim()) reasons.push('Missing sponsor description');
  if (!isValidHttpsUrl(campaign.websiteUrl)) reasons.push('Invalid or non-HTTPS websiteUrl');
  if (!isValidLogoUrl(campaign.logoUrl)) reasons.push('Invalid or unsafe logoUrl');

  const startMs = campaign.startDate ? Date.parse(`${campaign.startDate}T00:00:00Z`) : null;
  const endMs = campaign.endDate ? Date.parse(`${campaign.endDate}T23:59:59Z`) : null;
  if (campaign.startDate && !Number.isFinite(startMs)) reasons.push('Invalid startDate');
  if (campaign.endDate && !Number.isFinite(endMs)) reasons.push('Invalid endDate');
  if (Number.isFinite(startMs) && Number.isFinite(endMs) && startMs > endMs) reasons.push('startDate is after endDate');
  if (campaign.priority !== undefined && !Number.isFinite(Number(campaign.priority))) reasons.push('Invalid priority');

  const nowMs = now instanceof Date ? now.getTime() : Date.parse(now);
  const expired = Number.isFinite(endMs) ? nowMs > endMs : false;
  const upcoming = Number.isFinite(startMs) ? nowMs < startMs : false;
  const approved = Boolean(campaign.approved);
  const enabled = Boolean(campaign.enabled);

  if (!approved) reasons.push('Campaign is not approved');
  if (!enabled) reasons.push('Campaign is disabled');
  if (expired) reasons.push('Campaign has expired');
  if (upcoming) reasons.push('Campaign has not started yet');

  const valid = reasons.every((r) =>
    r === 'Campaign is not approved' ||
    r === 'Campaign is disabled' ||
    r === 'Campaign has expired' ||
    r === 'Campaign has not started yet'
  );
  const active = valid && approved && enabled && !expired && !upcoming;

  return { valid, approved, enabled, expired, upcoming, active, reasons };
}

export function validateSponsorCampaign(campaign) {
  return inspectSponsorCampaign(campaign).valid;
}

export function getActiveSponsorCampaigns({
  campaigns = SPONSOR_CAMPAIGNS,
  sponsorshipsEnabled = false,
  now = new Date(),
  isDev = isDevelopmentMode(),
} = {}) {
  if (!sponsorshipsEnabled) return [];

  const nowMs = now instanceof Date ? now.getTime() : Date.parse(now);
  return (Array.isArray(campaigns) ? campaigns : [])
    .filter((c) => {
      if (!validateSponsorCampaign(c)) return false;
      if (c.isDevPlaceholder && !isDev) return false;
      if (!c.isDevPlaceholder && (!c.enabled || !c.approved)) return false;

      const startMs = c.startDate ? Date.parse(`${c.startDate}T00:00:00Z`) : null;
      const endMs = c.endDate ? Date.parse(`${c.endDate}T23:59:59Z`) : null;
      if (Number.isFinite(startMs) && nowMs < startMs) return false;
      if (Number.isFinite(endMs) && nowMs > endMs) return false;
      return true;
    })
    .sort((a, b) => (Number(b.priority) || 0) - (Number(a.priority) || 0));
}

/**
 * Loads sponsor campaigns from an optional validated HTTPS remote endpoint,
 * falling back cleanly to local SPONSOR_CAMPAIGNS when offline or on error.
 */
export async function loadSponsorCampaigns({
  remoteConfig = SPONSOR_REMOTE_CONFIG,
  localCampaigns = SPONSOR_CAMPAIGNS,
  isOnline = true,
  fetchFn = typeof fetch === 'function' ? fetch : null,
} = {}) {
  const fallback = Array.isArray(localCampaigns) ? localCampaigns.filter(validateSponsorCampaign) : [];
  if (!remoteConfig?.enabled || !isOnline || !fetchFn || !isValidHttpsUrl(remoteConfig.url)) {
    return { source: 'local', campaigns: fallback };
  }

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), remoteConfig.timeoutMs || 2500);
    const res = await fetchFn(remoteConfig.url, { signal: ctrl.signal, credentials: 'omit' });
    clearTimeout(timer);
    if (!res?.ok) return { source: 'local-fallback', campaigns: fallback };

    const data = await res.json();
    const rawList = Array.isArray(data) ? data : Array.isArray(data?.campaigns) ? data.campaigns : null;
    if (!rawList) return { source: 'local-fallback', campaigns: fallback };

    const validated = rawList.filter(validateSponsorCampaign);
    return { source: 'remote', campaigns: validated };
  } catch {
    return { source: 'local-fallback', campaigns: fallback };
  }
}

export function recordSponsorImpression(campaignId, { analyticsEnabled = true, isDev = isDevelopmentMode() } = {}) {
  return trackMonetizationEvent('sponsor_displayed', {
    placement: campaignId || 'sponsor',
    isDev,
    enabled: analyticsEnabled,
  });
}

export async function openSponsorWebsite(campaign, { analyticsEnabled = true, isDev = isDevelopmentMode() } = {}) {
  if (!campaign?.websiteUrl || !isValidHttpsUrl(campaign.websiteUrl)) {
    return { ok: false, error: 'Invalid or non-HTTPS sponsor URL.' };
  }
  trackMonetizationEvent('sponsor_clicked', {
    placement: campaign.id || 'sponsor',
    isDev,
    enabled: analyticsEnabled,
  });
  return openSafeExternalUrl(campaign.websiteUrl);
}
