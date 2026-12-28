import React, { useState } from 'react';
import { Trash2, Copy, Check, Download, RotateCcw, ArrowLeft } from 'lucide-react';
import type { RestoreManifestRecord, ToolRunHistoryItem } from '../types';
import { MarkdownView } from './MarkdownView';

interface HistoryViewProps {
  history: ToolRunHistoryItem[];
  manifests: RestoreManifestRecord[];
  onClearHistory: () => void;
  onOpenToolById: (toolId: string) => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  history,
  manifests,
  onClearHistory,
  onOpenToolById,
}) => {
  const [tab, setTab] = useState<'runs' | 'manifests'>('runs');
  const [expandedId, setExpandedId] = useState<string | null>(history[0]?.id || null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopy = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const downloadManifest = (m: RestoreManifestRecord) => {
    const blob = new Blob([JSON.stringify(m, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `restore-manifest-${new Date(m.createdAt).toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
            السجل وملفات التراجع
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            كل النتائج وملفات التراجع (Undo) محفوظة محلياً في متصفحك لخصوصيتك.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="inline-flex bg-slate-200/70 dark:bg-slate-800 rounded-lg p-1">
            <button
              type="button"
              onClick={() => setTab('runs')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium ${
                tab === 'runs'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              عمليات الأدوات ({history.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('manifests')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium ${
                tab === 'manifests'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              سجلات ترتيب الملفات ({manifests.length})
            </button>
          </div>
          {tab === 'runs' && history.length > 0 && (
            <button
              type="button"
              onClick={onClearHistory}
              className="inline-flex items-center gap-1 text-xs text-rose-600 hover:underline whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              مسح السجل
            </button>
          )}
        </div>
      </div>

      {tab === 'runs' ? (
        history.length === 0 ? (
          <div className="bg-white dark:bg-[#111923] border border-slate-200 dark:border-slate-800 rounded-xl p-12 text-center text-sm text-slate-500">
            لا توجد عمليات محفوظة بعد. شغّل أي أداة من مكتبة الـ 251 أداة لتظهر نتائجها هنا تلقائياً.
          </div>
        ) : (
          <div className="space-y-3">
            {history.map((item) => {
              const expanded = expandedId === item.id;
              return (
                <div
                  key={item.id}
                  className="bg-white dark:bg-[#111923] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setExpandedId(expanded ? null : item.id)}
                    className="w-full text-right px-5 py-4 flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  >
                    <div className="min-w-0">
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {item.categoryTitle} · {new Date(item.createdAt).toLocaleString('ar')}
                      </div>
                      <div className="font-semibold text-sm text-slate-900 dark:text-white mt-0.5">
                        {item.toolName}
                      </div>
                      <div className="text-xs text-slate-500 truncate mt-0.5">
                        {item.inputPreview}
                      </div>
                    </div>
                    <span className="text-xs text-zinc-900 dark:text-zinc-100 shrink-0">
                      {expanded ? 'إخفاء' : 'عرض'}
                    </span>
                  </button>

                  {expanded && (
                    <div className="px-5 pb-5 pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => handleCopy(item.id, item.output)}
                          className="inline-flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300 hover:text-slate-900"
                        >
                          {copiedId === item.id ? (
                            <Check className="w-3.5 h-3.5 text-teal-600" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          نسخ النتيجة
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenToolById(item.toolId)}
                          className="inline-flex items-center gap-1 text-xs text-zinc-900 dark:text-zinc-100"
                        >
                          فتح الأداة
                          <ArrowLeft className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="max-h-96 overflow-y-auto pt-2">
                        <MarkdownView content={item.output} />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : manifests.length === 0 ? (
        <div className="bg-white dark:bg-[#111923] border border-slate-200 dark:border-slate-800 rounded-xl p-12 text-center text-sm text-slate-500">
          لا توجد سجلات ترتيب محفوظة بعد. عند تنفيذ أو تصدير أي خطة ترتيب من منظّم الملفات، سيُحفظ ملف التراجع هنا.
        </div>
      ) : (
        <div className="space-y-3">
          {manifests.map((m) => (
            <div
              key={m.id}
              className="bg-white dark:bg-[#111923] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                  <RotateCcw className="w-4 h-4 text-zinc-800 dark:text-zinc-200" />
                  <span>{m.rootFolderName}</span>
                </div>
                <div className="text-xs text-slate-500 tabular-nums">
                  {m.totalFiles} ملفاً · {new Date(m.createdAt).toLocaleString('ar')} ·{' '}
                  {m.mode === 'fs_copy'
                    ? 'نسخ داخل مجلد جديد'
                    : m.mode === 'zip_export'
                    ? 'أرشيف ZIP منظم'
                    : 'خطة JSON'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => downloadManifest(m)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                تنزيل ملف التراجع
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
