import React from 'react';

export type BlueprintKind = 'kanban' | 'finance' | 'store' | 'browser';

interface BlueprintPreviewProps {
  kind: BlueprintKind;
}

/**
 * Minimal architectural SVG wireframe previews for the Web Builder launchpad.
 * Uses pure subtle monochrome + hairline geometry to match the matte obsidian theme.
 */
export const BlueprintPreview: React.FC<BlueprintPreviewProps> = ({ kind }) => {
  if (kind === 'kanban') {
    return (
      <svg viewBox="0 0 240 124" className="w-full h-full" aria-hidden="true">
        <rect x="8" y="8" width="224" height="108" rx="8" className="fill-zinc-100/90 dark:fill-[#131318] stroke-zinc-200 dark:stroke-[#262630]" strokeWidth="1" />
        <rect x="18" y="18" width="60" height="7" rx="2.5" className="fill-zinc-300 dark:fill-zinc-700" />
        <rect x="186" y="17" width="36" height="9" rx="3" className="fill-zinc-500/20 stroke-zinc-500/40" strokeWidth="0.75" />
        <line x1="8" y1="33" x2="232" y2="33" className="stroke-zinc-200 dark:stroke-[#22222A]" strokeWidth="1" />
        {[18, 88, 158].map((x, colIdx) => (
          <g key={x}>
            <rect x={x} y="42" width="62" height="64" rx="5" className="fill-white/70 dark:fill-[#0D0D11] stroke-zinc-200/80 dark:stroke-[#22222A]" strokeWidth="0.8" />
            <rect x={x + 6} y="49" width="26" height="4" rx="1.5" className="fill-zinc-300 dark:fill-zinc-600" />
            <rect x={x + 6} y="59" width="50" height="16" rx="3" className="fill-zinc-100 dark:fill-[#17171E] stroke-zinc-200 dark:stroke-[#2A2A34]" strokeWidth="0.7" />
            <rect x={x + 11} y="65" width="30" height="3.5" rx="1.5" className={colIdx === 1 ? 'fill-zinc-400/75' : 'fill-zinc-300 dark:fill-zinc-600'} />
            {colIdx !== 2 && (
              <>
                <rect x={x + 6} y="80" width="50" height="16" rx="3" className="fill-zinc-100 dark:fill-[#17171E] stroke-zinc-200 dark:stroke-[#2A2A34]" strokeWidth="0.7" />
                <rect x={x + 11} y="86" width="24" height="3.5" rx="1.5" className="fill-zinc-300 dark:fill-zinc-600" />
              </>
            )}
          </g>
        ))}
      </svg>
    );
  }

  if (kind === 'finance') {
    return (
      <svg viewBox="0 0 240 124" className="w-full h-full" aria-hidden="true">
        <rect x="8" y="8" width="224" height="108" rx="8" className="fill-zinc-100/90 dark:fill-[#131318] stroke-zinc-200 dark:stroke-[#262630]" strokeWidth="1" />
        {[18, 88, 158].map((x, i) => (
          <g key={x}>
            <rect x={x} y="18" width="62" height="28" rx="5" className="fill-white/80 dark:fill-[#0D0D11] stroke-zinc-200 dark:stroke-[#22222A]" strokeWidth="0.8" />
            <rect x={x + 8} y="24" width="22" height="3.5" rx="1.5" className="fill-zinc-300 dark:fill-zinc-700" />
            <rect x={x + 8} y="32" width={i === 0 ? '36' : '28'} height="6" rx="2" className={i === 0 ? 'fill-zinc-400/70' : 'fill-zinc-400 dark:fill-zinc-500'} />
          </g>
        ))}
        <rect x="18" y="55" width="136" height="51" rx="5" className="fill-white/80 dark:fill-[#0D0D11] stroke-zinc-200 dark:stroke-[#22222A]" strokeWidth="0.8" />
        {[30, 48, 66, 84, 102, 120, 138].map((bx, i) => {
          const heights = [18, 28, 22, 34, 25, 38, 30];
          const h = heights[i];
          return (
            <rect
              key={bx}
              x={bx}
              y={96 - h}
              width="10"
              height={h}
              rx="2.5"
              className={i === 5 ? 'fill-zinc-700 dark:fill-zinc-300' : 'fill-zinc-300 dark:fill-zinc-700'}
            />
          );
        })}
        <rect x="162" y="55" width="58" height="51" rx="5" className="fill-white/80 dark:fill-[#0D0D11] stroke-zinc-200 dark:stroke-[#22222A]" strokeWidth="0.8" />
        <circle cx="191" cy="80.5" r="16" fill="none" className="stroke-zinc-200 dark:stroke-zinc-800" strokeWidth="5" />
        <circle cx="191" cy="80.5" r="16" fill="none" className="stroke-zinc-700 dark:stroke-zinc-300" strokeWidth="5" strokeDasharray="62 100" strokeLinecap="round" transform="rotate(-90 191 80.5)" />
      </svg>
    );
  }

  if (kind === 'store') {
    return (
      <svg viewBox="0 0 240 124" className="w-full h-full" aria-hidden="true">
        <rect x="8" y="8" width="224" height="108" rx="8" className="fill-zinc-100/90 dark:fill-[#131318] stroke-zinc-200 dark:stroke-[#262630]" strokeWidth="1" />
        <rect x="18" y="18" width="44" height="6" rx="2" className="fill-zinc-400 dark:fill-zinc-600" />
        <rect x="172" y="18" width="18" height="5" rx="1.5" className="fill-zinc-300 dark:fill-zinc-700" />
        <rect x="196" y="18" width="26" height="5" rx="1.5" className="fill-zinc-400/45" />
        <rect x="18" y="32" width="204" height="32" rx="6" className="fill-zinc-200/70 dark:fill-[#181820] stroke-zinc-300/60 dark:stroke-[#272732]" strokeWidth="0.8" />
        <rect x="118" y="40" width="88" height="6" rx="2" className="fill-zinc-400 dark:fill-zinc-500" />
        <rect x="148" y="50" width="58" height="4" rx="1.5" className="fill-zinc-300 dark:fill-zinc-700" />
        <rect x="28" y="40" width="54" height="16" rx="4" className="fill-zinc-500/15" />
        {[18, 88, 158].map((x) => (
          <g key={x}>
            <rect x={x} y="72" width="62" height="34" rx="5" className="fill-white/80 dark:fill-[#0D0D11] stroke-zinc-200 dark:stroke-[#22222A]" strokeWidth="0.8" />
            <rect x={x + 6} y="77" width="50" height="14" rx="3" className="fill-zinc-200/80 dark:fill-[#1A1A22]" />
            <rect x={x + 6} y="96" width="28" height="4" rx="1.5" className="fill-zinc-300 dark:fill-zinc-600" />
          </g>
        ))}
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 240 124" className="w-full h-full" aria-hidden="true">
      <rect x="8" y="8" width="224" height="108" rx="8" className="fill-zinc-100/90 dark:fill-[#131318] stroke-zinc-200 dark:stroke-[#262630]" strokeWidth="1" />
      <rect x="18" y="15" width="48" height="11" rx="4" className="fill-white dark:fill-[#0D0D11] stroke-zinc-200 dark:stroke-[#262630]" strokeWidth="0.8" />
      <rect x="70" y="15" width="44" height="11" rx="4" className="fill-zinc-200/60 dark:fill-[#191920]" />
      <rect x="18" y="30" width="204" height="14" rx="4.5" className="fill-white dark:fill-[#0A0A0D] stroke-zinc-200 dark:stroke-[#24242C]" strokeWidth="0.8" />
      <rect x="28" y="35" width="84" height="4" rx="1.5" className="fill-zinc-300 dark:fill-zinc-700" />
      <rect x="18" y="51" width="144" height="55" rx="5" className="fill-white/80 dark:fill-[#0D0D11] stroke-zinc-200 dark:stroke-[#22222A]" strokeWidth="0.8" />
      <rect x="30" y="61" width="66" height="6" rx="2" className="fill-zinc-400 dark:fill-zinc-600" />
      <rect x="30" y="72" width="118" height="4" rx="1.5" className="fill-zinc-200 dark:fill-zinc-800" />
      <rect x="30" y="80" width="96" height="4" rx="1.5" className="fill-zinc-200 dark:fill-zinc-800" />
      <rect x="30" y="90" width="40" height="8" rx="3" className="fill-zinc-500/25" />
      <rect x="169" y="51" width="53" height="55" rx="5" className="fill-white/80 dark:fill-[#0D0D11] stroke-zinc-200 dark:stroke-[#22222A]" strokeWidth="0.8" />
      {[60, 72, 84, 96].map((y) => (
        <rect key={y} x="176" y={y} width="38" height="4.5" rx="1.5" className="fill-zinc-200 dark:fill-zinc-800" />
      ))}
    </svg>
  );
};
