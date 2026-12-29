import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  DEFAULT_MONETIZATION_FLAGS,
  loadMonetizationPrefs,
  saveMonetizationPrefs,
} from '../src/services/monetization/feature-flags.js';
import { isValidHttpsUrl } from '../src/services/monetization/url-validator.js';
import { AD_PLACEMENTS } from '../src/services/monetization/ad-config.js';
import { loadAdForPlacement } from '../src/services/monetization/ad-service.js';
import {
  getActiveSponsorCampaigns,
  inspectSponsorCampaign,
  isCampaignExpired,
  isValidLogoUrl,
  loadSponsorCampaigns,
  openSponsorWebsite,
  validateSponsorCampaign,
} from '../src/services/monetization/sponsor-service.js';
import {
  clearMonetizationAnalytics,
  formatCampaignPerformanceReport,
  getCampaignPerformanceSummary,
  getMonetizationAnalyticsSnapshot,
  trackMonetizationEvent,
} from '../src/services/monetization/monetization-analytics.js';
import {
  OUTREACH_STATUSES,
  SPONSOR_PACKAGES,
  buildOutreachEmailDraft,
  deleteOutreachProspect,
  exportOutreachReportCsv,
  getOutreachSummaryReport,
  importProspectsFromPreview,
  loadOutreachProspects,
  previewProspectCsvImport,
  toApprovedSponsorCampaign,
  updateOutreachStatus,
  upsertOutreachProspect,
  validateOutreachProspect,
} from '../src/services/monetization/sponsor-outreach-service.js';

function createMemoryStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
}

test('Monetization feature flags default to disabled ads & sponsorships and persist safely', () => {
  globalThis.localStorage = createMemoryStorage();
  assert.equal(DEFAULT_MONETIZATION_FLAGS.ADS_ENABLED, false);
  assert.equal(DEFAULT_MONETIZATION_FLAGS.SPONSORSHIPS_ENABLED, false);

  const initial = loadMonetizationPrefs();
  assert.equal(initial.adsEnabled, false);
  assert.equal(initial.sponsorshipsEnabled, false);
  assert.equal(initial.analyticsEnabled, true);

  saveMonetizationPrefs({ adsEnabled: true, sponsorshipsEnabled: true, analyticsEnabled: false });
  const updated = loadMonetizationPrefs();
  assert.equal(updated.adsEnabled, true);
  assert.equal(updated.sponsorshipsEnabled, true);
  assert.equal(updated.analyticsEnabled, false);
});

test('URL validator accepts strict HTTPS URLs and blocks unsafe schemes', () => {
  assert.equal(isValidHttpsUrl('https://emudesk.pages.dev'), true);
  assert.equal(isValidHttpsUrl('https://example.com/sponsor?ref=emudesk'), true);
  assert.equal(isValidHttpsUrl('http://example.com'), false);
  assert.equal(isValidHttpsUrl('javascript:alert(1)'), false);
  assert.equal(isValidHttpsUrl('data:text/html,hi'), false);
  assert.equal(isValidHttpsUrl('file:///C:/Windows/System32/cmd.exe'), false);
  assert.equal(isValidHttpsUrl(''), false);
});

test('Ad service suppresses during mirroring/gameplay, stays disabled in prod, and survives provider errors', async () => {
  globalThis.localStorage = createMemoryStorage();
  clearMonetizationAnalytics();

  const suppressedMirror = await loadAdForPlacement({
    placementId: AD_PLACEMENTS.DASHBOARD_FOOTER,
    adsEnabled: true,
    isMirroring: true,
    isDev: true,
  });
  assert.equal(suppressedMirror.status, 'suppressed');

  const suppressedGame = await loadAdForPlacement({
    placementId: AD_PLACEMENTS.DASHBOARD_FOOTER,
    adsEnabled: true,
    isGameplay: true,
    isDev: true,
  });
  assert.equal(suppressedGame.status, 'suppressed');

  const prodDisabled = await loadAdForPlacement({
    placementId: AD_PLACEMENTS.DASHBOARD_FOOTER,
    adsEnabled: true,
    isDev: false,
  });
  assert.equal(prodDisabled.status, 'disabled');

  const devPlaceholder = await loadAdForPlacement({
    placementId: AD_PLACEMENTS.DASHBOARD_FOOTER,
    adsEnabled: true,
    isDev: true,
  });
  assert.equal(devPlaceholder.status, 'placeholder');

  const throwingProvider = {
    async requestAd() {
      throw new Error('Network timeout');
    },
  };
  const failed = await loadAdForPlacement({
    placementId: AD_PLACEMENTS.ABOUT_PAGE,
    adsEnabled: true,
    isDev: true,
    provider: throwingProvider,
  });
  assert.equal(failed.status, 'unavailable');

  const stats = getMonetizationAnalyticsSnapshot();
  assert.equal(stats.production['ad_rendered:dashboard_footer'] || 0, 0);
  assert.equal(stats.development['ad_unavailable:about_page'], 1);
});

test('Sponsor service filters by approval, date window, priority, and safe HTTPS URLs', async () => {
  globalThis.localStorage = createMemoryStorage();
  const sampleCampaigns = [
    {
      id: 'unapproved',
      name: 'Unapproved',
      websiteUrl: 'https://example.com',
      startDate: '2026-01-01',
      endDate: '2027-01-01',
      enabled: true,
      approved: false,
      priority: 10,
    },
    {
      id: 'unsafe-url',
      name: 'Unsafe',
      websiteUrl: 'javascript:alert(1)',
      startDate: '2026-01-01',
      endDate: '2027-01-01',
      enabled: true,
      approved: true,
      priority: 9,
    },
    {
      id: 'expired',
      name: 'Expired',
      websiteUrl: 'https://example.com',
      startDate: '2020-01-01',
      endDate: '2021-01-01',
      enabled: true,
      approved: true,
      priority: 8,
    },
    {
      id: 'valid-low',
      name: 'Partner Low',
      description: 'Valid partner low priority',
      websiteUrl: 'https://example.org',
      startDate: '2026-01-01',
      endDate: '2027-12-31',
      enabled: true,
      approved: true,
      priority: 1,
    },
    {
      id: 'valid-high',
      name: 'Partner High',
      description: 'Valid partner high priority',
      websiteUrl: 'https://emudesk.pages.dev',
      startDate: '2026-01-01',
      endDate: '2027-12-31',
      enabled: true,
      approved: true,
      priority: 5,
    },
  ];

  assert.equal(
    getActiveSponsorCampaigns({ campaigns: sampleCampaigns, sponsorshipsEnabled: false, isDev: false }).length,
    0
  );

  const active = getActiveSponsorCampaigns({
    campaigns: sampleCampaigns,
    sponsorshipsEnabled: true,
    now: new Date('2026-12-28T00:00:00Z'),
    isDev: false,
  });
  assert.deepEqual(
    active.map((c) => c.id),
    ['valid-high', 'valid-low']
  );

  const blocked = await openSponsorWebsite({ id: 'bad', websiteUrl: 'http://insecure.test' });
  assert.equal(blocked.ok, false);
});

test('Analytics respects opt-out and separates dev vs prod counts', () => {
  globalThis.localStorage = createMemoryStorage();
  clearMonetizationAnalytics();

  assert.equal(trackMonetizationEvent('ad_requested', { placement: 'x', isDev: true, enabled: false }), null);
  trackMonetizationEvent('sponsor_clicked', { placement: 'p1', isDev: true, enabled: true });
  trackMonetizationEvent('sponsor_clicked', { placement: 'p1', isDev: false, enabled: true });

  const stats = getMonetizationAnalyticsSnapshot();
  assert.equal(stats.development['sponsor_clicked:p1'], 1);
  assert.equal(stats.production['sponsor_clicked:p1'], 1);
});

test('Phase 3: validateSponsorCampaign rejects unsafe logos, bad dates, and missing fields', () => {
  assert.equal(
    validateSponsorCampaign({
      id: 'ok-1',
      name: 'Valid Sponsor',
      logoUrl: 'https://emudesk.pages.dev/icon.png',
      description: 'Valid description',
      websiteUrl: 'https://emudesk.pages.dev',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      priority: 3,
    }),
    true
  );

  assert.equal(isValidLogoUrl('javascript:alert(1)'), false);
  assert.equal(isValidLogoUrl('http://insecure.example/logo.png'), false);
  assert.equal(isValidLogoUrl('./icon.png'), true);

  assert.equal(
    validateSponsorCampaign({
      id: 'bad-dates',
      name: 'Bad Dates',
      description: 'Start after end',
      websiteUrl: 'https://emudesk.pages.dev',
      startDate: '2027-01-01',
      endDate: '2026-01-01',
    }),
    false
  );
  assert.equal(validateSponsorCampaign({ id: '', name: 'No ID', description: 'x', websiteUrl: 'https://a.com' }), false);
});

test('Phase 3: loadSponsorCampaigns falls back to local campaigns when offline or remote fails', async () => {
  const local = [
    {
      id: 'local-1',
      name: 'Local Fallback',
      description: 'Local campaign',
      websiteUrl: 'https://emudesk.pages.dev',
      enabled: true,
      approved: true,
    },
  ];

  const offlineRes = await loadSponsorCampaigns({
    remoteConfig: { enabled: true, url: 'https://emudesk.pages.dev/sponsors.json', timeoutMs: 1000 },
    localCampaigns: local,
    isOnline: false,
  });
  assert.equal(offlineRes.source, 'local');
  assert.equal(offlineRes.campaigns.length, 1);

  const errRes = await loadSponsorCampaigns({
    remoteConfig: { enabled: true, url: 'https://emudesk.pages.dev/sponsors.json', timeoutMs: 1000 },
    localCampaigns: local,
    isOnline: true,
    fetchFn: async () => {
      throw new Error('Network down');
    },
  });
  assert.equal(errRes.source, 'local-fallback');
  assert.equal(errRes.campaigns[0].id, 'local-1');

  const remoteOk = await loadSponsorCampaigns({
    remoteConfig: { enabled: true, url: 'https://emudesk.pages.dev/sponsors.json', timeoutMs: 1000 },
    localCampaigns: local,
    isOnline: true,
    fetchFn: async () => ({
      ok: true,
      json: async () => [
        {
          id: 'remote-valid',
          name: 'Remote Partner',
          description: 'Valid remote',
          websiteUrl: 'https://emudesk.pages.dev',
          enabled: true,
          approved: true,
          priority: 10,
        },
        {
          id: 'remote-unsafe',
          name: 'Unsafe',
          description: 'Bad link',
          websiteUrl: 'javascript:alert(1)',
        },
      ],
    }),
  });
  assert.equal(remoteOk.source, 'remote');
  assert.deepEqual(
    remoteOk.campaigns.map((c) => c.id),
    ['remote-valid']
  );
});

test('Phase 3: getCampaignPerformanceSummary computes impressions, clicks, and CTR separately for dev/prod', () => {
  globalThis.localStorage = createMemoryStorage();
  clearMonetizationAnalytics();

  trackMonetizationEvent('sponsor_displayed', { placement: 'acme', isDev: false, enabled: true });
  trackMonetizationEvent('sponsor_displayed', { placement: 'acme', isDev: false, enabled: true });
  trackMonetizationEvent('sponsor_clicked', { placement: 'acme', isDev: false, enabled: true });
  trackMonetizationEvent('sponsor_displayed', { placement: 'dev-slot', isDev: true, enabled: true });

  const prod = getCampaignPerformanceSummary({ isDev: false });
  assert.equal(prod.length, 1);
  assert.deepEqual(prod[0], { campaignId: 'acme', impressions: 2, clicks: 1, ctrPercent: 50 });

  const dev = getCampaignPerformanceSummary({ isDev: true });
  assert.equal(dev.length, 1);
  assert.deepEqual(dev[0], { campaignId: 'dev-slot', impressions: 1, clicks: 0, ctrPercent: 0 });
});

test('Audit: inspectSponsorCampaign, isCampaignExpired, ABOUT_PAGE suppression, and CSV/JSON report', async () => {
  globalThis.localStorage = createMemoryStorage();
  clearMonetizationAnalytics();

  const now = new Date('2026-12-28T00:00:00Z');
  assert.equal(isCampaignExpired({ endDate: '2026-12-01' }, now), true);
  assert.equal(isCampaignExpired({ endDate: '2027-01-15' }, now), false);

  const unapproved = inspectSponsorCampaign(
    {
      id: 'partner_1',
      name: 'Partner',
      description: 'Valid copy',
      websiteUrl: 'https://emudesk.pages.dev',
      startDate: '2026-01-01',
      endDate: '2027-01-01',
      enabled: true,
      approved: false,
    },
    now
  );
  assert.equal(unapproved.valid, true);
  assert.equal(unapproved.active, false);
  assert.ok(unapproved.reasons.includes('Campaign is not approved'));

  const badId = inspectSponsorCampaign({ id: 'bad id!', name: 'X', description: 'Y', websiteUrl: 'https://emudesk.pages.dev' }, now);
  assert.equal(badId.valid, false);

  const aboutMirror = await loadAdForPlacement({
    placementId: AD_PLACEMENTS.ABOUT_PAGE,
    adsEnabled: true,
    isMirroring: true,
    isDev: true,
  });
  assert.equal(aboutMirror.status, 'suppressed');

  const aboutOffline = await loadAdForPlacement({
    placementId: AD_PLACEMENTS.ABOUT_PAGE,
    adsEnabled: true,
    isOnline: false,
    isDev: false,
  });
  assert.equal(aboutOffline.status, 'disabled');

  trackMonetizationEvent('sponsor_displayed', { placement: 'partner_1', isDev: false, enabled: true });
  trackMonetizationEvent('sponsor_clicked', { placement: 'partner_1', isDev: false, enabled: true });
  const csv = formatCampaignPerformanceReport({ isDev: false, format: 'csv' });
  assert.ok(csv.includes('campaign_id,impressions,clicks,ctr_percent'));
  assert.ok(csv.includes('partner_1,1,1,100'));
  const json = JSON.parse(formatCampaignPerformanceReport({ isDev: false, format: 'json' }));
  assert.equal(json.environment, 'production');
  assert.equal(json.campaigns[0].campaignId, 'partner_1');
});

test('Outreach system: directory CRUD, HTTPS & approval gating, draft generation, and CSV reporting', () => {
  globalThis.localStorage = createMemoryStorage();
  clearMonetizationAnalytics();

  assert.equal(OUTREACH_STATUSES.length, 7);
  assert.equal(SPONSOR_PACKAGES.length, 4);
  assert.deepEqual(loadOutreachProspects(), []);

  // Rejects non-HTTPS website and premature approval
  const invalidUrl = validateOutreachProspect({
    companyName: 'Acme Peripherals',
    officialWebsite: 'http://acme.example',
    status: 'not_contacted',
  });
  assert.equal(invalidUrl.valid, false);

  const prematureApproval = validateOutreachProspect({
    companyName: 'Acme Peripherals',
    officialWebsite: 'https://acme.example',
    status: 'discussion_ongoing',
    approved: true,
  });
  assert.equal(prematureApproval.valid, false);

  // Save valid prospect
  const saved = upsertOutreachProspect({
    id: 'acme_2026',
    companyName: 'Acme Peripherals',
    industry: 'Gaming Hardware',
    officialWebsite: 'https://acme.example',
    contactChannel: 'partnerships@acme.example',
    relevance: 'Mechanical keyboards for desktop mobile gamers',
    status: 'not_contacted',
    packageType: 'dashboard',
    startDate: '2026-01-01',
    endDate: '2027-12-31',
  });
  assert.equal(saved.ok, true);
  assert.equal(toApprovedSponsorCampaign(saved.record), null);

  // Email draft is manual copy-only and includes company + package
  const draft = buildOutreachEmailDraft(saved.record);
  assert.ok(draft.includes('Dashboard sponsorship'));
  assert.ok(draft.includes('Acme Peripherals'));

  // Transition to approved + enabled
  updateOutreachStatus('acme_2026', 'approved');
  const approvedSave = upsertOutreachProspect({
    ...saved.record,
    status: 'approved',
    approved: true,
    enabled: true,
  });
  assert.equal(approvedSave.ok, true);
  const activeCampaign = toApprovedSponsorCampaign(approvedSave.record, new Date('2026-12-28T00:00:00Z'));
  assert.ok(activeCampaign);
  assert.equal(activeCampaign.approved, true);
  assert.equal(toApprovedSponsorCampaign(approvedSave.record, new Date('2028-01-02T00:00:00Z')), null);

  // Summary & CSV export with impressions/clicks
  trackMonetizationEvent('sponsor_displayed', { placement: 'acme_2026', isDev: false, enabled: true });
  trackMonetizationEvent('sponsor_clicked', { placement: 'acme_2026', isDev: false, enabled: true });
  const summary = getOutreachSummaryReport({ isDev: false, now: new Date('2026-12-28T00:00:00Z') });
  assert.equal(summary.totalProspects, 1);
  assert.equal(summary.activeCampaigns, 1);
  assert.equal(summary.totalImpressions, 1);
  assert.equal(summary.totalClicks, 1);

  const csv = exportOutreachReportCsv({ isDev: false, now: new Date('2026-12-28T00:00:00Z') });
  assert.ok(csv.includes('company_name'));
  assert.ok(csv.includes('Acme Peripherals'));
  assert.ok(csv.includes(',1,1,100'));

  // Delete prospect
  const afterDelete = deleteOutreachProspect('acme_2026');
  assert.equal(afterDelete.length, 0);
});

test('CSV Import: imports real 30-prospect CSV safely, detects duplicates, and rejects invalid/empty CSVs', () => {
  globalThis.localStorage = createMemoryStorage();

  // 1. Empty & header-only & invalid CSVs
  assert.equal(previewProspectCsvImport('').ok, false);
  assert.equal(previewProspectCsvImport('company_name,official_website\n').ok, false);
  assert.equal(previewProspectCsvImport('foo,bar\n1,2\n').ok, false);
  assert.equal(previewProspectCsvImport('company_name,official_website\n"unclosed,https://a.com').ok, false);

  // 2. Missing fields & invalid URLs
  const mixedCsv = [
    'company_name,official_website,product_category',
    ',https://missing-name.example,Test',
    'Missing URL,,Test',
    'Http Only,http://insecure.example,Test',
    'Js Scheme,javascript:alert(1),Test',
    'Valid One,https://valid-one.example,PC Peripherals',
    '  valid   one  ,https://valid-one.example/,PC Peripherals',
  ].join('\n');

  const mixedPreview = previewProspectCsvImport(mixedCsv, []);
  assert.equal(mixedPreview.ok, true);
  assert.equal(mixedPreview.totalRows, 6);
  assert.equal(mixedPreview.invalidCount, 4);
  assert.equal(mixedPreview.duplicateCount, 1);
  assert.equal(mixedPreview.validCount, 1);

  const mixedRes = importProspectsFromPreview(mixedPreview, [], { skipDuplicates: true });
  assert.equal(mixedRes.importedCount, 1);
  assert.equal(mixedRes.duplicatesSkipped, 1);
  assert.equal(mixedRes.invalidCount, 4);
  assert.equal(mixedRes.prospects[0].status, 'not_contacted');
  assert.equal(mixedRes.prospects[0].approved, false);
  assert.equal(mixedRes.prospects[0].enabled, false);

  // 3. Real docs/EMU_DESK_SPONSOR_PROSPECTS.csv (30 prospects)
  const realCsvPath = path.resolve('docs', 'EMU_DESK_SPONSOR_PROSPECTS.csv');
  const realCsv = fs.readFileSync(realCsvPath, 'utf8');
  const realPreview = previewProspectCsvImport(realCsv, mixedRes.prospects);
  assert.equal(realPreview.ok, true);
  assert.equal(realPreview.totalRows, 30);
  assert.equal(realPreview.invalidCount, 0);
  assert.equal(realPreview.validCount, 30);

  const realImport = importProspectsFromPreview(realPreview, mixedRes.prospects, { skipDuplicates: true });
  assert.equal(realImport.ok, true);
  assert.equal(realImport.importedCount, 30);
  assert.equal(realImport.prospects.length, 31); // preserves existing Valid One
  assert.ok(realImport.prospects.every((p) => p.status === 'not_contacted' && p.approved === false && p.enabled === false));

  // 4. Repeated import skips all 30 as duplicates and preserves existing records
  const repeatPreview = previewProspectCsvImport(realCsv, realImport.prospects);
  assert.equal(repeatPreview.validCount, 0);
  assert.equal(repeatPreview.duplicateCount, 30);
  const repeatImport = importProspectsFromPreview(repeatPreview, realImport.prospects, { skipDuplicates: true });
  assert.equal(repeatImport.importedCount, 0);
  assert.equal(repeatImport.duplicatesSkipped, 30);
  assert.equal(repeatImport.prospects.length, 31);
});
