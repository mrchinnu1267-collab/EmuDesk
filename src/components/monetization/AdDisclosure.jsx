import React from 'react';

export default function AdDisclosure({ label = 'Advertisement', compact = false }) {
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        fontSize: compact ? 9.5 : 10,
        fontWeight: 700,
        letterSpacing: '0.7px',
        textTransform: 'uppercase',
        padding: '2px 7px',
        borderRadius: 4,
        border: '1px solid currentColor',
        opacity: 0.78,
      }}
      title="Clearly labeled advertisement separate from EmuDesk core features"
    >
      {label}
    </span>
  );
}
