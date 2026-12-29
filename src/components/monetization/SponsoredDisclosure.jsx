import React from 'react';

export default function SponsoredDisclosure({ label = 'Sponsored' }) {
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        fontSize: 10,
        fontWeight: 700,
        letterSpacing: '0.7px',
        textTransform: 'uppercase',
        padding: '2px 7px',
        borderRadius: 4,
        border: '1px solid currentColor',
        opacity: 0.85,
      }}
      title="Sponsored technology partner content"
    >
      {label}
    </span>
  );
}
