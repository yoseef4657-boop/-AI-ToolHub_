import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Sparkles,
  Upload,
  Download,
  RotateCw,
  FlipHorizontal2,
  Send,
  Loader2,
  SlidersHorizontal,
  Wand2,
  RefreshCcw,
  AlertCircle,
} from 'lucide-react';
import { compressImageFile } from '../lib/imageCompress';

export interface StudioResultImage {
  dataUrl: string;
  title: string;
  caption: string;
  aspectRatio: '1:1' | '16:9' | '9:16';
  engine?: 'raster' | 'vector';
}

interface ChatImageStudioModalProps {
  open: boolean;
  initialImageUrl?: string | null;
  initialTitle?: string;
  onClose: () => void;
  onSendToChat: (result: StudioResultImage) => void;
}

type StudioStyleId =
  | 'auto'
  | 'realistic'
  | 'anime'
  | 'sakura'
  | 'cyberpunk'
  | 'studio3d'
  | 'logo'
  | 'poster'
  | 'sketch';

const STYLE_OPTIONS: Array<{ id: StudioStyleId; label: string }> = [
  { id: 'auto', label: 'تلقائي' },
  { id: 'realistic', label: 'واقعي سينمائي' },
  { id: 'anime', label: 'أنمي' },
  { id: 'sakura', label: 'ساكورا' },
  { id: 'studio3d', label: 'رندر 3D' },
  { id: 'cyberpunk', label: 'نيون' },
  { id: 'logo', label: 'شعار' },
  { id: 'poster', label: 'بوستر' },
  { id: 'sketch', label: 'رسم رقمي' },
];

const ASPECT_LIST: Array<{ id: '1:1' | '16:9' | '9:16' | '4:3' | '3:4'; label: string }> = [
  { id: '1:1', label: '1:1' },
  { id: '16:9', label: '16:9' },
  { id: '9:16', label: '9:16' },
  { id: '4:3', label: '4:3' },
  { id: '3:4', label: '3:4' },
];

const QUICK_EDIT_PROMPTS = [
  'غيّر الخلفية لغروب سينمائي مع إضاءة دافئة',
  'حوّلها لأسلوب أنمي ساكورا مع بتلات متطايرة',
  'ارفع الإضاءة والحدة والتفاصيل بشكل احترافي',
  'اجعلها ثلاثية الأبعاد (3D) بإضاءة استوديو',
  'أزل الخلفية واجعلها بيضاء نظيفة',
  'أضف أجواء ليلية ومطر وأضواء نيون',
];

const QUICK_CREATE_PROMPTS = [
  'محارب ساموراي تحت شجرة ساكورا وقت الغروب',
  'سيارة رياضية فاخرة في شارع ممطر ليلاً',
  'شعار عصري بسيط بالأسود والأبيض لعلامة تقنية',
  'مدينة عربية مستقبلية بإضاءة ذهبية هادئة',
];

function dataUrlToBase64Parts(dataUrl: string): { data: string; mimeType: string } | null {
  const m = dataUrl.match(/^data:([^;]+);base64,(.+)$/s);
  if (!m) return null;
  return { mimeType: m[1], data: m[2] };
}

async function normalizeImageToPngParts(
  url: string
): Promise<{ data: string; mimeType: string } | null> {
  const direct = dataUrlToBase64Parts(url);
  if (direct && !direct.mimeType.includes('svg')) return direct;

  // Rasterize SVG/data URLs cleanly to PNG before sending to AI editor
  const img = new Image();
  img.crossOrigin = 'anonymous';
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('image load failed'));
    img.src = url;
  });
  const w = Math.min(1024, Math.max(256, img.naturalWidth || 800));
  const h = Math.min(1024, Math.max(256, img.naturalHeight || 800));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, w, h);
  return dataUrlToBase64Parts(canvas.toDataURL('image/png'));
}

export const ChatImageStudioModal: React.FC<ChatImageStudioModalProps> = ({
  open,
  initialImageUrl,
  initialTitle,
  onClose,
  onSendToChat,
}) => {
  const [tab, setTab] = useState<'ai' | 'manual'>('ai');
  const [prompt, setPrompt] = useState('');
  const [style, setStyle] = useState<StudioStyleId>('auto');
  const [aspectRatio, setAspectRatio] = useState<'1:1' | '16:9' | '9:16' | '4:3' | '3:4'>('1:1');

  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [resultTitle, setResultTitle] = useState<string>('');
  const [resultCaption, setResultCaption] = useState<string>('');
  const [resultAspect, setResultAspect] = useState<'1:1' | '16:9' | '9:16'>('1:1');
  const [resultEngine, setResultEngine] = useState<'raster' | 'vector' | undefined>(undefined);
  const [fallbackNote, setFallbackNote] = useState<string | null>(null);
  const [showBefore, setShowBefore] = useState(false);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Instant browser canvas editor controls
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [saturate, setSaturate] = useState(100);
  const [sepia, setSepia] = useState(0);
  const [rotation, setRotation] = useState(0);
  const [flipX, setFlipX] = useState(false);
  const [overlayText, setOverlayText] = useState('');
  const [overlayColor, setOverlayColor] = useState('#ffffff');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setSourceUrl(initialImageUrl || null);
    setResultUrl(initialImageUrl || null);
    setResultTitle(initialTitle || '');
    setResultCaption('');
    setFallbackNote(null);
    setErrorMsg(null);
    setShowBefore(false);
    setBrightness(100);
    setContrast(100);
    setSaturate(100);
    setSepia(0);
    setRotation(0);
    setFlipX(false);
    setOverlayText('');
  }, [open, initialImageUrl, initialTitle]);

  const activeDisplayUrl = showBefore && sourceUrl ? sourceUrl : resultUrl || sourceUrl;

  // Render live HTML5 canvas preview when inside Manual Editor tab
  useEffect(() => {
    if (!open || tab !== 'manual' || !activeDisplayUrl) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cancelled) return;
      const isSwapped = rotation % 180 !== 0;
      const srcW = Math.min(1280, Math.max(256, img.naturalWidth || 800));
      const srcH = Math.min(1280, Math.max(256, img.naturalHeight || 800));
      canvas.width = isSwapped ? srcH : srcW;
      canvas.height = isSwapped ? srcW : srcH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate((rotation * Math.PI) / 180);
      ctx.scale(flipX ? -1 : 1, 1);
      ctx.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturate}%) sepia(${sepia}%)`;
      ctx.drawImage(img, -srcW / 2, -srcH / 2, srcW, srcH);
      ctx.restore();

      if (overlayText.trim()) {
        ctx.save();
        ctx.font = `700 ${Math.max(22, Math.round(canvas.width * 0.055))}px "IBM Plex Sans Arabic", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(0,0,0,0.65)';
        ctx.strokeText(overlayText.trim(), canvas.width / 2, canvas.height - 24);
        ctx.fillStyle = overlayColor;
        ctx.fillText(overlayText.trim(), canvas.width / 2, canvas.height - 24);
        ctx.restore();
      }
    };
    img.src = activeDisplayUrl;
    return () => {
      cancelled = true;
    };
  }, [open, tab, activeDisplayUrl, brightness, contrast, saturate, sepia, rotation, flipX, overlayText, overlayColor]);

  if (!open) return null;

  const handleUploadSource = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    try {
      const compressed = await compressImageFile(file);
      setSourceUrl(compressed.dataUrl);
      setResultUrl(compressed.dataUrl);
      setResultTitle(file.name.replace(/\.[^.]+$/, '') || 'صورة مرفوعة');
      setShowBefore(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذّر قراءة الصورة.');
    }
  };

  const handleGenerateOrEdit = async (overridePrompt?: string) => {
    const clean = (overridePrompt ?? prompt).trim();
    if (!clean) {
      setErrorMsg('اكتب وصف الصورة أو التعديل المطلوب أولاً.');
      return;
    }
    if (overridePrompt) setPrompt(overridePrompt);
    setLoading(true);
    setErrorMsg(null);
    setFallbackNote(null);

    try {
      let sourceImage: { data: string; mimeType: string } | undefined;
      if (sourceUrl) {
        const normalized = await normalizeImageToPngParts(sourceUrl);
        if (normalized) sourceImage = normalized;
      }

      const resp = await fetch('/api/ai/image-studio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: clean,
          style,
          aspectRatio,
          sourceImage,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'تعذّر تنفيذ العملية.');

      setResultUrl(data.dataUrl);
      setResultTitle(data.title || clean.slice(0, 42));
      setResultCaption(data.caption || '');
      setResultAspect(data.aspectRatio || '1:1');
      setResultEngine(data.engine);
      setFallbackNote(data.fallbackNote || null);
      setShowBefore(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'حدث خطأ أثناء معالجة الصورة.');
    } finally {
      setLoading(false);
    }
  };

  const getExportDataUrl = (): string | null => {
    if (tab === 'manual' && canvasRef.current && activeDisplayUrl) {
      return canvasRef.current.toDataURL('image/png');
    }
    return resultUrl || sourceUrl;
  };

  const handleDownload = (format: 'png' | 'jpg') => {
    const src = getExportDataUrl();
    if (!src) return;

    const fname = `${(resultTitle || 'addcat-image').replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 36)}.${format}`;
    if (format === 'png' && src.startsWith('data:image/png')) {
      const a = document.createElement('a');
      a.href = src;
      a.download = fname;
      a.click();
      return;
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = Math.max(512, img.naturalWidth || 1024);
      c.height = Math.max(512, img.naturalHeight || 1024);
      const ctx = c.getContext('2d');
      if (!ctx) return;
      if (format === 'jpg') {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, c.width, c.height);
      }
      ctx.drawImage(img, 0, 0, c.width, c.height);
      const a = document.createElement('a');
      a.href = c.toDataURL(format === 'jpg' ? 'image/jpeg' : 'image/png', 0.92);
      a.download = fname;
      a.click();
    };
    img.src = src;
  };

  const handleUseEditedAsSource = () => {
    const out = getExportDataUrl();
    if (!out) return;
    setSourceUrl(out);
    setResultUrl(out);
    setTab('ai');
    setShowBefore(false);
  };

  const handlePushToChat = () => {
    const out = getExportDataUrl();
    if (!out) return;
    onSendToChat({
      dataUrl: out,
      title: resultTitle || prompt.slice(0, 42) || 'تصميم Add كات اي اي',
      caption: resultCaption || (sourceUrl ? 'تم تعديل الصورة عبر استوديو الصور.' : 'تم إنشاء الصورة عبر استوديو الصور.'),
      aspectRatio: resultAspect,
      engine: resultEngine,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl max-h-[92vh] rounded-2xl border border-zinc-300 dark:border-[#2C2C34] bg-white dark:bg-[#111115] overflow-hidden flex flex-col shadow-2xl"
      >
        {/* Top Bar */}
        <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-[#24242C] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Wand2 className="w-4 h-4 text-zinc-900 dark:text-zinc-100 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-display font-bold text-zinc-900 dark:text-white truncate">
                استوديو صناعة وتعديل الصور (مرتبط بمفتاح الشات)
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border border-zinc-200 dark:border-[#2B2B34] p-0.5 bg-zinc-100 dark:bg-[#1A1A22]">
              <button
                type="button"
                onClick={() => setTab('ai')}
                className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                  tab === 'ai'
                    ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                توليد وتعديل AI
              </button>
              <button
                type="button"
                onClick={() => setTab('manual')}
                disabled={!activeDisplayUrl}
                className={`inline-flex items-center gap-1 px-3 py-1 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-40 ${
                  tab === 'manual'
                    ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                <SlidersHorizontal className="w-3 h-3" />
                محرّر يدوي
              </button>
            </div>
            <a
              href="/add-cat-image-studio.zip"
              download="add-cat-image-studio.zip"
              title="تحميل الأداة المستقلة للتشغيل على Termux"
              className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-[#2B2B34] text-[11px] font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-[#1E1E26] whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              تحميل الأداة
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق"
              className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 min-h-0">
          {/* Preview Column */}
          <div className="lg:col-span-7 p-4 sm:p-5 bg-zinc-50 dark:bg-[#0B0B0E] flex flex-col gap-3 items-center justify-center border-b lg:border-b-0 lg:border-l border-zinc-200 dark:border-[#22222A]">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                void handleUploadSource(e.target.files?.[0]);
                e.currentTarget.value = '';
              }}
            />

            <div className="w-full min-h-[280px] sm:min-h-[380px] rounded-xl border border-zinc-200 dark:border-[#26262E] bg-white dark:bg-[#131318] flex items-center justify-center p-3 overflow-hidden relative">
              {tab === 'manual' && activeDisplayUrl ? (
                <canvas
                  ref={canvasRef}
                  className="max-h-[420px] max-w-full rounded-lg object-contain block"
                />
              ) : activeDisplayUrl ? (
                <img
                  src={activeDisplayUrl}
                  alt={resultTitle || 'معاينة الصورة'}
                  className="max-h-[420px] max-w-full rounded-lg object-contain block"
                />
              ) : (
                <div className="text-center space-y-2.5 p-6">
                  <Sparkles className="w-8 h-8 mx-auto text-zinc-400" />
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    اكتب وصفاً باليمين لصناعة صورة جديدة، أو ارفع صورة لتعديلها فوراً.
                  </p>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-zinc-300 dark:border-[#32323B] text-zinc-800 dark:text-zinc-200 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    رفع صورة للتعديل
                  </button>
                </div>
              )}

              {loading && (
                <div className="absolute inset-0 bg-black/55 flex flex-col items-center justify-center gap-2 text-white text-xs font-medium">
                  <Loader2 className="w-6 h-6 animate-spin" />
                  <span>{sourceUrl ? 'جارٍ تعديل الصورة بالذكاء الاصطناعي...' : 'جارٍ توليد الصورة...'}</span>
                </div>
              )}
            </div>

            {/* Bottom Preview Actions */}
            <div className="w-full flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-zinc-300 dark:border-[#303038] bg-white dark:bg-[#16161C] text-zinc-800 dark:text-zinc-200 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {sourceUrl ? 'تغيير الصورة' : 'رفع صورة'}
                </button>
                {sourceUrl && resultUrl && sourceUrl !== resultUrl && (
                  <button
                    type="button"
                    onClick={() => setShowBefore((v) => !v)}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium border border-zinc-300 dark:border-[#303038] bg-white dark:bg-[#16161C] text-zinc-800 dark:text-zinc-200 cursor-pointer"
                  >
                    {showBefore ? 'عرض بعد التعديل' : 'عرض الأصل (قبل)'}
                  </button>
                )}
                {sourceUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setSourceUrl(null);
                      setShowBefore(false);
                    }}
                    className="px-2.5 py-1.5 rounded-lg text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
                  >
                    مسح المصدر
                  </button>
                )}
              </div>

              {activeDisplayUrl && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => handleDownload('png')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-zinc-300 dark:border-[#303038] bg-white dark:bg-[#16161C] text-zinc-800 dark:text-zinc-200 cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    PNG
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownload('jpg')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-zinc-300 dark:border-[#303038] bg-white dark:bg-[#16161C] text-zinc-800 dark:text-zinc-200 cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    JPG
                  </button>
                  <button
                    type="button"
                    onClick={handlePushToChat}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:opacity-90 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    إرسال للشات
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Controls Column */}
          <div className="lg:col-span-5 p-4 sm:p-5 space-y-4">
            {errorMsg && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {fallbackNote && (
              <div className="rounded-xl border border-zinc-300 dark:border-[#30303A] bg-zinc-100 dark:bg-[#18181F] px-3 py-2 text-[11px] text-zinc-600 dark:text-zinc-300 leading-relaxed">
                {fallbackNote}
              </div>
            )}

            {tab === 'ai' ? (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-zinc-900 dark:text-white block">
                    {sourceUrl ? 'ماذا تريد أن تعدّل في الصورة؟' : 'صف الصورة التي تريد إنشاءها:'}
                  </label>
                  <textarea
                    rows={3}
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder={
                      sourceUrl
                        ? 'مثال: غيّر الخلفية لغروب سينمائي وأضف بتلات ساكورا...'
                        : 'مثال: محارب أنمي يقف على جبل وقت الغروب بألوان ساكورا...'
                    }
                    className="w-full px-3 py-2.5 rounded-xl text-xs bg-zinc-50 dark:bg-[#18181F] border border-zinc-200 dark:border-[#2C2C36] text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-500 resize-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-zinc-500">الأسلوب الفني</div>
                  <div className="flex flex-wrap gap-1.5">
                    {STYLE_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setStyle(opt.id)}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium border cursor-pointer transition-colors ${
                          style === opt.id
                            ? 'border-zinc-900 dark:border-zinc-100 bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                            : 'border-zinc-200 dark:border-[#2A2A34] text-zinc-600 dark:text-zinc-400'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-zinc-500">المقاس</div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {ASPECT_LIST.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setAspectRatio(opt.id)}
                        className={`py-1.5 rounded-lg text-[11px] font-mono border cursor-pointer ${
                          aspectRatio === opt.id
                            ? 'border-zinc-900 dark:border-zinc-100 bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                            : 'border-zinc-200 dark:border-[#2A2A34] text-zinc-600 dark:text-zinc-400'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void handleGenerateOrEdit()}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>جارٍ التنفيذ...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" />
                      <span>{sourceUrl ? 'تنفيذ التعديل بالذكاء الاصطناعي' : 'توليد الصورة الآن'}</span>
                    </>
                  )}
                </button>

                <div className="space-y-1.5 pt-2 border-t border-zinc-200 dark:border-[#22222A]">
                  <div className="text-[11px] text-zinc-500">
                    {sourceUrl ? 'تعديلات ذكية سريعة:' : 'أفكار جاهزة للتجربة:'}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(sourceUrl ? QUICK_EDIT_PROMPTS : QUICK_CREATE_PROMPTS).map((ex) => (
                      <button
                        key={ex}
                        type="button"
                        disabled={loading}
                        onClick={() => void handleGenerateOrEdit(ex)}
                        className="px-2.5 py-1.5 rounded-lg text-[11px] border border-zinc-200 dark:border-[#2A2A34] bg-zinc-50 dark:bg-[#17171D] text-zinc-700 dark:text-zinc-300 hover:border-zinc-400 dark:hover:border-zinc-500 cursor-pointer disabled:opacity-50"
                      >
                        {ex}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-zinc-900 dark:text-white">ضبط الصورة يدوياً</span>
                  <button
                    type="button"
                    onClick={() => {
                      setBrightness(100);
                      setContrast(100);
                      setSaturate(100);
                      setSepia(0);
                      setRotation(0);
                      setFlipX(false);
                      setOverlayText('');
                    }}
                    className="inline-flex items-center gap-1 text-[11px] text-zinc-500 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
                  >
                    <RefreshCcw className="w-3 h-3" />
                    تصفير
                  </button>
                </div>

                {[
                  ['السطوع', brightness, setBrightness, 40, 180],
                  ['التباين', contrast, setContrast, 40, 180],
                  ['تشبّع الألوان', saturate, setSaturate, 0, 220],
                  ['دفء لوني', sepia, setSepia, 0, 100],
                ].map(([label, val, setter, min, max]) => (
                  <label key={String(label)} className="block space-y-1">
                    <div className="flex justify-between text-zinc-500">
                      <span>{label as string}</span>
                      <span className="font-mono tabular-nums">{val as number}%</span>
                    </div>
                    <input
                      type="range"
                      min={min as number}
                      max={max as number}
                      value={val as number}
                      onChange={(e) => (setter as (n: number) => void)(Number(e.target.value))}
                      className="w-full accent-zinc-900 dark:accent-zinc-100 cursor-pointer"
                    />
                  </label>
                ))}

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setRotation((r) => (r + 90) % 360)}
                    className="inline-flex items-center justify-center gap-1.5 py-2 rounded-lg border border-zinc-300 dark:border-[#303038] text-zinc-800 dark:text-zinc-200 cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    تدوير 90°
                  </button>
                  <button
                    type="button"
                    onClick={() => setFlipX((v) => !v)}
                    className="inline-flex items-center justify-center gap-1.5 py-2 rounded-lg border border-zinc-300 dark:border-[#303038] text-zinc-800 dark:text-zinc-200 cursor-pointer"
                  >
                    <FlipHorizontal2 className="w-3.5 h-3.5" />
                    عكس أفقي
                  </button>
                </div>

                <div className="space-y-1.5 pt-2 border-t border-zinc-200 dark:border-[#22222A]">
                  <label className="text-[11px] font-medium text-zinc-500 block">
                    إضافة نص على الصورة
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={overlayText}
                      onChange={(e) => setOverlayText(e.target.value)}
                      placeholder="اكتب عبارة تظهر أسفل الصورة..."
                      className="flex-1 px-3 py-2 rounded-lg text-xs bg-zinc-50 dark:bg-[#18181F] border border-zinc-200 dark:border-[#2C2C36] text-zinc-900 dark:text-zinc-100"
                    />
                    <input
                      type="color"
                      value={overlayColor}
                      onChange={(e) => setOverlayColor(e.target.value)}
                      aria-label="لون النص"
                      className="w-9 h-9 rounded-lg border border-zinc-300 dark:border-[#32323B] cursor-pointer bg-transparent"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleUseEditedAsSource}
                  className="w-full py-2.5 rounded-xl text-xs font-semibold bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:opacity-90 cursor-pointer"
                >
                  اعتماد التعديل اليدوي ثم المتابعة بـ AI
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
