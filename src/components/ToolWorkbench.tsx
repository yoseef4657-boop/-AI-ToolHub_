import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Star,
  Play,
  Square,
  Copy,
  Check,
  Download,
  Upload,
  Camera,
  X,
  FileSpreadsheet,
} from 'lucide-react';
import type { ParsedDataSummary, ToolDef, ToolRunHistoryItem } from '../types';
import { CATEGORY_MAP, TOOLS_CATALOG } from '../data/toolsCatalog';
import { parseStructuredData } from '../utils/dataParser';
import { MarkdownView } from './MarkdownView';

interface ToolWorkbenchProps {
  tool: ToolDef;
  isFavorite: boolean;
  onToggleFavorite: (toolId: string) => void;
  onBack: () => void;
  onOpenTool: (tool: ToolDef) => void;
  onSaveRun: (item: ToolRunHistoryItem) => void;
}

export const ToolWorkbench: React.FC<ToolWorkbenchProps> = ({
  tool,
  isFavorite,
  onToggleFavorite,
  onBack,
  onOpenTool,
  onSaveRun,
}) => {
  const [inputText, setInputText] = useState('');
  const [dataSummary, setDataSummary] = useState<ParsedDataSummary | null>(null);
  const [attachment, setAttachment] = useState<{
    name: string;
    mimeType: string;
    base64: string;
    previewUrl?: string;
  } | null>(null);
  const [output, setOutput] = useState('');
  const [isRunning, setIsRunning] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const dataFileInputRef = useRef<HTMLInputElement | null>(null);

  const category = CATEGORY_MAP.get(tool.categoryId);

  const relatedTools = useMemo(() => {
    return TOOLS_CATALOG.filter(
      (t) => t.categoryId === tool.categoryId && t.id !== tool.id
    ).slice(0, 4);
  }, [tool]);

  // Auto-detect CSV/JSON pasted directly into inputText when in data mode
  const liveParsed = useMemo(() => {
    if (dataSummary) return dataSummary;
    if (tool.inputMode === 'data' && inputText.trim().length > 20) {
      return parseStructuredData(inputText, 'بيانات ملصقة');
    }
    return null;
  }, [dataSummary, inputText, tool.inputMode]);

  const handleLoadDataFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const text = await file.text();
      const parsed = parseStructuredData(text, file.name);
      if (parsed) {
        setDataSummary(parsed);
      } else {
        setInputText(text.slice(0, 40_000));
      }
    } catch {
      setError('تعذّر قراءة ملف البيانات. تأكد أنه بصيغة CSV أو TXT أو JSON.');
    }
    e.target.value = '';
  };

  const handleLoadAttachment = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    if (file.size > 8 * 1024 * 1024) {
      setError('حجم الملف يتجاوز الحد المسموح (8 ميجابايت). يرجى اختيار صورة أصغر.');
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      setAttachment({
        name: file.name,
        mimeType: file.type || 'image/jpeg',
        base64,
        previewUrl: file.type.startsWith('image/') ? dataUrl : undefined,
      });
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleStop = () => {
    abortRef.current?.abort();
    setIsRunning(false);
  };

  const handleRun = async () => {
    if (isRunning) return;
    if (!inputText.trim() && !liveParsed && !attachment) {
      setError('أدخل نصاً أو الصق جدول بيانات أو أرفق صورة لتشغيل الأداة.');
      return;
    }

    setError('');
    setOutput('');
    setIsRunning(true);

    const controller = new AbortController();
    abortRef.current = controller;

    let accumulated = '';

    try {
      const res = await fetch('/api/ai/run-tool', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          toolName: tool.name,
          systemPrompt: tool.systemPrompt,
          userInput: inputText,
          dataSummary: liveParsed ? liveParsed.rawTextForAi : undefined,
          outputFormat: tool.outputFormat,
          attachment: attachment
            ? { mimeType: attachment.mimeType, data: attachment.base64 }
            : undefined,
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'تعذّر تشغيل الأداة حالياً.');
      }

      const reader = res.body?.getReader();
      if (!reader) throw new Error('لم يصل بث الاستجابة من الخادم.');

      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const parts = buffer.split('\n\n');
        buffer = parts.pop() || '';

        for (const chunk of parts) {
          const line = chunk.trim();
          if (!line.startsWith('data:')) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) continue;
          try {
            const payload = JSON.parse(jsonStr);
            if (payload.error) {
              throw new Error(payload.error);
            }
            if (payload.delta) {
              accumulated += payload.delta;
              setOutput(accumulated);
            }
          } catch (innerErr) {
            if (innerErr instanceof Error && !innerErr.message.includes('JSON')) {
              throw innerErr;
            }
          }
        }
      }

      if (accumulated.trim()) {
        onSaveRun({
          id: `${tool.id}-${Date.now()}`,
          toolId: tool.id,
          toolName: tool.name,
          categoryTitle: category?.shortTitle ?? '',
          inputPreview:
            inputText.trim().slice(0, 120) ||
            liveParsed?.fileName ||
            attachment?.name ||
            'مهمة',
          output: accumulated,
          createdAt: Date.now(),
        });
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setError(err instanceof Error ? err.message : 'حدث خطأ أثناء التنفيذ.');
      }
    } finally {
      setIsRunning(false);
      abortRef.current = null;
    }
  };

  const handleCopy = async () => {
    if (!output) return;
    await navigator.clipboard.writeText(output);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    if (!output) return;
    const ext =
      tool.outputFormat === 'json' ? 'json' : tool.outputFormat === 'code' ? 'txt' : 'md';
    const blob = new Blob([output], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `madar-tool-${tool.index}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              <ArrowRight className="w-3.5 h-3.5" />
              العودة للمكتبة
            </button>
            <span aria-hidden="true">/</span>
            <span>{category?.title}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">#{String(tool.index).padStart(3, '0')}</span>
          </div>
          <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
            {tool.name}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">{tool.description}</p>
        </div>

        <button
          type="button"
          onClick={() => onToggleFavorite(tool.id)}
          className={`self-start sm:self-center inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
            isFavorite
              ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-300'
              : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
          }`}
        >
          <Star className={`w-4 h-4 ${isFavorite ? 'fill-current' : ''}`} />
          {isFavorite ? 'في المفضلة' : 'حفظ بالمفضلة'}
        </button>
      </div>

      {/* Main Split Workbench */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Input Panel */}
        <section className="lg:col-span-5 glass-panel rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-white">
              المدخلات والملفات
            </h2>
            <button
              type="button"
              onClick={() => {
                setInputText(tool.exampleInput);
                setDataSummary(null);
              }}
              className="text-xs font-medium text-zinc-900 dark:text-zinc-100 hover:underline whitespace-nowrap"
            >
              تعبئة مثال جاهز
            </button>
          </div>

          <textarea
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            rows={7}
            dir={tool.inputMode === 'code' ? 'ltr' : 'auto'}
            placeholder={tool.placeholder}
            className={`w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 p-3.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-zinc-400/50 resize-y ${
              tool.inputMode === 'code' ? 'font-mono text-xs text-left' : ''
            }`}
          />

          {/* File / Data / Camera Attachment Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={dataFileInputRef}
              type="file"
              accept=".csv,.tsv,.json,.txt"
              onChange={handleLoadDataFile}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => dataFileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              رفع CSV / JSON
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,application/pdf"
              onChange={handleLoadAttachment}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              إرفاق صورة أو PDF
            </button>

            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleLoadAttachment}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              <Camera className="w-3.5 h-3.5" />
              تصوير بالكاميرا
            </button>
          </div>

          {/* Attached File Preview */}
          {attachment && (
            <div className="flex items-center justify-between gap-3 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40">
              <div className="flex items-center gap-2.5 min-w-0">
                {attachment.previewUrl ? (
                  <img
                    src={attachment.previewUrl}
                    alt={attachment.name}
                    className="w-10 h-10 rounded object-cover shrink-0"
                  />
                ) : (
                  <div className="w-10 h-10 rounded bg-slate-200 dark:bg-slate-700 flex items-center justify-center text-xs font-mono shrink-0">
                    PDF
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-800 dark:text-slate-100 truncate">
                    {attachment.name}
                  </div>
                  <div className="text-[11px] text-slate-500">مرفق جاهز للتحليل</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAttachment(null)}
                aria-label="إزالة المرفق"
                className="p-1 text-slate-400 hover:text-rose-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Parsed Table Quick Summary */}
          {liveParsed && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50 p-3 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-800 dark:text-slate-100 truncate">
                  {liveParsed.fileName}
                </span>
                {dataSummary && (
                  <button
                    type="button"
                    onClick={() => setDataSummary(null)}
                    className="text-slate-400 hover:text-rose-600"
                  >
                    إزالة
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                <span>{liveParsed.rowCount} صف</span>
                <span>·</span>
                <span>{liveParsed.columnCount} أعمدة</span>
                <span>·</span>
                <span>{liveParsed.missingCellsTotal} خلايا فارغة</span>
              </div>
              {liveParsed.numericStats.length > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                  {liveParsed.numericStats.slice(0, 3).map((stat) => (
                    <div key={stat.column} className="text-xs">
                      <div className="flex items-center justify-between text-slate-700 dark:text-slate-300 tabular-nums">
                        <span className="font-medium">{stat.column}</span>
                        <span>متوسط: {stat.avg.toFixed(1)}</span>
                      </div>
                      <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden mt-1">
                        <div
                          className="h-full bg-zinc-900 dark:bg-zinc-100"
                          style={{
                            width: `${
                              stat.max > stat.min
                                ? Math.max(8, Math.min(100, ((stat.avg - stat.min) / (stat.max - stat.min)) * 100))
                                : 50
                            }%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-lg px-3 py-2.5">
              {error}
            </div>
          )}

          {/* Execute Button */}
          <div className="flex items-center gap-2 pt-1">
            {isRunning ? (
              <button
                type="button"
                onClick={handleStop}
                className="flex-1 py-2.5 px-4 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-medium flex items-center justify-center gap-2"
              >
                <Square className="w-4 h-4 fill-current" />
                إيقاف التوليد
              </button>
            ) : (
              <button
                type="button"
                onClick={handleRun}
                className="btn-future-primary flex-1 py-2.5 px-4 rounded-xl text-sm font-medium flex items-center justify-center gap-2 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                تنفيذ الأداة الآن
              </button>
            )}
          </div>
        </section>

        {/* Output Panel */}
        <section className="lg:col-span-7 glass-panel rounded-2xl flex flex-col min-h-[420px]">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-white">
              النتيجة
            </h2>
            {output && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-teal-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'تم النسخ' : 'نسخ'}
                </button>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Download className="w-3.5 h-3.5" />
                  تنزيل
                </button>
              </div>
            )}
          </div>

          <div className="p-5 flex-1 overflow-auto">
            {!output && !isRunning && (
              <div className="h-full min-h-[280px] flex flex-col items-center justify-center text-center text-slate-400 dark:text-slate-500 px-6">
                <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
                  جاهز للتنفيذ
                </p>
                <p className="text-xs mt-1.5 max-w-sm leading-relaxed">
                  أدخل بياناتك أو اضغط «تعبئة مثال جاهز» ثم «تنفيذ الأداة الآن» لعرض التحليل المباشر هنا.
                </p>
              </div>
            )}

            {isRunning && !output && (
              <div className="space-y-3 py-4">
                <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded w-1/3 animate-pulse" />
                <div className="h-3.5 bg-slate-100 dark:bg-slate-800/70 rounded w-full animate-pulse" />
                <div className="h-3.5 bg-slate-100 dark:bg-slate-800/70 rounded w-5/6 animate-pulse" />
                <div className="h-3.5 bg-slate-100 dark:bg-slate-800/70 rounded w-2/3 animate-pulse" />
              </div>
            )}

            {output && <MarkdownView content={output} />}
          </div>
        </section>
      </div>

      {/* Related tools in same category */}
      <section className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
        <h3 className="text-sm font-display font-semibold text-slate-800 dark:text-slate-200">
          أدوات أخرى في {category?.shortTitle}
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {relatedTools.map((rel) => (
            <button
              key={rel.id}
              type="button"
              onClick={() => {
                setInputText('');
                setDataSummary(null);
                setAttachment(null);
                setOutput('');
                setError('');
                onOpenTool(rel);
              }}
              className="text-right p-3.5 rounded-lg bg-white dark:bg-[#111923] border border-slate-200 dark:border-slate-800 hover:border-zinc-400 dark:hover:border-zinc-500 transition-colors"
            >
              <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                #{String(rel.index).padStart(3, '0')}
              </div>
              <div className="text-xs font-medium text-slate-900 dark:text-slate-100 mt-1">
                {rel.name}
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
};
