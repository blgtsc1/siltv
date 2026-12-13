import React from 'react';
import { useAppConfig } from '@/contexts/AppConfigContext';

interface SnowflakeSpec {
  id: number;
  glyph: '❄' | '❅' | '✻' | 'dot';
  x: number; // percent
  size: number; // px
  duration: number; // s
  delay: number; // s (negative so animation is immediately populated)
  drift: number; // px
  opacity: number;
}

const SNOWFLAKES: SnowflakeSpec[] = [
  { id: 1, glyph: '❄', x: 3, size: 15, duration: 11.5, delay: -2.1, drift: 26, opacity: 0.72 },
  { id: 2, glyph: 'dot', x: 7, size: 6, duration: 9.2, delay: -6.4, drift: -18, opacity: 0.6 },
  { id: 3, glyph: '❅', x: 11, size: 13, duration: 14.0, delay: -4.8, drift: 22, opacity: 0.65 },
  { id: 4, glyph: 'dot', x: 16, size: 5, duration: 8.6, delay: -1.3, drift: -14, opacity: 0.55 },
  { id: 5, glyph: '✻', x: 20, size: 16, duration: 13.2, delay: -9.5, drift: 30, opacity: 0.7 },
  { id: 6, glyph: 'dot', x: 24, size: 7, duration: 10.4, delay: -3.7, drift: -24, opacity: 0.62 },
  { id: 7, glyph: '❄', x: 29, size: 12, duration: 15.0, delay: -11.2, drift: 18, opacity: 0.58 },
  { id: 8, glyph: '❅', x: 33, size: 17, duration: 12.6, delay: -5.5, drift: -28, opacity: 0.74 },
  { id: 9, glyph: 'dot', x: 37, size: 5, duration: 8.8, delay: -7.1, drift: 16, opacity: 0.52 },
  { id: 10, glyph: '✻', x: 42, size: 14, duration: 13.8, delay: -2.9, drift: -22, opacity: 0.66 },
  { id: 11, glyph: 'dot', x: 46, size: 6, duration: 9.8, delay: -8.3, drift: 20, opacity: 0.58 },
  { id: 12, glyph: '❄', x: 50, size: 18, duration: 11.8, delay: -4.1, drift: -26, opacity: 0.78 },
  { id: 13, glyph: 'dot', x: 54, size: 5, duration: 10.1, delay: -1.9, drift: 14, opacity: 0.54 },
  { id: 14, glyph: '❅', x: 59, size: 14, duration: 14.6, delay: -10.4, drift: -20, opacity: 0.68 },
  { id: 15, glyph: 'dot', x: 63, size: 7, duration: 9.4, delay: -5.0, drift: 24, opacity: 0.62 },
  { id: 16, glyph: '✻', x: 67, size: 13, duration: 12.4, delay: -7.8, drift: -18, opacity: 0.64 },
  { id: 17, glyph: '❄', x: 72, size: 16, duration: 13.5, delay: -3.2, drift: 28, opacity: 0.75 },
  { id: 18, glyph: 'dot', x: 76, size: 6, duration: 8.9, delay: -6.1, drift: -16, opacity: 0.56 },
  { id: 19, glyph: '❅', x: 80, size: 15, duration: 14.2, delay: -11.6, drift: 22, opacity: 0.7 },
  { id: 20, glyph: 'dot', x: 84, size: 5, duration: 9.6, delay: -2.6, drift: -22, opacity: 0.55 },
  { id: 21, glyph: '✻', x: 88, size: 14, duration: 12.9, delay: -8.9, drift: 26, opacity: 0.66 },
  { id: 22, glyph: 'dot', x: 92, size: 7, duration: 10.8, delay: -4.5, drift: -20, opacity: 0.6 },
  { id: 23, glyph: '❄', x: 95, size: 13, duration: 13.1, delay: -9.8, drift: 18, opacity: 0.68 },
  { id: 24, glyph: '❅', x: 98, size: 12, duration: 11.2, delay: -1.4, drift: -15, opacity: 0.62 },
];

const GARLAND_BULBS = [
  { color: '#38BDF8', shadow: '0 0 10px rgba(56,189,248,0.8)', dur: 2.8, delay: 0 },
  { color: '#E0F2FE', shadow: '0 0 10px rgba(224,242,254,0.85)', dur: 3.4, delay: 0.4 },
  { color: '#FDE68A', shadow: '0 0 10px rgba(253,230,138,0.75)', dur: 3.1, delay: 0.9 },
  { color: '#7DD3FC', shadow: '0 0 10px rgba(125,211,252,0.8)', dur: 2.6, delay: 0.2 },
  { color: '#BAE6FD', shadow: '0 0 10px rgba(186,230,253,0.85)', dur: 3.6, delay: 1.1 },
  { color: '#38BDF8', shadow: '0 0 10px rgba(56,189,248,0.8)', dur: 2.9, delay: 0.6 },
  { color: '#FDE68A', shadow: '0 0 10px rgba(253,230,138,0.75)', dur: 3.3, delay: 1.3 },
  { color: '#E0F2FE', shadow: '0 0 10px rgba(224,242,254,0.85)', dur: 2.7, delay: 0.3 },
  { color: '#7DD3FC', shadow: '0 0 10px rgba(125,211,252,0.8)', dur: 3.5, delay: 0.8 },
  { color: '#38BDF8', shadow: '0 0 10px rgba(56,189,248,0.8)', dur: 3.0, delay: 1.4 },
  { color: '#FDE68A', shadow: '0 0 10px rgba(253,230,138,0.75)', dur: 2.8, delay: 0.5 },
  { color: '#BAE6FD', shadow: '0 0 10px rgba(186,230,253,0.85)', dur: 3.2, delay: 1.0 },
];

export const WinterSnowLayer: React.FC = () => {
  const { activeTheme } = useAppConfig();

  if (activeTheme !== 'winter') return null;

  return (
    <div className="siltv-winter-layer" aria-hidden="true">
      {/* Subtle winter aurora at the top */}
      <div className="siltv-winter-aurora" />

      {/* Discreet top festive light garland */}
      <div className="siltv-winter-garland">
        {GARLAND_BULBS.map((bulb, idx) => (
          <span
            key={idx}
            className="siltv-garland-bulb"
            style={
              {
                backgroundColor: bulb.color,
                boxShadow: bulb.shadow,
                '--twinkle-dur': `${bulb.dur}s`,
                '--twinkle-delay': `${bulb.delay}s`,
              } as React.CSSProperties
            }
          />
        ))}
      </div>

      {/* 24 GPU-accelerated snowflakes */}
      {SNOWFLAKES.map((flake) => (
        <span
          key={flake.id}
          className="siltv-snowflake"
          style={
            {
              fontSize: flake.glyph === 'dot' ? undefined : `${flake.size}px`,
              '--snow-x': `${flake.x}%`,
              '--snow-dur': `${flake.duration}s`,
              '--snow-delay': `${flake.delay}s`,
              '--snow-drift': `${flake.drift}px`,
              '--snow-opacity': String(flake.opacity),
            } as React.CSSProperties
          }
        >
          {flake.glyph === 'dot' ? (
            <span
              className="siltv-snowflake-dot"
              style={{ width: `${flake.size}px`, height: `${flake.size}px` }}
            />
          ) : (
            flake.glyph
          )}
        </span>
      ))}
    </div>
  );
};
