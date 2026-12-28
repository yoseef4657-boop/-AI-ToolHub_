import React from 'react';
import {
  X,
  Loader2,
  RotateCcw,
  Download,
  Trash2,
  CopyPlus,
  RefreshCw,
  Wrench,
  Plus,
  CheckCircle2,
  ArrowLeft,
} from 'lucide-react';
import type {
  AuditIssue,
  AuditReport,
  BuildQualityStats,
  DeconstructReport,
  FeaturesReport,
  ProjectVersion,
  SavedWebProject,
  SiteDnaInfo,
  StudioBuildAction,
} from '../types';
import { computeSimpleLineDiff } from '../utils/htmlAudit';

export type InspectorSection = 'overview' | 'audit' | 'features' | 'versions';

interface StudioInspectorProps {
  section: InspectorSection;
  onSelectSection: (s: InspectorSection) => void;
  onClose: () => void;
  currentProject: SavedWebProject | null;
  isBuilding: boolean;
  isAutoAnalyzing: boolean;
  deconstructReport: DeconstructReport | null;
  siteDna?: SiteDnaInfo | null;
  buildStats?: BuildQualityStats | null;
  auditReport: AuditReport | null;
  combinedIssues: AuditIssue[];
  featuresReport: FeaturesReport | null;
  versions: ProjectVersion[];
  onRefreshAnalysis: () => void;
  onRunStudioBuild: (params: {
    action: StudioBuildAction;
    prompt: string;
    mode?: 'browser' | 'website' | 'app';
    sourceCode?: string;
    rebuildStyle?: string;
    refinement?: string;
    asNewProject?: boolean;
  }) => Promise<void>;
  onRestoreVersion: (v: ProjectVersion) => void;
  onDeleteVersion: (id: string) => void;
  onCreateSnapshot: () => void;
  onForkProject: () => void;
}

const SECTION_TABS: Array<{ id: InspectorSection; label: string }> = [
  { id: 'overview', label: 'التفكيك' },
  { id: 'audit', label: 'الأخطاء' },
  { id: 'features', label: 'الميزات' },
  { id: 'versions', label: 'النسخ' },
];

const SEVERITY_LABEL: Record<AuditIssue['severity'], string> = {
  high: 'حرج',
  medium: 'متوسط',
  low: 'منخفض',
};

const SEVERITY_TEXT_COLOR: Record<AuditIssue['severity'], string> = {
  high: 'text-rose-500',
  medium: 'text-amber-500',
  low: 'text-zinc-500',
};

export const StudioInspector: React.FC<StudioInspectorProps> = ({
  section,
  onSelectSection,
  onClose,
  currentProject,
  isBuilding,
  isAutoAnalyzing,
  deconstructReport,
  siteDna,
  buildStats,
  auditReport,
  combinedIssues,
  featuresReport,
  versions,
  onRefreshAnalysis,
  onRunStudioBuild,
  onRestoreVersion,
  onDeleteVersion,
  onCreateSnapshot,
  onForkProject,
}) => {
  const handleDownloadVersion = (v: ProjectVersion) => {
    const blob = new Blob([v.html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${v.label.replace(/[^\p{L}\p{N}_-]+/gu, '_') || 'snapshot'}.html`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <aside className="w-full sm:w-[350px] lg:w-[372px] h-full shrink-0 border-l border-zinc-200 dark:border-[#1E1E24] bg-white dark:bg-[#0B0B0E] flex flex-col min-h-0">
      {/* Header */}
      <div className="px-4 h-12 border-b border-zinc-200 dark:border-[#1E1E24] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-sm font-display font-semibold text-zinc-900 dark:text-zinc-100 truncate">
            التحليل التلقائي
          </h2>
          {isAutoAnalyzing && (
            <Loader2 className="w-3.5 h-3.5 text-zinc-400 animate-spin shrink-0" />
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {currentProject && (
            <button
              type="button"
              disabled={isAutoAnalyzing || isBuilding}
              onClick={onRefreshAnalysis}
              title="إعادة الفحص التلقائي"
              aria-label="إعادة الفحص"
              className="p-1.5 rounded-md text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-[#17171C] disabled:opacity-40 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="p-1.5 rounded-md text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-[#17171C] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Segmented Navigation */}
      <div className="px-4 py-2.5 border-b border-zinc-200 dark:border-[#1B1B20] shrink-0">
        <div className="grid grid-cols-4 gap-1 p-0.5 rounded-lg bg-zinc-100 dark:bg-[#141418]">
          {SECTION_TABS.map((tab) => {
            const active = section === tab.id;
            const count =
              tab.id === 'audit'
                ? combinedIssues.length
                : tab.id === 'features'
                ? featuresReport?.suggestedFeatures.length || 0
                : tab.id === 'versions'
                ? versions.length
                : 0;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectSection(tab.id)}
                className={`py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-white dark:bg-[#232329] text-zinc-950 dark:text-white shadow-sm'
                    : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                }`}
              >
                {tab.label}
                {count > 0 && (
                  <span className="mr-1 text-[10px] tabular-nums opacity-70">{count}</span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5 min-h-0">
        {!currentProject ? (
          <div className="py-12 text-center space-y-2">
            <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
              يعمل التحليل تلقائياً
            </p>
            <p className="text-xs text-zinc-500 leading-relaxed max-w-[240px] mx-auto">
              بمجرد بناء مشروع أو استيراد ملف HTML، يبدأ التفكيك وفحص الأخطاء واقتراح الميزات وحفظ النسخ تلقائياً.
            </p>
          </div>
        ) : (
          <>
            {/* OVERVIEW / DECONSTRUCT */}
            {section === 'overview' && (
              <div className="space-y-5">
                {buildStats && (
                  <div className="pb-3.5 border-b border-zinc-200 dark:border-[#1E1E24] space-y-1.5">
                    <div className="text-[11px] font-medium text-zinc-500">
                      مقاييس النسخة المبنية
                    </div>
                    <div className="text-xs font-mono tabular-nums text-zinc-800 dark:text-zinc-200 flex flex-wrap items-center gap-x-2 gap-y-1" dir="ltr">
                      <span>HTML {buildStats.htmlLines}L</span>
                      <span className="text-zinc-400">·</span>
                      <span>CSS {buildStats.cssLines}L</span>
                      <span className="text-zinc-400">·</span>
                      <span>JS {buildStats.jsLines}L</span>
                      <span className="text-zinc-400">·</span>
                      <span>{buildStats.interactiveCount} controls</span>
                    </div>
                    <div className="text-[11px] text-zinc-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      {buildStats.hasDarkMode && <span>وضع ليلي/نهاري</span>}
                      {buildStats.hasDarkMode && buildStats.hasLocalStorage && <span>·</span>}
                      {buildStats.hasLocalStorage && <span>حفظ محلي تلقائي</span>}
                    </div>
                  </div>
                )}

                {siteDna && (
                  <div className="pb-4 border-b border-zinc-200 dark:border-[#1E1E24] space-y-3">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        بصمة المصدر الفعلية
                      </span>
                      <span className="text-[11px] font-mono text-zinc-500 truncate max-w-[160px]" dir="ltr">
                        {siteDna.hostname}
                      </span>
                    </div>

                    {siteDna.warning && !siteDna.fetched && (
                      <p className="text-[11px] text-amber-600 dark:text-amber-400 leading-relaxed">
                        {siteDna.warning}
                      </p>
                    )}

                    {siteDna.palette.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] text-zinc-500">الألوان المستخرجة</div>
                        <div className="flex flex-wrap gap-2">
                          {siteDna.palette.slice(0, 6).map((hex) => (
                            <div
                              key={hex}
                              className="inline-flex items-center gap-1.5 text-[11px] font-mono text-zinc-700 dark:text-zinc-300"
                              dir="ltr"
                            >
                              <span
                                className="w-3.5 h-3.5 rounded-sm border border-black/15 dark:border-white/20 shrink-0"
                                style={{ backgroundColor: hex }}
                              />
                              <span>{hex}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {siteDna.techStack.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[11px] text-zinc-500">التقنيات المكتشفة</div>
                        <p className="text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed">
                          {siteDna.techStack.join(' · ')}
                        </p>
                      </div>
                    )}

                    {siteDna.fonts.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[11px] text-zinc-500">الخطوط</div>
                        <p className="text-xs text-zinc-700 dark:text-zinc-300 font-mono" dir="ltr">
                          {siteDna.fonts.join(', ')}
                        </p>
                      </div>
                    )}

                    {siteDna.sections.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[11px] text-zinc-500">الأقسام المرصودة</div>
                        <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                          {siteDna.sections.slice(0, 8).join(' · ')}
                        </p>
                      </div>
                    )}

                    {siteDna.interactiveSignals.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[11px] text-zinc-500">الوظائف والتفاعلات</div>
                        <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                          {siteDna.interactiveSignals.join(' · ')}
                        </p>
                      </div>
                    )}

                    {siteDna.fetched && (
                      <div className="text-[11px] text-zinc-500 tabular-nums">
                        {siteDna.imageCount} صورة · {siteDna.linkCount} رابط · {siteDna.formCount} نموذج
                      </div>
                    )}
                  </div>
                )}

                {deconstructReport ? (
                  <>
                    <div className="space-y-1.5">
                      <h3 className="text-sm font-display font-semibold text-zinc-900 dark:text-white">
                        {deconstructReport.appName}
                      </h3>
                      <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                        {deconstructReport.overview}
                      </p>
                    </div>

                    {deconstructReport.upgrades && deconstructReport.upgrades.length > 0 && (
                      <div className="pt-4 border-t border-zinc-200 dark:border-[#1E1E24] space-y-2">
                        <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                          التحسينات فوق النسخة الأصلية
                        </div>
                        <ul className="space-y-1.5">
                          {deconstructReport.upgrades.map((up, idx) => (
                            <li
                              key={idx}
                              className="text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed flex gap-2"
                            >
                              <span className="text-emerald-500 font-bold shrink-0">+</span>
                              <span>{up}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {[
                      { title: 'كيف يعمل التطبيق', items: deconstructReport.howItWorks },
                      { title: 'المكونات الرئيسية', items: deconstructReport.components },
                      { title: 'مسارات الاستخدام', items: deconstructReport.userFlows },
                      { title: 'البيانات والتخزين', items: deconstructReport.dataAndState },
                    ].map(
                      (grp) =>
                        grp.items.length > 0 && (
                          <div
                            key={grp.title}
                            className="pt-4 border-t border-zinc-200 dark:border-[#1E1E24] space-y-2"
                          >
                            <div className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                              {grp.title}
                            </div>
                            <ul className="space-y-1.5">
                              {grp.items.map((item, idx) => (
                                <li
                                  key={idx}
                                  className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed flex gap-2"
                                >
                                  <span className="text-zinc-400 dark:text-zinc-600 tabular-nums shrink-0">
                                    {idx + 1}.
                                  </span>
                                  <span>{item}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )
                    )}

                    <div className="pt-4 border-t border-zinc-200 dark:border-[#1E1E24] flex flex-col gap-2">
                      <button
                        type="button"
                        disabled={isBuilding}
                        onClick={() =>
                          onRunStudioBuild({
                            action: 'clone',
                            mode: currentProject.mode,
                            prompt:
                              deconstructReport.cloneBlueprint ||
                              `استنساخ وتطوير تطبيق ${deconstructReport.appName} بنسخة عربية نظيفة.`,
                            sourceCode: currentProject.html,
                            asNewProject: true,
                          })
                        }
                        className="w-full py-2.5 px-4 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-medium inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                      >
                        <CopyPlus className="w-3.5 h-3.5" />
                        إنشاء نسخة مستنسخة نظيفة
                        <ArrowLeft className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={isBuilding}
                        onClick={() =>
                          onRunStudioBuild({
                            action: 'rebuild',
                            mode: currentProject.mode,
                            rebuildStyle: 'حديث وبسيط',
                            prompt: 'أعد بناء التطبيق من الصفر بتصميم احترافي متقن وكود أنظف وأسرع.',
                            sourceCode: currentProject.html,
                          })
                        }
                        className="w-full py-2 px-4 rounded-lg border border-zinc-200 dark:border-[#2A2A32] text-zinc-700 dark:text-zinc-300 text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:bg-zinc-50 dark:hover:bg-[#15151A] disabled:opacity-50 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        إعادة البناء من الصفر
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="py-10 flex flex-col items-center justify-center gap-2 text-zinc-500">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span className="text-xs">جاري تفكيك التطبيق تلقائياً...</span>
                  </div>
                )}
              </div>
            )}

            {/* AUDIT & FIX */}
            {section === 'audit' && (
              <div className="space-y-4">
                <div className="flex items-end justify-between gap-3 pb-4 border-b border-zinc-200 dark:border-[#1E1E24]">
                  <div className="space-y-1 min-w-0">
                    <div className="text-xs text-zinc-500">تقييم الجودة والأمان</div>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                      {auditReport?.summary ||
                        (isAutoAnalyzing
                          ? 'جاري إكمال الفحص العميق تلقائياً...'
                          : 'فحص تلقائي نشط لبنية الكود والأمان.')}
                    </p>
                  </div>
                  {auditReport && (
                    <div className="text-2xl font-display font-bold tabular-nums text-zinc-900 dark:text-white shrink-0 leading-none">
                      {auditReport.score}
                    </div>
                  )}
                </div>

                {combinedIssues.length > 0 && (
                  <button
                    type="button"
                    disabled={isBuilding}
                    onClick={() => {
                      const list = combinedIssues
                        .map((i, idx) => `${idx + 1}. ${i.title}: ${i.fix}`)
                        .join('\n');
                      onRunStudioBuild({
                        action: 'fix',
                        mode: currentProject.mode,
                        prompt: list,
                        sourceCode: currentProject.html,
                      });
                    }}
                    className="w-full py-2.5 px-4 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-medium inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                  >
                    <Wrench className="w-3.5 h-3.5" />
                    إصلاح جميع الأخطاء تلقائياً ({combinedIssues.length})
                  </button>
                )}

                {combinedIssues.length === 0 ? (
                  <div className="py-8 flex flex-col items-center gap-2 text-emerald-500 text-center">
                    <CheckCircle2 className="w-5 h-5" />
                    <p className="text-xs font-medium">الكود سليم وخالٍ من الأخطاء الواضحة.</p>
                  </div>
                ) : (
                  <div className="divide-y divide-zinc-200 dark:divide-[#1E1E24]">
                    {combinedIssues.map((issue, idx) => (
                      <div key={`${issue.title}-${idx}`} className="py-3.5 space-y-1.5 first:pt-0">
                        <div className="flex items-baseline justify-between gap-2">
                          <h4 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 leading-snug">
                            {issue.title}
                          </h4>
                          <span
                            className={`text-[11px] font-medium shrink-0 ${SEVERITY_TEXT_COLOR[issue.severity]}`}
                          >
                            {SEVERITY_LABEL[issue.severity]}
                          </span>
                        </div>
                        <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                          {issue.detail}
                        </p>
                        <p className="text-[11px] text-zinc-500 leading-relaxed">
                          الإصلاح: {issue.fix}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* FEATURES */}
            {section === 'features' && (
              <div className="space-y-5">
                {featuresReport ? (
                  <>
                    {featuresReport.existingFeatures.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                          الميزات المتوفرة حالياً
                        </div>
                        <p className="text-xs text-zinc-500 leading-relaxed">
                          {featuresReport.existingFeatures.join(' · ')}
                        </p>
                      </div>
                    )}

                    <div className="pt-4 border-t border-zinc-200 dark:border-[#1E1E24] space-y-1">
                      <div className="text-xs font-semibold text-zinc-800 dark:text-zinc-200 pb-2">
                        ميزات مقترحة للإضافة الفورية
                      </div>
                      <div className="divide-y divide-zinc-200 dark:divide-[#1E1E24]">
                        {featuresReport.suggestedFeatures.map((feat, idx) => (
                          <div key={idx} className="py-3.5 first:pt-0 space-y-2">
                            <div className="flex items-baseline justify-between gap-2">
                              <h4 className="text-xs font-semibold text-zinc-900 dark:text-white leading-snug">
                                {feat.title}
                              </h4>
                              <span className="text-[11px] text-zinc-500 shrink-0">
                                {feat.category}
                              </span>
                            </div>
                            <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                              {feat.description}
                            </p>
                            <button
                              type="button"
                              disabled={isBuilding}
                              onClick={() =>
                                onRunStudioBuild({
                                  action: 'add_feature',
                                  mode: currentProject.mode,
                                  prompt: currentProject.prompt,
                                  refinement: `أضف الميزة التالية بسلاسة: ${feat.title} — ${feat.description}`,
                                  sourceCode: currentProject.html,
                                })
                              }
                              className="inline-flex items-center gap-1 text-xs font-medium text-zinc-900 dark:text-zinc-100 hover:underline disabled:opacity-40 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              أضف هذه الميزة
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="py-10 flex flex-col items-center justify-center gap-2 text-zinc-500">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span className="text-xs">جاري استخراج واقتراح الميزات...</span>
                  </div>
                )}
              </div>
            )}

            {/* VERSIONS */}
            {section === 'versions' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={isBuilding}
                    onClick={onCreateSnapshot}
                    className="py-2 px-3 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-medium inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    حفظ لقطة
                  </button>
                  <button
                    type="button"
                    disabled={isBuilding}
                    onClick={onForkProject}
                    className="py-2 px-3 rounded-lg border border-zinc-200 dark:border-[#2A2A32] text-zinc-800 dark:text-zinc-200 text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:bg-zinc-50 dark:hover:bg-[#15151A] disabled:opacity-50 cursor-pointer"
                  >
                    <CopyPlus className="w-3.5 h-3.5" />
                    نسخة مستقلة
                  </button>
                </div>

                {versions.length === 0 ? (
                  <p className="text-xs text-zinc-500 text-center py-6">
                    تُحفظ النسخ الاحتياطية تلقائياً قبل أي تحديث أو إصلاح أو إعادة بناء.
                  </p>
                ) : (
                  <div className="divide-y divide-zinc-200 dark:divide-[#1E1E24]">
                    {versions.map((v) => {
                      const diff = computeSimpleLineDiff(v.html, currentProject.html);
                      return (
                        <div key={v.id} className="py-3.5 first:pt-0 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-zinc-900 dark:text-white truncate">
                                {v.label}
                              </div>
                              <div className="text-[11px] text-zinc-500 tabular-nums mt-0.5">
                                {new Date(v.createdAt).toLocaleString('ar', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                  day: '2-digit',
                                  month: 'short',
                                })}{' '}
                                · {v.lineCount} سطر
                              </div>
                            </div>
                            <span
                              dir="ltr"
                              className="text-[11px] font-mono tabular-nums text-zinc-500 shrink-0"
                            >
                              +{diff.added} / -{diff.removed}
                            </span>
                          </div>

                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              disabled={isBuilding}
                              onClick={() => onRestoreVersion(v)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-zinc-900 dark:text-zinc-100 hover:underline disabled:opacity-40 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              استعادة
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDownloadVersion(v)}
                              className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
                            >
                              <Download className="w-3 h-3" />
                              تنزيل
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteVersion(v.id)}
                              className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-rose-500 cursor-pointer mr-auto"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
};
