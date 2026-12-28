import React, { useRef, useState } from 'react';
import {
  Camera,
  Upload,
  Sparkles,
  Download,
  Trash2,
  FolderOutput,
  X,
  FileText,
  CheckCircle2,
} from 'lucide-react';
import JSZip from 'jszip';
import type { ScannedFileItem } from '../types';
import { formatBytes } from '../utils/dataParser';

interface ScannerViewProps {
  onSendToOrganizer?: (items: ScannedFileItem[]) => void;
}

export const ScannerView: React.FC<ScannerViewProps> = ({ onSendToOrganizer }) => {
  const [items, setItems] = useState<ScannedFileItem[]>([]);
  const [isScanningAll, setIsScanningAll] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [globalError, setGlobalError] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mobileCameraRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const addFiles = (fileList: FileList | File[]) => {
    setGlobalError('');
    const files = Array.from(fileList);
    files.forEach((file) => {
      if (file.size > 10 * 1024 * 1024) {
        setGlobalError(`الملف "${file.name}" يتجاوز 10 ميجابايت وتم تخطيه.`);
        return;
      }
      if (!file.type.startsWith('image/') && file.type !== 'application/pdf') {
        setGlobalError(`الصيغة غير مدعومة للملف "${file.name}". استخدم صوراً أو PDF.`);
        return;
      }

      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || '');
        const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
        const newItem: ScannedFileItem = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          originalName: file.name,
          mimeType: file.type || 'image/jpeg',
          size: file.size,
          previewUrl: file.type.startsWith('image/') ? dataUrl : undefined,
          base64,
          status: 'pending',
        };
        setItems((prev) => [newItem, ...prev]);
        setSelectedId((prev) => prev || newItem.id);
      };
      reader.readAsDataURL(file);
    });
  };

  const openLiveCamera = async () => {
    setCameraError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch {
      // Fallback to native file camera picker
      mobileCameraRef.current?.click();
      setCameraError('تعذّر فتح الكاميرا المباشرة في المتصفح؛ تم تحويلك لالتقاط صورة مباشرة.');
    }
  };

  const closeLiveCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraOpen(false);
  };

  const captureFromVideo = () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    const base64 = dataUrl.split(',')[1];
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const newItem: ScannedFileItem = {
      id: `cam-${Date.now()}`,
      originalName: `scan_${stamp}.jpg`,
      mimeType: 'image/jpeg',
      size: Math.round((base64.length * 3) / 4),
      previewUrl: dataUrl,
      base64,
      status: 'pending',
    };
    setItems((prev) => [newItem, ...prev]);
    setSelectedId(newItem.id);
    closeLiveCamera();
  };

  const scanOne = async (item: ScannedFileItem) => {
    setItems((prev) =>
      prev.map((x) => (x.id === item.id ? { ...x, status: 'scanning', errorMessage: undefined } : x))
    );
    try {
      const res = await fetch('/api/ai/scan-file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: item.originalName,
          mimeType: item.mimeType,
          data: item.base64,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'تعذّر تحليل الصورة.');
      }
      setItems((prev) =>
        prev.map((x) => (x.id === item.id ? { ...x, status: 'done', result: data.result } : x))
      );
    } catch (err) {
      setItems((prev) =>
        prev.map((x) =>
          x.id === item.id
            ? {
                ...x,
                status: 'error',
                errorMessage: err instanceof Error ? err.message : 'فشل التحليل',
              }
            : x
        )
      );
    }
  };

  const scanAllPending = async () => {
    const targets = items.filter((i) => i.status === 'pending' || i.status === 'error');
    if (targets.length === 0) return;
    setIsScanningAll(true);
    for (const item of targets) {
      await scanOne(item);
    }
    setIsScanningAll(false);
  };

  const updateItemResult = (
    id: string,
    field: 'suggestedName' | 'targetFolder',
    value: string
  ) => {
    setItems((prev) =>
      prev.map((x) =>
        x.id === id && x.result ? { ...x, result: { ...x.result, [field]: value } } : x
      )
    );
  };

  const removeItem = (id: string) => {
    setItems((prev) => prev.filter((x) => x.id !== id));
    if (selectedId === id) setSelectedId(null);
  };

  const exportCsvIndex = () => {
    const doneItems = items.filter((i) => i.result);
    if (doneItems.length === 0) return;
    const header = [
      'الاسم الأصلي',
      'نوع المستند',
      'الاسم المقترح',
      'المجلد المقترح',
      'التاريخ',
      'المبلغ',
      'الملخص',
    ];
    const escape = (s: string) => `"${(s || '').replace(/"/g, '""')}"`;
    const rows = doneItems.map((i) =>
      [
        i.originalName,
        i.result!.docType,
        i.result!.suggestedName,
        i.result!.targetFolder,
        i.result!.dateDetected,
        i.result!.amountDetected,
        i.result!.summary,
      ]
        .map(escape)
        .join(',')
    );
    const csv = '\uFEFF' + [header.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `madar-scanned-index-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadOrganizedZip = async () => {
    const doneItems = items.filter((i) => i.result);
    if (doneItems.length === 0) return;
    const zip = new JSZip();
    const manifest: Array<{ original: string; destination: string; docType: string }> = [];

    doneItems.forEach((item) => {
      const folder = item
        .result!.targetFolder.split(/[\\/]+/)
        .map((s) => s.replace(/[<>:"|?*\x00-\x1f]/g, '').replace(/\.\./g, '').trim())
        .filter(Boolean)
        .join('/');
      const name = item
        .result!.suggestedName.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
        .replace(/\.\./g, '')
        .trim();
      const destPath = folder ? `${folder}/${name}` : name;
      zip.file(destPath, item.base64, { base64: true });
      manifest.push({
        original: item.originalName,
        destination: destPath,
        docType: item.result!.docType,
      });
    });

    zip.file(
      'فهرس_التصنيف.json',
      JSON.stringify({ createdAt: new Date().toISOString(), items: manifest }, null, 2)
    );

    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `مدار_ملفات_مصنفة_${new Date().toISOString().slice(0, 10)}.zip`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const selectedItem = items.find((i) => i.id === selectedId) || items[0] || null;
  const doneCount = items.filter((i) => i.status === 'done').length;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
            تصوير وتصنيف الملفات بالكاميرا
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            صوّر الفواتير والعقود والأوراق أو ارفع صورك، ليقرأها الذكاء الاصطناعي ويقترح اسماً ومجلداً منظماً ثم يصدرها كـ ZIP آمن دون لمس الأصل.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={mobileCameraRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(e) => e.target.files && addFiles(e.target.files)}
            className="hidden"
          />
          <button
            type="button"
            onClick={openLiveCamera}
            className="btn-future-primary inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap cursor-pointer"
          >
            <Camera className="w-4 h-4" />
            التقاط صورة بالكاميرا
          </button>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,application/pdf"
            onChange={(e) => e.target.files && addFiles(e.target.files)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium transition-colors whitespace-nowrap"
          >
            <Upload className="w-4 h-4" />
            رفع صور أو PDF
          </button>
        </div>
      </div>

      {(globalError || cameraError) && (
        <div className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg px-4 py-2.5">
          {globalError || cameraError}
        </div>
      )}

      {/* Action Toolbar when items exist */}
      {items.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#111923] border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3">
          <div className="text-xs text-slate-600 dark:text-slate-400 tabular-nums">
            إجمالي الملفات: <strong className="text-slate-900 dark:text-white">{items.length}</strong>
            <span className="mx-2">·</span>
            مُصنّفة: <strong className="text-zinc-900 dark:text-zinc-100">{doneCount}</strong>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isScanningAll || items.every((i) => i.status === 'done')}
              onClick={scanAllPending}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-900 dark:bg-zinc-100 disabled:opacity-50 text-white dark:text-zinc-950 text-xs font-medium"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {isScanningAll ? 'جاري التحليل...' : 'تحليل وتصنيف الكل'}
            </button>

            {doneCount > 0 && (
              <>
                <button
                  type="button"
                  onClick={exportCsvIndex}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <Download className="w-3.5 h-3.5" />
                  تصدير فهرس CSV
                </button>
                <button
                  type="button"
                  onClick={downloadOrganizedZip}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium"
                >
                  <FolderOutput className="w-3.5 h-3.5" />
                  تنزيل كمجلد ZIP منظم
                </button>
                {onSendToOrganizer && (
                  <button
                    type="button"
                    onClick={() => onSendToOrganizer(items.filter((i) => i.status === 'done'))}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800"
                  >
                    إرسال للمنظّم الآمن
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Main Split: Empty Dropzone OR Queue + Details */}
      {items.length === 0 ? (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
          }}
          className="bg-white dark:bg-[#111923] border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-12 text-center space-y-4"
        >
          <Camera className="w-10 h-10 text-slate-400 mx-auto" />
          <div>
            <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white">
              اسحب الصور أو ملفات PDF هنا، أو استخدم الكاميرا مباشرة
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
              يدعم الفواتير، الإيصالات، العقود، بطاقات العمل، الملاحظات المكتوبة بخط اليد، والشهادات بالعربية والإنجليزية.
            </p>
          </div>
          <div className="flex items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={openLiveCamera}
              className="px-4 py-2 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-sm font-medium"
            >
              فتح الكاميرا
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-sm font-medium"
            >
              اختيار ملفات
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Queue list */}
          <div className="lg:col-span-5 bg-white dark:bg-[#111923] border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
            {items.map((item) => {
              const active = selectedItem?.id === item.id;
              return (
                <div
                  key={item.id}
                  onClick={() => setSelectedId(item.id)}
                  className={`p-3.5 flex items-center gap-3 cursor-pointer transition-colors ${
                    active
                      ? 'bg-zinc-100 dark:bg-zinc-800/60'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  {item.previewUrl ? (
                    <img
                      src={item.previewUrl}
                      alt={item.originalName}
                      className="w-12 h-12 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                      <FileText className="w-5 h-5 text-slate-500" />
                    </div>
                  )}

                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {item.result ? item.result.suggestedName : item.originalName}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5 truncate">
                      <span className="tabular-nums">{formatBytes(item.size)}</span>
                      <span>·</span>
                      {item.status === 'pending' && <span>بانتظار التحليل</span>}
                      {item.status === 'scanning' && (
                        <span className="text-zinc-900 dark:text-zinc-100">جاري الفحص...</span>
                      )}
                      {item.status === 'done' && (
                        <span className="text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" />
                          {item.result?.docType}
                        </span>
                      )}
                      {item.status === 'error' && (
                        <span className="text-rose-600 dark:text-rose-400">تعذّر الفحص</span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      removeItem(item.id);
                    }}
                    aria-label="إزالة من القائمة"
                    className="p-1.5 text-slate-400 hover:text-rose-600 rounded"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>

          {/* Selected Details */}
          <div className="lg:col-span-7 bg-white dark:bg-[#111923] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
            {selectedItem ? (
              <>
                <div className="flex flex-col sm:flex-row gap-4">
                  {selectedItem.previewUrl && (
                    <img
                      src={selectedItem.previewUrl}
                      alt={selectedItem.originalName}
                      className="w-full sm:w-44 h-44 object-contain rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shrink-0"
                    />
                  )}
                  <div className="flex-1 space-y-2">
                    <div className="text-xs text-slate-500">الاسم الأصلي: {selectedItem.originalName}</div>
                    {selectedItem.status !== 'done' && (
                      <button
                        type="button"
                        disabled={selectedItem.status === 'scanning'}
                        onClick={() => scanOne(selectedItem)}
                        className="px-4 py-2 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-sm font-medium disabled:opacity-50"
                      >
                        {selectedItem.status === 'scanning'
                          ? 'جاري قراءة وتصنيف المستند...'
                          : 'تحليل هذا الملف الآن'}
                      </button>
                    )}
                    {selectedItem.errorMessage && (
                      <p className="text-xs text-rose-600 dark:text-rose-400">
                        {selectedItem.errorMessage}
                      </p>
                    )}
                    {selectedItem.result && (
                      <div className="space-y-3 pt-1">
                        <div>
                          <label className="block text-xs text-slate-500 mb-1">
                            الاسم المقترح (يمكنك تعديله)
                          </label>
                          <input
                            type="text"
                            value={selectedItem.result.suggestedName}
                            onChange={(e) =>
                              updateItemResult(selectedItem.id, 'suggestedName', e.target.value)
                            }
                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-slate-500 mb-1">
                            المجلد المقترح
                          </label>
                          <input
                            type="text"
                            value={selectedItem.result.targetFolder}
                            onChange={(e) =>
                              updateItemResult(selectedItem.id, 'targetFolder', e.target.value)
                            }
                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {selectedItem.result && (
                  <div className="space-y-4 border-t border-slate-200 dark:border-slate-800 pt-4">
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs">
                      <div>
                        <span className="text-slate-500 block">نوع المستند</span>
                        <span className="font-medium text-slate-900 dark:text-white mt-0.5 block">
                          {selectedItem.result.docType}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">التاريخ المكتشف</span>
                        <span className="font-medium tabular-nums text-slate-900 dark:text-white mt-0.5 block">
                          {selectedItem.result.dateDetected || 'غير محدد'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">المبلغ / القيمة</span>
                        <span className="font-medium tabular-nums text-slate-900 dark:text-white mt-0.5 block">
                          {selectedItem.result.amountDetected || 'لا يوجد'}
                        </span>
                      </div>
                    </div>

                    <div>
                      <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        الملخص
                      </h3>
                      <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                        {selectedItem.result.summary}
                      </p>
                    </div>

                    {selectedItem.result.tags.length > 0 && (
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        الوسوم: {selectedItem.result.tags.join(' · ')}
                      </div>
                    )}

                    <div>
                      <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                        النص المستخرج (OCR)
                      </h3>
                      <pre className="whitespace-pre-wrap text-xs leading-relaxed bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 text-slate-700 dark:text-slate-300 max-h-60 overflow-y-auto font-sans">
                        {selectedItem.result.extractedText || 'لم يُكتشف نص واضح.'}
                      </pre>
                    </div>
                  </div>
                )}
              </>
            ) : null}
          </div>
        </div>
      )}

      {/* Live Camera Modal */}
      {cameraOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111923] rounded-xl overflow-hidden max-w-xl w-full border border-slate-200 dark:border-slate-800">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <span className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                التقاط مستند بالكاميرا
              </span>
              <button
                type="button"
                onClick={closeLiveCamera}
                aria-label="إغلاق الكاميرا"
                className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="bg-black aspect-video relative">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover"
              />
            </div>
            <div className="p-4 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={captureFromVideo}
                className="px-6 py-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-zinc-200 dark:text-zinc-950 text-white text-sm font-medium inline-flex items-center gap-2"
              >
                <Camera className="w-4 h-4" />
                التقاط الصورة
              </button>
              <button
                type="button"
                onClick={closeLiveCamera}
                className="px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm text-slate-700 dark:text-slate-300"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
