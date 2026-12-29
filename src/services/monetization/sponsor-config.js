/**
 * Provider-independent sponsorship configuration.
 *
 * Local campaigns:
 *   Add signed, approved partner campaigns to SPONSOR_CAMPAIGNS with:
 *   - id, name, logoUrl (relative ./ or https://), description, websiteUrl (https://)
 *   - startDate ('YYYY-MM-DD'), endDate ('YYYY-MM-DD')
 *   - enabled (boolean), approved (boolean), priority (number, higher = shown first)
 *
 * Remote configuration (optional future backend):
 *   Set enabled: true and url: 'https://...' to fetch a JSON array of campaigns
 *   (or { campaigns: [...] }). Falls back to local SPONSOR_CAMPAIGNS when offline.
 *
 * Never invent sponsor names, logos, or agreements. Keep enabled/approved false
 * for placeholders.
 */
export const SPONSOR_REMOTE_CONFIG = Object.freeze({
  enabled: false,
  url: null,
  timeoutMs: 2500,
});

export const SPONSOR_CAMPAIGNS = Object.freeze([
  {
    id: 'dev-placeholder-sponsor',
    name: 'Development Sponsor Placeholder',
    logoUrl: './icon.png',
    description:
      'Reserved technology sponsorship slot for approved partners. Real sponsorships remain disabled until an approved campaign is configured.',
    websiteUrl: 'https://emudesk.pages.dev',
    startDate: '2026-01-01',
    endDate: '2027-12-31',
    enabled: false,
    approved: false,
    isDevPlaceholder: true,
    priority: 1,
  },
]);
