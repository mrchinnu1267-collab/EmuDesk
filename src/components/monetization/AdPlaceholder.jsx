import React from 'react';
import AdDisclosure from './AdDisclosure.jsx';

export default function AdPlaceholder({ title, body, disclosure = 'Advertisement · Dev Placeholder' }) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        flexWrap: 'wrap',
      }}
    >
      <div style={{ display: 'grid', gap: 3 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <AdDisclosure label={disclosure} compact />
          <strong style={{ fontSize: 12 }}>{title || 'Development Ad Placeholder'}</strong>
        </div>
        <span style={{ fontSize: 11, opacity: 0.78 }}>
          {body || 'Reserved non-intrusive placement. Real ads remain disabled in production.'}
        </span>
      </div>
    </div>
  );
}
