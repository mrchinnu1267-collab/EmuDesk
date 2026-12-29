import React from 'react';
import { ExternalLink } from 'lucide-react';
import AdDisclosure from './AdDisclosure.jsx';
import { isValidHttpsUrl, openSafeExternalUrl } from '../../services/monetization/url-validator.js';

export default function AdBanner({ adResult }) {
  if (!adResult || adResult.status !== 'rendered') return null;
  const hasSafeLink = isValidHttpsUrl(adResult.clickUrl);

  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
      <div style={{ display: 'grid', gap: 3 }}>
        <AdDisclosure label="Advertisement" compact />
        <strong style={{ fontSize: 12.5 }}>{adResult.title}</strong>
        {adResult.body && <span style={{ fontSize: 11, opacity: 0.8 }}>{adResult.body}</span>}
      </div>
      {hasSafeLink && (
        <button
          type="button"
          className="secondary-btn"
          style={{ height: 28, padding: '0 10px', fontSize: 11 }}
          onClick={() => openSafeExternalUrl(adResult.clickUrl)}
        >
          Visit
          <ExternalLink size={12} />
        </button>
      )}
    </div>
  );
}
