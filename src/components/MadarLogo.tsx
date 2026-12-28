import React from 'react';

interface MadarLogoProps {
  size?: number;
  className?: string;
  withEyes?: boolean;
}

/**
 * Original geometric 6-loop rosette knot mark for Add كات اي اي.
 * Pure monochrome matte styling that adapts cleanly to light and dark surfaces.
 */
export const MadarLogo: React.FC<MadarLogoProps> = ({
  size = 32,
  className = '',
  withEyes = false,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 48 48"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <rect
      x="1.5"
      y="1.5"
      width="45"
      height="45"
      rx="12"
      className={
        withEyes
          ? 'fill-[#121214] stroke-zinc-500/60'
          : 'fill-zinc-900 dark:fill-white/10 stroke-zinc-800 dark:stroke-white/20'
      }
      strokeWidth={withEyes ? '1.5' : '1.25'}
    />
    <g
      transform="translate(24 24)"
      className={withEyes ? 'stroke-zinc-300' : 'stroke-white'}
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M0 -13 C5.5 -13 9 -9 9 -3.5 L0 2" />
      <path d="M0 -13 C5.5 -13 9 -9 9 -3.5 L0 2" transform="rotate(60)" />
      <path d="M0 -13 C5.5 -13 9 -9 9 -3.5 L0 2" transform="rotate(120)" />
      <path d="M0 -13 C5.5 -13 9 -9 9 -3.5 L0 2" transform="rotate(180)" />
      <path d="M0 -13 C5.5 -13 9 -9 9 -3.5 L0 2" transform="rotate(240)" />
      <path d="M0 -13 C5.5 -13 9 -9 9 -3.5 L0 2" transform="rotate(300)" />
      {!withEyes && <circle cx="0" cy="0" r="2.2" className="fill-white" stroke="none" />}
    </g>

    {withEyes && (
      <g>
        <rect
          x="10.5"
          y="17.5"
          width="27"
          height="13"
          rx="6.5"
          fill="#09090B"
          stroke="rgba(228, 228, 231, 0.5)"
          strokeWidth="1.2"
        />
        <rect x="15.5" y="20.2" width="5.4" height="7.6" rx="2.7" fill="#F4F4F5" />
        <rect x="27.1" y="20.2" width="5.4" height="7.6" rx="2.7" fill="#F4F4F5" />
      </g>
    )}
  </svg>
);
