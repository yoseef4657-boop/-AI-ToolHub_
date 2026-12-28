import React, { Suspense, lazy, useMemo, useState } from 'react';
import {
  Search,
  Layers,
  ShieldCheck,
  ArrowLeft,
  Clock,
  Loader2,
  Download,
  ExternalLink,
} from 'lucide-react';
import type { AppView, ToolDef, ToolRunHistoryItem } from '../types';
import { TOOL_CATEGORIES, TOOLS_CATALOG, CATEGORY_MAP } from '../data/toolsCatalog';
import {
  IconBuilder,
  IconChamber,
  IconChat,
  IconCube3D,
  IconOrganizer,
  IconScanner,
  IconTools,
  IconVoice,
} from './BrandIcons';

// Keep PromoVideoPlayer inline on OverviewView while lazy-loading its chunk for faster first paint
const PromoVideoPlayer = lazy(() =>
  import('./PromoVideoPlayer').then((m) => ({ default: m.PromoVideoPlayer }))
);

interface OverviewViewProps {
  onSelectView: (view: AppView) => void;
  onOpenTool: (tool: ToolDef) => void;
  onOpenCategory: (categoryId: string) => void;
  historyCount: number;
  savedAppsCount: number;
  recentRuns: ToolRunHistoryItem[];
  userName?: string;
}

const FEATURED_TOOL_IDS = [
  'data-analysis-1',
  'data-cleaning-26',
  'files-vision-51',
  'web-apps-77',
  'web-apps-78',
];

const CORE_MODULES: Array<{
  id: AppView;
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'room',
    title: 'غرفة الذكاء المستقل (3D)',
    description:
      'راقب الذكاء الاصطناعي وهو يتحرك في غرفته الزجاجية، يكتب ملفاته، يشغّل الأكواد، ويبحث بالويب مع إظهار المصادر.',
    icon: IconChamber,
  },
  {
    id: 'voice',
    title: 'التحكم الصوتي المقيّد',
    description:
      'اطلب فتح يوتيوب أو أي تطبيق موثّق بالصوت مع قيود أمان صارمة وتأكيدك اليدوي قبل أي فتح.',
    icon: IconVoice,
  },
  {
    id: 'model3d',
    title: 'صانع النماذج 3D',
    description:
      'أعطه صورة أي نموذج ليحوّلها لمجسم ثلاثي الأبعاد تفاعلي مع تصدير حقيقي GLB وOBJ وSTL.',
    icon: IconCube3D,
  },
  {
    id: 'scanner',
    title: 'تصوير وتصنيف الملفات',
    description:
      'صوّر الفواتير والعقود بالكاميرا ليقرأها الذكاء الاصطناعي ويعيد تسميتها وتنظيمها في ZIP آمن.',
    icon: IconScanner,
  },
  {
    id: 'organizer',
    title: 'منظّم ملفات الجهاز الآمن',
    description:
      'اختر مجلداً من هاتفك أو حاسوبك لمعاينة خطة ترتيب كاملة بالنسخ فقط دون المساس بالأصول.',
    icon: IconOrganizer,
  },
  {
    id: 'builder',
    title: 'استوديو الكود والمعاينة Split',
    description:
      'اصنع متصفحاً ذكياً أو موقعاً أو تطبيقاً مع محرر كود مرقّم ومعاينة فورية جنباً إلى جنب.',
    icon: IconBuilder,
  },
];

export const OverviewView: React.FC<OverviewViewProps> = ({
  onSelectView,
  onOpenTool,
  onOpenCategory,
  historyCount,
  savedAppsCount,
  recentRuns,
  userName,
}) => {
  const [quickQuery, setQuickQuery] = useState('');

  const quickMatches = useMemo(() => {
    const q = quickQuery.trim().toLowerCase();
    if (!q) return [];
    return TOOLS_CATALOG.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        String(t.index) === q
    ).slice(0, 6);
  }, [quickQuery]);

  const featuredTools = FEATURED_TOOL_IDS.map((id) =>
    TOOLS_CATALOG.find((t) => t.id === id)
  ).filter((t): t is ToolDef => Boolean(t));

  return (
    <div className="min-h-screen flex flex-col">
      {/* Original crisp top search bar — matte opaque, zero blur clutter */}
      <div className="sticky top-0 z-20 h-14 px-4 sm:px-6 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] flex items-center justify-between gap-4">
        <div className="relative w-full max-w-md">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={quickQuery}
            onChange={(e) => setQuickQuery(e.target.value)}
            aria-label="البحث داخل الأدوات"
            placeholder={`ابحث داخل الـ ${TOOLS_CATALOG.length} أداة...`}
            className="w-full h-9 pr-9 pl-3 rounded-[var(--radius-sm)] text-sm bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)] transition-colors"
          />

          {quickMatches.length > 0 && (
            <div className="absolute top-full mt-1.5 right-0 left-0 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-xl overflow-hidden z-30 divide-y divide-[var(--border-hairline)]">
              {quickMatches.map((tool) => (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => {
                    setQuickQuery('');
                    onOpenTool(tool);
                  }}
                  className="w-full text-right px-3.5 py-2.5 hover:bg-[var(--bg-subtle)] flex items-center justify-between gap-3 cursor-pointer transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                      {tool.name}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] truncate">
                      {tool.description}
                    </div>
                  </div>
                  <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums shrink-0">
                    #{String(tool.index).padStart(3, '0')}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="hidden sm:flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onSelectView('chat')}
            className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-[var(--radius-sm)] text-xs font-medium btn-secondary whitespace-nowrap cursor-pointer"
          >
            <IconChat className="w-3.5 h-3.5" />
            الدردشة
          </button>
          <button
            type="button"
            onClick={() => onSelectView('builder')}
            className="inline-flex items-center gap-2 min-h-[34px] px-3.5 py-1.5 rounded-[var(--radius-sm)] text-xs font-semibold btn-primary whitespace-nowrap cursor-pointer"
          >
            <IconBuilder className="w-3.5 h-3.5" />
            فتح استوديو البناء
          </button>
        </div>
      </div>

      {/* Original Dashboard Overview Layout — refined matte palette, zero AI slop */}
      <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6 animate-card-reveal">
        {/* Greeting Header */}
        <div className="space-y-1">
          <h1 className="text-2xl font-display font-bold text-[var(--text-primary)]">
            نظرة عامة
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            أهلاً {userName || 'بك'} — منصة Add كات اي اي جاهزة بكل أدواتك وملفاتك.
          </p>
        </div>

        {/* Inline Promo Video Player right where the user expects it */}
        <Suspense
          fallback={
            <div className="aspect-video w-full rounded-[var(--radius-md)] surface-panel flex items-center justify-center gap-2 text-sm text-[var(--text-muted)]">
              <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" />
              <span>جاري تحميل العرض الترويجي...</span>
            </div>
          }
        >
          <PromoVideoPlayer onSelectView={onSelectView} />
        </Suspense>

        {/* 4-column Flat Matte KPI Cards — zero rainbow borders */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <button
            type="button"
            onClick={() => onSelectView('tools')}
            className="text-right surface-panel surface-interactive rounded-[var(--radius-md)] p-5 flex flex-col justify-between min-h-[118px] cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>أدوات الذكاء الاصطناعي</span>
              <IconTools className="w-4 h-4 text-[var(--text-muted)]" />
            </div>
            <div className="mt-3">
              <div className="text-3xl font-display font-bold tabular-nums text-[var(--text-primary)]">
                {TOOLS_CATALOG.length}
              </div>
              <div className="text-xs text-[var(--accent)] mt-1">جاهزة للتشغيل الفوري</div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onSelectView('tools')}
            className="text-right surface-panel surface-interactive rounded-[var(--radius-md)] p-5 flex flex-col justify-between min-h-[118px] cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>التخصصات المتاحة</span>
              <Layers className="w-4 h-4 text-[var(--text-muted)]" />
            </div>
            <div className="mt-3">
              <div className="text-3xl font-display font-bold tabular-nums text-[var(--text-primary)]">
                {TOOL_CATEGORIES.length}
              </div>
              <div className="text-xs text-[var(--text-muted)] mt-1">25 أداة في كل قسم</div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onSelectView('organizer')}
            className="text-right surface-panel surface-interactive rounded-[var(--radius-md)] p-5 flex flex-col justify-between min-h-[118px] cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>ملفات تُحذف بالمنظّم</span>
              <ShieldCheck className="w-4 h-4 text-[var(--text-muted)]" />
            </div>
            <div className="mt-3">
              <div className="text-3xl font-display font-bold tabular-nums text-[var(--text-primary)]">
                0
              </div>
              <div className="text-xs text-[var(--accent)] mt-1">ترتيب بالنسخ فقط + تراجع</div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onSelectView('history')}
            className="text-right surface-panel surface-interactive rounded-[var(--radius-md)] p-5 flex flex-col justify-between min-h-[118px] cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>العمليات والمشاريع المحفوظة</span>
              <Clock className="w-4 h-4 text-[var(--text-muted)]" />
            </div>
            <div className="mt-3">
              <div className="text-3xl font-display font-bold tabular-nums text-[var(--text-primary)]">
                {historyCount + savedAppsCount}
              </div>
              <div className="text-xs text-[var(--text-muted)] mt-1">متزامنة مع حسابك</div>
            </div>
          </button>
        </section>

        {/* Downloadable Standalone Add Cat AI Search (Netlify-ready index.html) */}
        <section className="surface-panel rounded-[var(--radius-md)] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-0.5 min-w-0">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              محرك بحث Add Cat AI المستقل (ملف واحد جاهز لـ Netlify)
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              يشمل ويكيبيديا، DuckDuckGo، صور، YouTube، أخبار الأردن، خرائط المفرق، ترجمة MyMemory، بحث صوتي، ووضع ليلي.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <a
              href="/add-cat-search.html"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1.5 rounded-[var(--radius-sm)] text-xs font-medium btn-secondary whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              معاينة
            </a>
            <a
              href="/add-cat-search.html"
              download="index.html"
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1.5 rounded-[var(--radius-sm)] text-xs font-semibold btn-primary whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              تحميل index.html
            </a>
          </div>
        </section>

        {/* Downloadable Private Developer Server Project (Termux ZIP: index.html + admin.html) */}
        <section className="surface-panel rounded-[var(--radius-md)] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-0.5 min-w-0">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              مشروع Add Cat AI الخاص للمطورين (Termux: index.html + admin.html)
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              خادمان منفصلان: index.html للمستخدمين (منفذ 8000) وadmin.html للمطور الخاص (منفذ 8001، كلمة المرور addcat123) مع ذاكرة تعلّم وسجل إصدارات ونشر.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <a
              href="/private-dev/index.html"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-[var(--radius-sm)] text-xs font-medium btn-secondary whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              index.html
            </a>
            <a
              href="/private-dev/admin.html"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-[var(--radius-sm)] text-xs font-medium btn-secondary whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              admin.html
            </a>
            <a
              href="/add-cat-private-dev.zip"
              download="add-cat-private-dev.zip"
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1.5 rounded-[var(--radius-sm)] text-xs font-semibold btn-primary whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              تحميل المشروع (.zip)
            </a>
          </div>
        </section>

        {/* Downloadable Standalone Image Studio Tool (Live + Termux ZIP) */}
        <section className="surface-panel rounded-[var(--radius-md)] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-0.5 min-w-0">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              أداة استوديو الصور المستقلة (مرتبطة بالمفتاح الواحد — متصفح + Termux)
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              توليد وتعديل الصور بالذكاء الاصطناعي مع محرّر يدوي فوري وتحميل PNG/JPG/SVG. تعمل مباشرة عبر رابط الأداة أو على Termux عبر server.py.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <a
              href="/add-cat-image-studio.html"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-[var(--radius-sm)] text-xs font-medium btn-secondary whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              فتح الأداة
            </a>
            <a
              href="/install-studio.sh"
              download="install-studio.sh"
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-[var(--radius-sm)] text-xs font-medium btn-secondary whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              سكربت install-studio.sh
            </a>
            <a
              href="/add-cat-image-studio.zip"
              download="add-cat-image-studio.zip"
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1.5 rounded-[var(--radius-sm)] text-xs font-semibold btn-primary whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              تحميل الأداة (.zip)
            </a>
          </div>
        </section>

        {/* Downloadable Full Dual-Server Termux Suite (User 8000 + Dev 8001 + Live Web + Gemini Image Studio) */}
        <section className="surface-panel rounded-[var(--radius-md)] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-0.5 min-w-0">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              الحزمة الكاملة لـ Termux (مستخدمين 8000 + مطورين 8001 + بحث حي + استوديو Gemini)
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              تشغّل خادمين منفصلين بملف واحد مع بحث إنترنت حي وقارئ روابط آمن وذاكرة تعلّم وسجل إصدارات ومزامنة تحديثات عبر update.sh.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <a
              href="/install-addcat.sh"
              download="install-addcat.sh"
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-[var(--radius-sm)] text-xs font-medium btn-secondary whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              سكربت install-addcat.sh
            </a>
            <a
              href="/add-cat-full-suite.zip"
              download="add-cat-full-suite.zip"
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1.5 rounded-[var(--radius-sm)] text-xs font-semibold btn-primary whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              تحميل الحزمة الكاملة (.zip)
            </a>
          </div>
        </section>

        {/* Core Modules Row — clean uniform hairline cards with custom icons */}
        <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {CORE_MODULES.map((mod) => {
            const Icon = mod.icon;
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => onSelectView(mod.id)}
                className="group text-right surface-panel surface-interactive rounded-[var(--radius-md)] p-5 space-y-2.5 cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                    {mod.title}
                  </span>
                  <Icon className="w-4 h-4 text-[var(--text-muted)] group-hover:text-[var(--accent)] transition-colors shrink-0" />
                </div>
                <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
                  {mod.description}
                </p>
              </button>
            );
          })}
        </section>

        {/* Recent Activity + Featured Tools */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 surface-panel rounded-[var(--radius-md)] overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">أحدث النشاط</h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  آخر العمليات المنفّذة عبر حسابك
                </p>
              </div>
              <button
                type="button"
                onClick={() => onSelectView('history')}
                className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                عرض الكل
              </button>
            </div>

            {recentRuns.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--text-muted)]">
                لم تُشغّل أي أداة بعد. اختر أداة من القائمة المجاورة للبدء.
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-hairline)]">
                {recentRuns.slice(0, 5).map((run) => (
                  <button
                    key={run.id}
                    type="button"
                    onClick={() => onSelectView('history')}
                    className="w-full text-right px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-8 h-8 rounded-[var(--radius-sm)] bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[var(--text-secondary)] text-[11px] font-mono flex items-center justify-center shrink-0">
                        AI
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-[var(--text-primary)] truncate">
                          {run.toolName}
                        </div>
                        <div className="text-xs text-[var(--text-muted)] truncate">
                          {run.categoryTitle} · {run.inputPreview}
                        </div>
                      </div>
                    </div>
                    <span className="text-xs font-mono text-[var(--text-muted)] tabular-nums whitespace-nowrap shrink-0">
                      {new Date(run.createdAt).toLocaleTimeString('ar', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 surface-panel rounded-[var(--radius-md)] overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  أدوات سريعة البدء
                </h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">الأكثر استخداماً يومياً</p>
              </div>
              <button
                type="button"
                onClick={() => onSelectView('tools')}
                className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] tabular-nums cursor-pointer"
              >
                {TOOLS_CATALOG.length} أداة
              </button>
            </div>
            <div className="divide-y divide-[var(--border-hairline)]">
              {featuredTools.map((tool) => {
                const cat = CATEGORY_MAP.get(tool.categoryId);
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => onOpenTool(tool)}
                    className="w-full text-right px-5 py-3 flex items-center justify-between gap-3 hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                        {tool.name}
                      </div>
                      <div className="text-xs text-[var(--text-muted)] truncate tabular-nums">
                        #{String(tool.index).padStart(3, '0')} · {cat?.shortTitle}
                      </div>
                    </div>
                    <ArrowLeft className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Compact 10 Categories Grid */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">الأقسام العشرة</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {TOOL_CATEGORIES.map((cat, idx) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => onOpenCategory(cat.id)}
                className="group text-right p-3.5 rounded-[var(--radius-md)] surface-panel surface-interactive cursor-pointer"
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-muted)] font-mono tabular-nums mb-1.5">
                  <span>{String(idx + 1).padStart(2, '0')}</span>
                  <span>25</span>
                </div>
                <div className="text-[13px] font-medium text-[var(--text-primary)] group-hover:text-[var(--accent)] truncate transition-colors">
                  {cat.shortTitle}
                </div>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
