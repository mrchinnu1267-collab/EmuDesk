import React, { useEffect, useState } from 'react';
import { loadAdForPlacement } from '../../services/monetization/ad-service.js';
import AdBanner from './AdBanner.jsx';
import AdPlaceholder from './AdPlaceholder.jsx';

export default function AdContainer({
  placementId,
  adsEnabled = false,
  analyticsEnabled = true,
  isMirroring = false,
  isGameplay = false,
  isOnline = true,
  compact = true,
}) {
  const [adState, setAdState] = useState(null);

  useEffect(() => {
    let active = true;
    loadAdForPlacement({
      placementId,
      adsEnabled,
      analyticsEnabled,
      isMirroring,
      isGameplay,
      isOnline,
    }).then((res) => {
      if (active) setAdState(res);
    });
    return () => {
      active = false;
    };
  }, [placementId, adsEnabled, analyticsEnabled, isMirroring, isGameplay, isOnline]);

  // Never show during mirroring/gameplay, or when disabled/unavailable
  if (!adState || adState.status === 'disabled' || adState.status === 'suppressed' || adState.status === 'unavailable') {
    return null;
  }

  return (
    <section
      className="panel"
      aria-label="Advertisement"
      style={{
        marginTop: compact ? 14 : 16,
        padding: compact ? '10px 14px' : '14px 16px',
        borderStyle: 'dashed',
      }}
    >
      {adState.status === 'placeholder' ? (
        <AdPlaceholder title={adState.title} body={adState.body} disclosure={adState.disclosure} />
      ) : (
        <AdBanner adResult={adState} />
      )}
    </section>
  );
}
