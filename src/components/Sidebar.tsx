import React from 'react';
import { Moon, Sun, X, LogOut, Snowflake } from 'lucide-react';
import type { User } from 'firebase/auth';
import type { AppView } from '../types';
import { MadarLogo } from './MadarLogo';
import {
  IconOverview,
  IconChat,
  IconTools,
  IconScanner,
  IconOrganizer,
  IconBuilder,
  IconCube3D,
  IconHistory,
} from './BrandIcons';

interface SidebarProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  totalTools: number;
  favoritesCount: number;
  historyCount: number;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  snowEnabled: boolean;
  onToggleSnow: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  user: User;
  onSignOut: () => void;
}

const NAV_ITEMS: Array<{
  id: AppView;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'نظرة عامة', icon: IconOverview },
  { id: 'chat', label: 'الدردشة', icon: IconChat },
  { id: 'tools', label: 'مكتبة الأدوات', icon: IconTools },
  { id: 'scanner', label: 'تصوير وتصنيف', icon: IconScanner },
  { id: 'organizer', label: 'منظّم الملفات', icon: IconOrganizer },
  { id: 'builder', label: 'بناء ويب وتطبيقات', icon: IconBuilder },
  { id: 'model3d', label: 'صانع 3D', icon: IconCube3D },
  { id: 'history', label: 'السجل', icon: IconHistory },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeView,
  onSelectView,
  totalTools,
  favoritesCount,
  historyCount,
  darkMode,
  onToggleDarkMode,
  snowEnabled,
  onToggleSnow,
  mobileOpen,
  onCloseMobile,
  user,
  onSignOut,
}) => {
  const providerId = user.providerData?.[0]?.providerId || '';
  const providerLabel = providerId.includes('github')
    ? 'GitHub'
    : providerId.includes('google')
    ? 'Google'
    : 'حساب';
  const initials = (user.displayName || user.email || 'A').trim().slice(0, 1).toUpperCase();

  const sidebarBody = (
    <div className="flex flex-col h-full bg-[var(--bg-surface)] border-l border-[var(--border-hairline)]">
      <div className="flex items-center justify-between px-4 h-14 border-b border-[var(--border-hairline)] shrink-0">
        <button
          type="button"
          onClick={() => {
            onSelectView('overview');
            onCloseMobile();
          }}
          className="flex items-center gap-2.5 text-right rounded-[var(--radius-sm)] cursor-pointer whitespace-nowrap"
        >
          <MadarLogo size={28} className="shrink-0" />
          <span className="font-display font-semibold text-[15px] text-[var(--text-primary)] tracking-tight whitespace-nowrap">
            Add كات اي اي
          </span>
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="إغلاق القائمة"
          className="lg:hidden min-w-[38px] min-h-[38px] flex items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav aria-label="التنقل الرئيسي" className="flex-1 overflow-y-auto px-2.5 py-3 space-y-0.5">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive =
            activeView === item.id || (activeView === 'workbench' && item.id === 'tools');
          const count =
            item.id === 'tools'
              ? totalTools
              : item.id === 'history' && historyCount > 0
              ? historyCount
              : undefined;

          return (
            <button
              key={item.id}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => {
                onSelectView(item.id);
                onCloseMobile();
              }}
              className={`w-full min-h-[38px] flex items-center justify-between gap-2.5 px-3 py-2 rounded-[var(--radius-sm)] text-[13px] transition-colors whitespace-nowrap cursor-pointer ${
                isActive
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] font-medium'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {count !== undefined && (
                <span
                  className={`text-[11px] font-mono tabular-nums shrink-0 ${
                    isActive ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="px-3 py-3 border-t border-[var(--border-hairline)] space-y-2 shrink-0">
        <div className="flex items-center justify-between px-2 text-xs text-[var(--text-muted)]">
          <span>المفضلة</span>
          <span className="font-mono tabular-nums">{favoritesCount}</span>
        </div>

        <button
          type="button"
          onClick={onToggleSnow}
          aria-pressed={snowEnabled}
          className="w-full min-h-[36px] flex items-center justify-between px-2.5 py-2 rounded-[var(--radius-sm)] text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
        >
          <span>{snowEnabled ? 'إيقاف تساقط الثلج' : 'تفعيل تساقط الثلج'}</span>
          <Snowflake className={`w-3.5 h-3.5 ${snowEnabled ? 'text-sky-400' : ''}`} />
        </button>

        <button
          type="button"
          onClick={onToggleDarkMode}
          className="w-full min-h-[36px] flex items-center justify-between px-2.5 py-2 rounded-[var(--radius-sm)] text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
        >
          <span>{darkMode ? 'الوضع النهاري' : 'الوضع الداكن'}</span>
          {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
        </button>

        <div className="flex items-center gap-2.5 pt-2.5 border-t border-[var(--border-hairline)]">
          {user.photoURL ? (
            <img
              src={user.photoURL}
              alt={user.displayName || 'صورة المستخدم'}
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-full object-cover shrink-0 border border-[var(--border-hairline)]"
            />
          ) : (
            <div className="w-8 h-8 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[var(--text-primary)] text-xs font-semibold flex items-center justify-center shrink-0">
              {initials}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
              {user.displayName || 'مستخدم Add كات اي اي'}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] truncate">
              {user.email || providerLabel}
            </div>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            aria-label="تسجيل الخروج"
            title="تسجيل الخروج"
            className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:text-rose-500 hover:bg-[var(--bg-subtle)] transition-colors shrink-0 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-56 shrink-0 h-screen sticky top-0 z-20">{sidebarBody}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/65"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative w-64 max-w-[82vw] h-full z-10">{sidebarBody}</aside>
        </div>
      )}
    </>
  );
};
