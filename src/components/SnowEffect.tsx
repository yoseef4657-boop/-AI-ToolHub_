import React, { useMemo } from 'react';

interface SnowEffectProps {
  enabled: boolean;
}

export const SnowEffect: React.FC<SnowEffectProps> = ({ enabled }) => {
  const flakes = useMemo(
    () =>
      Array.from({ length: 65 }, (_, i) => ({
        id: i,
        left: `${(i * 37.7) % 100}%`,
        delay: `${(i * 0.43) % 15}s`,
        duration: `${9 + ((i * 13) % 12)}s`,
        size: `${2 + ((i * 7) % 4)}px`,
        opacity: 0.25 + ((i * 17) % 65) / 100,
        drift: `${((i * 19) % 100) - 50}px`,
      })),
    []
  );

  if (!enabled) return null;

  return (
    <div
      className="snow-layer"
      aria-hidden="true"
    >
      {flakes.map((flake) => (
        <span
          key={flake.id}
          className="snowflake"
          style={{
            left: flake.left,
            animationDelay: flake.delay,
            animationDuration: flake.duration,
            width: flake.size,
            height: flake.size,
            opacity: flake.opacity,
            ['--snow-drift' as string]: flake.drift,
          }}
        />
      ))}
    </div>
  );
};
