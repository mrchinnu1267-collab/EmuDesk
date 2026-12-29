export const AD_PLACEMENTS = Object.freeze({
  DASHBOARD_FOOTER: 'dashboard_footer',
  ABOUT_PAGE: 'about_page',
});

export const AD_CONFIG = Object.freeze({
  providerId: 'unconfigured',
  providerName: 'No Verified Desktop Ad Provider Configured',
  // Set to true only after configuring a verified, Microsoft Store-compliant desktop ad provider.
  productionProviderReady: false,
  placements: {
    [AD_PLACEMENTS.DASHBOARD_FOOTER]: {
      id: AD_PLACEMENTS.DASHBOARD_FOOTER,
      label: 'Advertisement',
      maxHeightPx: 92,
      allowDuringMirroring: false,
      allowDuringGameplay: false,
    },
    [AD_PLACEMENTS.ABOUT_PAGE]: {
      id: AD_PLACEMENTS.ABOUT_PAGE,
      label: 'Advertisement',
      maxHeightPx: 112,
      allowDuringMirroring: false,
      allowDuringGameplay: false,
    },
  },
});
