import React, { useState } from 'react';
import { ShieldCheck, Info, Trash2, Download } from 'lucide-react';
import { AD_CONFIG, AD_PLACEMENTS } from '../../services/monetization/ad-config.js';
import { isDevelopmentMode } from '../../services/monetization/feature-flags.js';
import {
  clearMonetizationAnalytics,
  formatCampaignPerformanceReport,
  getCampaignPerformanceSummary,
  getMonetizationAnalyticsSnapshot,
} from '../../services/monetization/monetization-analytics.js';
import { getActiveSponsorCampaigns } from '../../services/monetization/sponsor-service.js';
import AdContainer from './AdContainer.jsx';
import SponsorCard from './SponsorCard.jsx';
import SponsorOutreachPanel from './SponsorOutreachPanel.jsx';

export default function MonetizationSettingsPanel({
  prefs,
  onUpdatePrefs,
  isOnline = true,
  isMirroring = false,
  isGameplay = false,
  isPremium = false,
  appVersion = '0.2.30',
}) {
  const isDev = isDevelopmentMode();
  const [analytics, setAnalytics] = useState(() => getMonetizationAnalyticsSnapshot());
  const prodCampaignPerf = getCampaignPerformanceSummary({ isDev: false });
  const devCampaignPerf = getCampaignPerformanceSummary({ isDev: true });
  const activeSponsors = getActiveSponsorCampaigns({ sponsorshipsEnabled: prefs.sponsorshipsEnabled });

  const toggle = (key) => {
    onUpdatePrefs({ ...prefs, [key]: !prefs[key] });
  };

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* ABOUT EMUDESK */}
      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>About EmuDesk</h2>
            <p>
              EmuDesk v{appVersion} is free and open for Android USB debugging, built-in Android emulation,
              audio forwarding, and desktop game controls. All core features remain unlocked without subscriptions.
            </p>
          </div>
          <span className="pill-badge">{isPremium ? 'Premium · Adsless' : 'Free Forever'}</span>
        </div>

        <AdContainer
          placementId={AD_PLACEMENTS.ABOUT_PAGE}
          adsEnabled={prefs.adsEnabled}
          analyticsEnabled={prefs.analyticsEnabled}
          isMirroring={isMirroring}
          isGameplay={isGameplay}
          isOnline={isOnline}
          compact={false}
        />
      </section>

      {/* SPONSORSHIPS */}
      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Technology Sponsorships</h2>
            <p>
              Approved partner sponsorships help keep EmuDesk completely free. Sponsor cards are clearly labeled
              <strong> Sponsored</strong> and never execute remote scripts.
            </p>
          </div>
        </div>

        {activeSponsors.length ? (
          <div style={{ display: 'grid', gap: 10 }}>
            {activeSponsors.map((c) => (
              <div key={c.id} style={{ border: '1px dashed currentColor', borderRadius: 8, opacity: 0.95 }}>
                <SponsorCard campaign={c} analyticsEnabled={prefs.analyticsEnabled} compact={false} />
              </div>
            ))}
          </div>
        ) : (
          <div className="empty-state" style={{ padding: '18px 14px' }}>
            <Info size={16} />
            <span>
              {prefs.sponsorshipsEnabled
                ? 'No approved sponsor campaigns are currently active.'
                : 'Sponsorships are currently disabled.'}
            </span>
          </div>
        )}
      </section>

      {/* MONETIZATION SETTINGS */}
      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Monetization &amp; Privacy Settings</h2>
            <p>
              Manage optional in-app advertising and sponsorship visibility. Turning these off never disables any
              USB debugging, mirroring, or gaming controls.
            </p>
          </div>
        </div>

        <div style={{ display: 'grid', gap: 12 }}>
          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, cursor: 'pointer' }}>
            <div>
              <strong style={{ fontSize: 12.5 }}>In-App Advertisements</strong>
              <div style={{ fontSize: 11, opacity: 0.78 }}>
                {AD_CONFIG.productionProviderReady
                  ? 'Show non-intrusive ads on Dashboard and About pages (never during mirroring or gameplay).'
                  : isDev
                  ? 'Development preview placeholder only. Production ads remain disabled until a verified Store-compliant provider is configured.'
                  : 'Production advertising is currently disabled (no verified desktop ad provider configured).'}
              </div>
            </div>
            <input
              type="checkbox"
              checked={Boolean(prefs.adsEnabled)}
              onChange={() => toggle('adsEnabled')}
            />
          </label>

          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, cursor: 'pointer' }}>
            <div>
              <strong style={{ fontSize: 12.5 }}>Technology Sponsorships</strong>
              <div style={{ fontSize: 11, opacity: 0.78 }}>
                Show clearly labeled Sponsored partner cards on Dashboard and About pages.
              </div>
            </div>
            <input
              type="checkbox"
              checked={Boolean(prefs.sponsorshipsEnabled)}
              onChange={() => toggle('sponsorshipsEnabled')}
            />
          </label>

          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, cursor: 'pointer' }}>
            <div>
              <strong style={{ fontSize: 12.5 }}>Privacy-Safe Monetization Analytics</strong>
              <div style={{ fontSize: 11, opacity: 0.78 }}>
                Counts only aggregate placement/click events locally. Never collects screen contents, keystrokes, passwords, or device IDs.
              </div>
            </div>
            <input
              type="checkbox"
              checked={Boolean(prefs.analyticsEnabled)}
              onChange={() => toggle('analyticsEnabled')}
            />
          </label>
        </div>

        <div
          style={{
            marginTop: 16,
            padding: '12px 14px',
            borderRadius: 8,
            border: '1px solid rgba(128,128,128,0.28)',
            display: 'grid',
            gap: 6,
            fontSize: 11.5,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
            <ShieldCheck size={14} />
            Privacy &amp; Advertising Disclosure
          </div>
          <p style={{ margin: 0, opacity: 0.85, lineHeight: 1.5 }}>
            EmuDesk never collects Android screen frames, keyboard/mouse game inputs, credentials, or personal device
            serials for advertising. External sponsor links open strictly via validated HTTPS URLs in your default
            browser.
          </p>
        </div>

        <div style={{ marginTop: 14, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 11, opacity: 0.75 }}>
            Local counters — Dev events: {Object.keys(analytics.development || {}).length} ({devCampaignPerf.length} campaigns) · Prod events:{' '}
            {Object.keys(analytics.production || {}).length} ({prodCampaignPerf.length} campaigns)
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              className="secondary-btn"
              style={{ height: 28, padding: '0 10px', fontSize: 11 }}
              onClick={() => {
                const csv = formatCampaignPerformanceReport({ isDev, format: 'csv' });
                const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `emudesk-campaign-report-${isDev ? 'dev' : 'prod'}.csv`;
                a.click();
                URL.revokeObjectURL(url);
              }}
            >
              <Download size={12} />
              Export CSV
            </button>
            <button
              type="button"
              className="secondary-btn"
              style={{ height: 28, padding: '0 10px', fontSize: 11 }}
              onClick={() => {
                clearMonetizationAnalytics();
                setAnalytics(getMonetizationAnalyticsSnapshot());
              }}
            >
              <Trash2 size={12} />
              Clear local analytics
            </button>
          </div>
        </div>

        {(prodCampaignPerf.length > 0 || (isDev && devCampaignPerf.length > 0)) && (
          <div style={{ marginTop: 12, fontSize: 11, opacity: 0.85, display: 'grid', gap: 4 }}>
            <strong>Local Campaign Performance ({isDev ? 'Development' : 'Production'})</strong>
            {(isDev ? devCampaignPerf : prodCampaignPerf).map((row) => (
              <div key={row.campaignId} style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                <span>{row.campaignId}</span>
                <span>
                  {row.impressions} impressions · {row.clicks} clicks · {row.ctrPercent}% CTR
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* SPONSOR OUTREACH & CAMPAIGN MANAGEMENT */}
      <SponsorOutreachPanel isDev={isDev} />
    </div>
  );
}
