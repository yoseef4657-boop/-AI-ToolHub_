import React from 'react';
import { MadarLogo } from './MadarLogo';

/**
 * Minimal architectural maintenance gate shown on the published root
 * while private development continues on the preview host.
 */
export const MaintenanceScreen: React.FC = () => {
  return (
    <div className="min-h-screen w-full app-canvas flex items-center justify-center p-6">
      <main className="w-full max-w-md surface-panel rounded-[var(--radius-md)] p-8 sm:p-10 space-y-6 text-right">
        <div className="flex items-center gap-3">
          <MadarLogo size={36} />
          <span className="font-display font-semibold text-base text-[var(--text-primary)]">
            Add كات اي اي
          </span>
        </div>

        <div className="space-y-2.5 pt-2 border-t border-[var(--border-hairline)]">
          <h1 className="text-2xl font-display font-bold tracking-tight text-[var(--text-primary)]">
            قيد التطوير
          </h1>
          <p className="text-sm text-[var(--text-secondary)] leading-[1.75]">
            نعمل حالياً على تحديث وتحسين منصة Add كات اي اي لتقديم تجربة أسرع وأكثر دقة. سنعود للعمل قريباً.
          </p>
        </div>

        <footer className="pt-4 border-t border-[var(--border-hairline)] flex items-center justify-between text-xs text-[var(--text-muted)]">
          <span>تطوير Team 16 Eye</span>
          <span className="font-mono tabular-nums">2026</span>
        </footer>
      </main>
    </div>
  );
};
