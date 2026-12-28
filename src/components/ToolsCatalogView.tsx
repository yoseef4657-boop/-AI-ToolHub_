import React, { useMemo, useState } from 'react';
import { Search, Star, ArrowLeft, X } from 'lucide-react';
import type { CategoryId, ToolDef } from '../types';
import { TOOL_CATEGORIES, TOOLS_CATALOG, CATEGORY_MAP } from '../data/toolsCatalog';

interface ToolsCatalogViewProps {
  initialCategory: CategoryId | 'all' | 'favorites';
  onCategoryChange: (cat: CategoryId | 'all' | 'favorites') => void;
  favorites: string[];
  onToggleFavorite: (toolId: string) => void;
  onOpenTool: (tool: ToolDef) => void;
}

const MODE_LABELS: Record<ToolDef['inputMode'], string> = {
  text: 'نص',
  data: 'جدول / بيانات',
  image: 'صورة / كاميرا',
  code: 'برمجة',
};

export const ToolsCatalogView: React.FC<ToolsCatalogViewProps> = ({
  initialCategory,
  onCategoryChange,
  favorites,
  onToggleFavorite,
  onOpenTool,
}) => {
  const [query, setQuery] = useState('');
  const [modeFilter, setModeFilter] = useState<'all' | ToolDef['inputMode']>('all');

  const favSet = useMemo(() => new Set(favorites), [favorites]);

  const filteredTools = useMemo(() => {
    const q = query.trim().toLowerCase();
    return TOOLS_CATALOG.filter((tool) => {
      if (initialCategory === 'favorites' && !favSet.has(tool.id)) return false;
      if (
        initialCategory !== 'all' &&
        initialCategory !== 'favorites' &&
        tool.categoryId !== initialCategory
      ) {
        return false;
      }
      if (modeFilter !== 'all' && tool.inputMode !== modeFilter) return false;
      if (!q) return true;
      const catTitle = CATEGORY_MAP.get(tool.categoryId)?.title ?? '';
      return (
        tool.name.toLowerCase().includes(q) ||
        tool.description.toLowerCase().includes(q) ||
        catTitle.toLowerCase().includes(q) ||
        String(tool.index) === q
      );
    });
  }, [initialCategory, modeFilter, query, favSet]);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-8 py-8 space-y-8 animate-card-reveal">
      {/* Header & Search */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-5">
        <div className="space-y-1.5">
          <h1 className="text-2xl sm:text-3xl font-display font-bold text-[var(--text-primary)]">
            مكتبة الأدوات
          </h1>
          <p className="text-sm text-[var(--text-secondary)] tabular-nums">
            معروض {filteredTools.length} من أصل {TOOLS_CATALOG.length} أداة — اختر أي أداة لتشغيلها مباشرة
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 sm:w-72 sm:flex-none">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="البحث عن أداة"
              placeholder="ابحث بالاسم أو الرقم..."
              className="w-full h-10 pr-10 pl-8 rounded-[var(--radius-sm)] text-sm bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)] transition-colors"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="مسح البحث"
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <select
            value={modeFilter}
            onChange={(e) => setModeFilter(e.target.value as 'all' | ToolDef['inputMode'])}
            aria-label="تصفية حسب نوع الإدخال"
            className="h-10 px-3 rounded-[var(--radius-sm)] text-sm bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)] cursor-pointer"
          >
            <option value="all">كل الأنواع</option>
            <option value="text">نصوص</option>
            <option value="data">بيانات وجداول</option>
            <option value="image">صور وكاميرا</option>
            <option value="code">برمجة وأكواد</option>
          </select>
        </div>
      </div>

      {/* Category Filter Tabs (clean underline style, zero pill noise) */}
      <div
        role="tablist"
        aria-label="تصنيفات الأدوات"
        className="flex items-center gap-1 overflow-x-auto border-b border-[var(--border-hairline)]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={initialCategory === 'all'}
          onClick={() => onCategoryChange('all')}
          className={`px-3 py-2.5 text-[13px] whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
            initialCategory === 'all'
              ? 'border-[var(--accent)] text-[var(--accent)] font-semibold'
              : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-medium'
          }`}
        >
          الكل <span className="font-mono text-xs tabular-nums opacity-75">({TOOLS_CATALOG.length})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={initialCategory === 'favorites'}
          onClick={() => onCategoryChange('favorites')}
          className={`px-3 py-2.5 text-[13px] whitespace-nowrap shrink-0 border-b-2 transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
            initialCategory === 'favorites'
              ? 'border-[var(--accent)] text-[var(--accent)] font-semibold'
              : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-medium'
          }`}
        >
          <Star className="w-3.5 h-3.5" />
          المفضلة <span className="font-mono text-xs tabular-nums opacity-75">({favorites.length})</span>
        </button>

        {TOOL_CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            role="tab"
            aria-selected={initialCategory === cat.id}
            onClick={() => onCategoryChange(cat.id)}
            className={`px-3 py-2.5 text-[13px] whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
              initialCategory === cat.id
                ? 'border-[var(--accent)] text-[var(--accent)] font-semibold'
                : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-medium'
            }`}
          >
            {cat.shortTitle}
          </button>
        ))}
      </div>

      {/* Tools Grid — crisp single-elevation hairline cards */}
      {filteredTools.length === 0 ? (
        <div className="surface-panel rounded-[var(--radius-md)] p-12 text-center space-y-4">
          <p className="text-sm text-[var(--text-secondary)]">
            لا توجد أدوات تطابق معايير البحث الحالية.
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setModeFilter('all');
              onCategoryChange('all');
            }}
            className="min-h-[40px] px-4 py-2 rounded-[var(--radius-sm)] text-sm font-medium btn-primary cursor-pointer"
          >
            إعادة ضبط البحث
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredTools.map((tool) => {
            const cat = CATEGORY_MAP.get(tool.categoryId);
            const isFav = favSet.has(tool.id);

            return (
              <div
                key={tool.id}
                className="group surface-panel surface-interactive rounded-[var(--radius-md)] p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                    <div className="flex items-center gap-1.5 min-w-0 truncate">
                      <span className="font-mono tabular-nums">
                        {String(tool.index).padStart(3, '0')}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{cat?.shortTitle}</span>
                      <span aria-hidden="true">·</span>
                      <span className="shrink-0">{MODE_LABELS[tool.inputMode]}</span>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavorite(tool.id);
                      }}
                      aria-label={isFav ? 'إزالة من المفضلة' : 'إضافة للمفضلة'}
                      className={`min-w-[32px] min-h-[32px] flex items-center justify-center rounded-[var(--radius-sm)] hover:bg-[var(--bg-subtle)] shrink-0 cursor-pointer transition-colors ${
                        isFav ? 'text-amber-500' : 'text-[var(--text-muted)]'
                      }`}
                    >
                      <Star className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenTool(tool)}
                    className="text-right w-full cursor-pointer"
                  >
                    <h3 className="font-display font-semibold text-[15px] text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                      {tool.name}
                    </h3>
                    <p className="text-[13px] leading-relaxed text-[var(--text-secondary)] mt-1.5 line-clamp-2">
                      {tool.description}
                    </p>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => onOpenTool(tool)}
                  className="pt-3 border-t border-[var(--border-hairline)] flex items-center justify-between text-xs font-semibold text-[var(--accent)] cursor-pointer"
                >
                  <span>تشغيل الأداة</span>
                  <ArrowLeft className="w-3.5 h-3.5 transition-transform duration-150 group-hover:-translate-x-0.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
