import React, { useEffect } from 'react';
import { ExternalLink } from 'lucide-react';
import SponsoredDisclosure from './SponsoredDisclosure.jsx';
import { openSponsorWebsite, recordSponsorImpression } from '../../services/monetization/sponsor-service.js';
import { isValidHttpsUrl } from '../../services/monetization/url-validator.js';

export default function SponsorCard({ campaign, analyticsEnabled = true, compact = false }) {
  useEffect(() => {
    if (campaign?.id && !campaign.isDevPlaceholder) {
      recordSponsorImpression(campaign.id, { analyticsEnabled });
    }
  }, [campaign?.id, campaign?.isDevPlaceholder, analyticsEnabled]);

  if (!campaign) return null;
  const hasSafeLink = isValidHttpsUrl(campaign.websiteUrl);

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 14,
        flexWrap: 'wrap',
        padding: compact ? '10px 14px' : '14px 16px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, minWidth: 240 }}>
        {campaign.logoUrl && (
          <img
            src={campaign.logoUrl}
            alt={campaign.name}
            style={{ width: 34, height: 34, borderRadius: 8, objectFit: 'cover', flexShrink: 0 }}
          />
        )}
        <div style={{ display: 'grid', gap: 3 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <SponsoredDisclosure label={campaign.isDevPlaceholder ? 'Sponsored · Dev Placeholder' : 'Sponsored'} />
            <strong style={{ fontSize: 12.5 }}>{campaign.name}</strong>
            {!compact && campaign.endDate && (
              <span style={{ fontSize: 10, opacity: 0.65 }}>Active until {campaign.endDate}</span>
            )}
          </div>
          <span style={{ fontSize: 11.5, opacity: 0.8 }}>{campaign.description}</span>
        </div>
      </div>

      {hasSafeLink && (
        <button
          type="button"
          className="secondary-btn"
          style={{ height: 30, padding: '0 10px', fontSize: 11 }}
          onClick={() => openSponsorWebsite(campaign, { analyticsEnabled })}
        >
          Learn more
          <ExternalLink size={12} />
        </button>
      )}
    </div>
  );
}
