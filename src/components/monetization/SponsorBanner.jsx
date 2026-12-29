import React from 'react';
import { getActiveSponsorCampaigns } from '../../services/monetization/sponsor-service.js';
import SponsorCard from './SponsorCard.jsx';

export default function SponsorBanner({ sponsorshipsEnabled = false, analyticsEnabled = true, compact = true }) {
  const campaigns = getActiveSponsorCampaigns({ sponsorshipsEnabled });
  if (!campaigns.length) return null;

  return (
    <section
      className="panel"
      aria-label="Sponsored"
      style={{
        marginTop: compact ? 12 : 16,
        padding: 0,
        borderStyle: 'dashed',
      }}
    >
      <SponsorCard campaign={campaigns[0]} analyticsEnabled={analyticsEnabled} compact={compact} />
    </section>
  );
}
