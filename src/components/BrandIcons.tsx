import React from 'react';

interface IconProps {
  className?: string;
}

const baseProps = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.5,
  strokeLinecap: 'square' as const,
  strokeLinejoin: 'miter' as const,
  'aria-hidden': true as const,
};

/** Architectural dashboard grid mark */
export const IconOverview: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg {...baseProps} className={className}>
    <rect x="3.5" y="3.5" width="7" height="10" />
    <rect x="13.5" y="3.5" width="7" height="5" />
    <rect x="13.5" y="11.5" width="7" height="9" />
    <rect x="3.5" y="16.5" width="7" height="4" />
  </svg>
);

/** Crisp dialogue chamber icon */
export const IconChat: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg {...baseProps} className={className}>
    <path d="M4 5.5H20V16H11L6.5 19.5V16H4V5.5Z" />
    <path d="M8 9.5H16" />
    <path d="M8 12.5H13" />
  </svg>
);

/** Precision drafting/tools matrix icon */
export const IconTools: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg {...baseProps} className={className}>
    <path d="M4 7H20" />
    <path d="M4 12H20" />
    <path d="M4 17H20" />
    <rect x="7" y="5" width="3.5" height="4" fill="currentColor" stroke="none" />
    <rect x="14" y="10" width="3.5" height="4" fill="currentColor" stroke="none" />
    <rect x="9.5" y="15" width="3.5" height="4" fill="currentColor" stroke="none" />
  </svg>
);

/** Architectural viewfinder scanner icon */
export const IconScanner: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg {...baseProps} className={className}>
    <path d="M4 8V4H8" />
    <path d="M16 4H20V8" />
    <path d="M20 16V20H16" />
    <path d="M8 20H4V16" />
    <path d="M6.5 12H17.5" />
    <rect x="9" y="8" width="6" height="8" />
  </svg>
);

/** Safe layered archive folder icon */
export const IconOrganizer: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg {...baseProps} className={className}>
    <path d="M3.5 6.5H9.5L11.5 9H20.5V19H3.5V6.5Z" />
    <path d="M7.5 13.5H16.5" />
    <path d="M7.5 16H13" />
  </svg>
);

/** Split-pane studio blueprint icon */
export const IconBuilder: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg {...baseProps} className={className}>
    <rect x="3.5" y="4.5" width="17" height="15" />
    <path d="M10.5 4.5V19.5" />
    <path d="M3.5 8.5H20.5" />
    <path d="M13.5 12.5H17.5" />
    <path d="M13.5 15.5H16.5" />
  </svg>
);

/** Acoustic wave / microphone icon */
export const IconVoice: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg {...baseProps} className={className}>
    <path d="M9.5 6.5C9.5 5.1 10.6 4 12 4C13.4 4 14.5 5.1 14.5 6.5V12C14.5 13.4 13.4 14.5 12 14.5C10.6 14.5 9.5 13.4 9.5 12V6.5Z" />
    <path d="M6.5 11.5C6.5 14.8 9 17.5 12 17.5C15 17.5 17.5 14.8 17.5 11.5" />
    <path d="M12 17.5V20.5" />
    <path d="M9 20.5H15" />
  </svg>
);

/** Isometric orthographic 3D cube icon */
export const IconCube3D: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg {...baseProps} className={className}>
    <path d="M12 3.5L20 8V16L12 20.5L4 16V8L12 3.5Z" />
    <path d="M4 8L12 12.5L20 8" />
    <path d="M12 12.5V20.5" />
  </svg>
);

/** Glass research room spatial icon */
export const IconChamber: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg {...baseProps} className={className}>
    <rect x="3.5" y="4.5" width="17" height="12" />
    <path d="M9.5 4.5V16.5" />
    <path d="M14.5 4.5V16.5" />
    <path d="M6.5 20H17.5" />
    <path d="M12 16.5V20" />
  </svg>
);

/** Minimal index ledger history icon */
export const IconHistory: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg {...baseProps} className={className}>
    <path d="M4.5 12C4.5 7.9 7.9 4.5 12 4.5C16.1 4.5 19.5 7.9 19.5 12C19.5 16.1 16.1 19.5 12 19.5C9.4 19.5 7.1 18.2 5.7 16.1" />
    <path d="M4.5 12L2.5 10" />
    <path d="M4.5 12L6.5 10" />
    <path d="M12 8.5V12.2L14.8 14" />
  </svg>
);
