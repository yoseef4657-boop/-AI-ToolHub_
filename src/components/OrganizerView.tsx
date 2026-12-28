import React, { useMemo, useRef, useState } from 'react';
import {
  FolderOpen,
  ShieldCheck,
  Sparkles,
  Download,
  Copy,
  Check,
  RotateCcw,
  AlertTriangle,
  FileCode2,
  FolderArchive,
  CheckSquare,
  Square,
  Trash2,
} from 'lucide-react';
import JSZip from 'jszip';
import type {
  LocalFileEntry,
  OrganizePlan,
  RestoreManifestRecord,
} from '../types';
import { formatBytes } from '../utils/dataParser';

interface OrganizerViewProps {
  onSaveManifest: (record: RestoreManifestRecord) => void;
  prefilledFiles?: LocalFileEntry[];
}

interface FSHandleLike {
  name: string;
  kind: 'file' | 'directory';
  getFile?: () => Promise<File>;
  values?: () => AsyncIterable<FSHandleLike>;
  getDirectoryHandle?: (name: string, opts?: { create?: boolean }) => Promise<FSHandleLike>;
  getFileHandle?: (name: string, opts?: { create?: boolean }) => Promise<FSWritableHandleLike>;
}

interface FSWritableHandleLike {
  createWritable: () => Promise<{
    write: (data: Blob | ArrayBuffer | string) => Promise<void>;
    close: () => Promise<void>;
  }>;
}

const SAMPLE_FILES: LocalFileEntry[] = [
  { id: 's1', name: 'IMG_20260412_WA0014.jpg', relativePath: 'IMG_20260412_WA0014.jpg', size: 1840200, type: 'image/jpeg', lastModified: Date.UTC(2026, 3, 12), isSample: true },
  { id: 's2', name: 'IMG_20260412_WA0014 (1).jpg', relativePath: 'IMG_20260412_WA0014 (1).jpg', size: 1840200, type: 'image/jpeg', lastModified: Date.UTC(2026, 3, 12), isSample: true },
  { id: 's3', name: 'invoice_april_2026.pdf', relativePath: 'invoice_april_2026.pdf', size: 245100, type: 'application/pdf', lastModified: Date.UTC(2026, 3, 20), isSample: true },
  { id: 's4', name: 'عقد_ايجار_نهائي_2026.pdf', relativePath: 'عقد_ايجار_نهائي_2026.pdf', size: 612000, type: 'application/pdf', lastModified: Date.UTC(2026, 0, 5), isSample: true },
  { id: 's5', name: 'sales_q1.csv', relativePath: 'sales_q1.csv', size: 84200, type: 'text/csv', lastModified: Date.UTC(2026, 2, 31), isSample: true },
  { id: 's6', name: 'Screenshot_2026-05-01.png', relativePath: 'Screenshot_2026-05-01.png', size: 420800, type: 'image/png', lastModified: Date.UTC(2026, 4, 1), isSample: true },
  { id: 's7', name: 'lecture_notes_final2.docx', relativePath: 'lecture_notes_final2.docx', size: 132400, type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', lastModified: Date.UTC(2026, 1, 14), isSample: true },
  { id: 's8', name: 'backup_project.zip', relativePath: 'backup_project.zip', size: 14820000, type: 'application/zip', lastModified: Date.UTC(2025, 11, 20), isSample: true },
  { id: 's9', name: 'voice_memo_meeting.mp3', relativePath: 'voice_memo_meeting.mp3', size: 5120000, type: 'audio/mpeg', lastModified: Date.UTC(2026, 3, 18), isSample: true },
  { id: 's10', name: 'setup_app.js', relativePath: 'setup_app.js', size: 19400, type: 'text/javascript', lastModified: Date.UTC(2026, 2, 9), isSample: true },
  { id: 's11', name: 'trip_video_4k.mp4', relativePath: 'trip_video_4k.mp4', size: 42800000, type: 'video/mp4', lastModified: Date.UTC(2025, 7, 19), isSample: true },
  { id: 's12', name: 'فواتير_كهرباء_مارس.jpg', relativePath: 'فواتير_كهرباء_مارس.jpg', size: 952000, type: 'image/jpeg', lastModified: Date.UTC(2026, 2, 22), isSample: true },
];

const ACTION_LABELS: Record<string, string> = {
  organize: 'نسخ إلى مجلد منظم',
  rename: 'نسخ وإعادة تسمية',
  review_duplicate: 'مراجعة تكرار (لا يُحذف)',
  keep: 'يبقى كما هو',
};

function sanitizePathSegment(seg: string): string {
  return seg.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/\.\./g, '').trim() || 'ملف';
}

export const OrganizerView: React.FC<OrganizerViewProps> = ({
  onSaveManifest,
  prefilledFiles,
}) => {
  const [files, setFiles] = useState<LocalFileEntry[]>(prefilledFiles || []);
  const [rootDirName, setRootDirName] = useState<string>(
    prefilledFiles?.length ? 'ملفات مُرسلة من الماسح' : ''
  );
  const [dirHandle, setDirHandle] = useState<FSHandleLike | null>(null);
  const [strategy, setStrategy] = useState<
    'smart_arabic' | 'by_type' | 'by_project_and_type' | 'by_date'
  >('smart_arabic');
  const [customNote, setCustomNote] = useState('');
  const [plan, setPlan] = useState<OrganizePlan | null>(null);
  const [isPlanning, setIsPlanning] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [folderFilter, setFolderFilter] = useState<string>('all');
  const [copiedScript, setCopiedScript] = useState<'ps' | 'bash' | null>(null);

  const folderPickerRef = useRef<HTMLInputElement | null>(null);
  const multiFileRef = useRef<HTMLInputElement | null>(null);

  const supportsDirectoryPicker =
    typeof window !== 'undefined' &&
    typeof (window as unknown as Record<string, unknown>).showDirectoryPicker === 'function';

  // Option A: Real File System Access API (Chrome/Edge/Android Chromium)
  const handlePickLiveDirectory = async () => {
    setErrorMessage('');
    setStatusMessage('');
    try {
      const picker = (
        window as unknown as {
          showDirectoryPicker: (opts?: { mode?: string }) => Promise<FSHandleLike>;
        }
      ).showDirectoryPicker;
      const handle = await picker({ mode: 'readwrite' });
      const collected: LocalFileEntry[] = [];

      const walk = async (dir: FSHandleLike, prefix: string, depth: number) => {
        if (depth > 4 || collected.length >= 200 || !dir.values) return;
        for await (const entry of dir.values()) {
          if (collected.length >= 200) break;
          if (entry.name.startsWith('مدار_منظم_')) continue;
          const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
          if (entry.kind === 'file' && entry.getFile) {
            const f = await entry.getFile();
            collected.push({
              id: `fs-${collected.length + 1}`,
              name: f.name,
              relativePath: rel,
              size: f.size,
              type: f.type,
              lastModified: f.lastModified,
              fileObj: f,
            });
          } else if (entry.kind === 'directory') {
            await walk(entry, rel, depth + 1);
          }
        }
      };

      await walk(handle, '', 0);

      setDirHandle(handle);
      setRootDirName(handle.name);
      setFiles(collected);
      setPlan(null);
      setStatusMessage(
        `تم منح الإذن الآمن لقراءة المجلد «${handle.name}» (${collected.length} ملفاً). لن يتم حذف أو تعديل أي ملف أصلي.`
      );
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      setErrorMessage(
        'المتصفح الحالي أو الإطار المضمّن يمنع الوصول المباشر للمجلد. يمكنك استخدام زر «اختيار مجلد / ملفات» المتوافق مع جميع الهواتف والمتصفحات.'
      );
    }
  };

  // Option B: Universal Folder / Multi-file picker (works on iPhone, Android, Firefox, Safari, iframes)
  const handleUniversalFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = e.target.files;
    if (!list || list.length === 0) return;
    setErrorMessage('');
    setStatusMessage('');
    setDirHandle(null);

    const arr = Array.from(list).slice(0, 200);
    const entries: LocalFileEntry[] = arr.map((f, idx) => {
      const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
      return {
        id: `u-${idx + 1}`,
        name: f.name,
        relativePath: rel,
        size: f.size,
        type: f.type,
        lastModified: f.lastModified,
        fileObj: f,
      };
    });

    const firstRel = entries[0]?.relativePath || '';
    const detectedRoot = firstRel.includes('/') ? firstRel.split('/')[0] : 'ملفات مختارة';
    setRootDirName(detectedRoot);
    setFiles(entries);
    setPlan(null);
    setStatusMessage(
      `تمت قراءة بيانات ${entries.length} ملفاً بنجاح. الملفات الأصلية على جهازك لم تتغير إطلاقاً.`
    );
    e.target.value = '';
  };

  const loadSampleFiles = () => {
    setErrorMessage('');
    setDirHandle(null);
    setRootDirName('تجربة_ملفات_الهاتف');
    setFiles(SAMPLE_FILES);
    setPlan(null);
    setStatusMessage('تم تحميل قائمة ملفات نموذجية لتجربة الترتيب الآمن قبل اختيار ملفاتك الحقيقية.');
  };

  const handleGeneratePlan = async () => {
    if (files.length === 0) return;
    setIsPlanning(true);
    setErrorMessage('');
    setStatusMessage('');

    try {
      const res = await fetch('/api/ai/organize-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          strategy,
          customNote: customNote.trim() || undefined,
          files: files.map((f) => ({
            id: f.id,
            name: f.name,
            relativePath: f.relativePath,
            size: f.size,
            type: f.type,
            lastModified: f.lastModified,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذّر إنشاء خطة الترتيب.');
      const ops = (data.result.operations || []).map((op: OrganizePlan['operations'][number]) => ({
        ...op,
        approved: op.action !== 'keep',
      }));
      setPlan({
        summary: data.result.summary,
        warnings: data.result.warnings || [],
        operations: ops,
      });
      setFolderFilter('all');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'فشل إعداد الخطة.');
    } finally {
      setIsPlanning(false);
    }
  };

  const fileMap = useMemo(() => new Map(files.map((f) => [f.id, f])), [files]);

  const uniqueFolders = useMemo(() => {
    if (!plan) return [];
    return Array.from(new Set(plan.operations.map((o) => o.suggestedFolder)));
  }, [plan]);

  const visibleOps = useMemo(() => {
    if (!plan) return [];
    if (folderFilter === 'all') return plan.operations;
    return plan.operations.filter((o) => o.suggestedFolder === folderFilter);
  }, [plan, folderFilter]);

  const approvedOps = useMemo(
    () => (plan ? plan.operations.filter((o) => o.approved) : []),
    [plan]
  );

  const toggleApprove = (id: string) => {
    if (!plan) return;
    setPlan({
      ...plan,
      operations: plan.operations.map((o) =>
        o.id === id ? { ...o, approved: !o.approved } : o
      ),
    });
  };

  const toggleAllVisible = (checked: boolean) => {
    if (!plan) return;
    const visSet = new Set(visibleOps.map((o) => o.id));
    setPlan({
      ...plan,
      operations: plan.operations.map((o) =>
        visSet.has(o.id) ? { ...o, approved: checked } : o
      ),
    });
  };

  const updateOpField = (
    id: string,
    field: 'suggestedFolder' | 'suggestedName',
    value: string
  ) => {
    if (!plan) return;
    setPlan({
      ...plan,
      operations: plan.operations.map((o) => (o.id === id ? { ...o, [field]: value } : o)),
    });
  };

  const buildManifest = (mode: RestoreManifestRecord['mode']): RestoreManifestRecord => {
    return {
      id: `manifest-${Date.now()}`,
      createdAt: Date.now(),
      rootFolderName: rootDirName || 'ملفاتي',
      mode,
      totalFiles: approvedOps.length,
      mappings: approvedOps.map((op) => ({
        originalPath: fileMap.get(op.id)?.relativePath || op.id,
        destinationPath: `${op.suggestedFolder}/${op.suggestedName}`,
        category: op.category,
        action: op.action,
      })),
    };
  };

  const downloadJsonManifest = (manifest: RestoreManifestRecord) => {
    const blob = new Blob([JSON.stringify(manifest, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `madar-undo-manifest-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Safe execution 1: Copy into a brand-new organized subfolder via File System Access API
  const executeLiveCopyIntoFolder = async () => {
    if (!dirHandle || !dirHandle.getDirectoryHandle || !plan) return;
    setIsExecuting(true);
    setErrorMessage('');
    setStatusMessage('');

    try {
      const targetRootName = `مدار_منظم_${new Date().toISOString().slice(0, 10)}`;
      const targetRoot = await dirHandle.getDirectoryHandle(targetRootName, { create: true });

      let copiedCount = 0;
      for (const op of approvedOps) {
        const entry = fileMap.get(op.id);
        if (!entry?.fileObj) continue;

        let currentDir = targetRoot;
        const segments = op.suggestedFolder
          .split(/[\\/]+/)
          .map(sanitizePathSegment)
          .filter(Boolean);
        for (const seg of segments) {
          if (!currentDir.getDirectoryHandle) break;
          currentDir = await currentDir.getDirectoryHandle(seg, { create: true });
        }

        if (currentDir.getFileHandle) {
          const cleanName = sanitizePathSegment(op.suggestedName);
          const fh = await currentDir.getFileHandle(cleanName, { create: true });
          const writable = await fh.createWritable();
          await writable.write(entry.fileObj);
          await writable.close();
          copiedCount++;
        }
      }

      const manifest = buildManifest('fs_copy');
      if (targetRoot.getFileHandle) {
        const mHandle = await targetRoot.getFileHandle('restore-manifest.json', { create: true });
        const mw = await mHandle.createWritable();
        await mw.write(JSON.stringify(manifest, null, 2));
        await mw.close();
      }
      onSaveManifest(manifest);
      setStatusMessage(
        `تم نسخ وترتيب ${copiedCount} ملفاً بأمان داخل المجلد الجديد «${targetRootName}» مع حفظ ملف التراجع restore-manifest.json. جميع الملفات الأصلية بقيت سليمة في مكانها دون أي حذف.`
      );
    } catch {
      setErrorMessage('تعذّر النسخ المباشر للمجلد؛ يمكنك استخدام خيار «تنزيل ZIP منظم» كبديل آمن تماماً.');
    } finally {
      setIsExecuting(false);
    }
  };

  // Safe execution 2: Export real organized ZIP archive (works on every device/phone)
  const executeZipExport = async () => {
    const realEntries = approvedOps.filter((op) => fileMap.get(op.id)?.fileObj);
    if (realEntries.length === 0) {
      // Sample mode: download JSON manifest plan instead
      const manifest = buildManifest('script_export');
      onSaveManifest(manifest);
      downloadJsonManifest(manifest);
      setStatusMessage(
        'هذه قائمة تجريبية، لذلك تم تنزيل خطة الترتيب وملف التراجع بصيغة JSON. اختر ملفاتك الحقيقية لتنزيل أرشيف ZIP منظم بالكامل.'
      );
      return;
    }

    setIsExecuting(true);
    setErrorMessage('');
    try {
      const zip = new JSZip();
      for (const op of realEntries) {
        const entry = fileMap.get(op.id)!;
        const folder = op.suggestedFolder
          .split(/[\\/]+/)
          .map(sanitizePathSegment)
          .filter(Boolean)
          .join('/');
        const name = sanitizePathSegment(op.suggestedName);
        zip.file(folder ? `${folder}/${name}` : name, entry.fileObj!);
      }
      const manifest = buildManifest('zip_export');
      zip.file('restore-manifest.json', JSON.stringify(manifest, null, 2));
      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `مدار_ملفات_منظمة_${new Date().toISOString().slice(0, 10)}.zip`;
      a.click();
      URL.revokeObjectURL(url);
      onSaveManifest(manifest);
      setStatusMessage(
        `تم تجهيز وتنزيل أرشيف ZIP منظم يحتوي على ${realEntries.length} ملفاً وملف التراجع restore-manifest.json. ملفاتك الأصلية لم تمس.`
      );
    } catch {
      setErrorMessage('تعذّر ضغط الملفات في ZIP. جرّب تحديد عدد أقل من الملفات الضخمة.');
    } finally {
      setIsExecuting(false);
    }
  };

  // Safe COPY-only shell scripts (never rm/del!)
  const generateSafeScripts = () => {
    const outRoot = `مدار_منظم_${new Date().toISOString().slice(0, 10)}`;
    const psLines = [
      `# سكربت نسخ وترتيب آمن (لا يحذف أي ملف أصلي)`,
      `$destRoot = ".\\${outRoot}"`,
      ...approvedOps.map((op) => {
        const orig = (fileMap.get(op.id)?.relativePath || '').replace(/"/g, '`"');
        const folder = op.suggestedFolder.replace(/\//g, '\\').replace(/"/g, '`"');
        const name = sanitizePathSegment(op.suggestedName).replace(/"/g, '`"');
        return `New-Item -ItemType Directory -Force -Path "$destRoot\\${folder}" | Out-Null; Copy-Item -LiteralPath "${orig}" -Destination "$destRoot\\${folder}\\${name}" -Force`;
      }),
    ];
    const bashLines = [
      `#!/usr/bin/env bash`,
      `# سكربت نسخ وترتيب آمن (لا يحذف أي ملف أصلي)`,
      `set -e`,
      `DEST_ROOT="./${outRoot}"`,
      ...approvedOps.map((op) => {
        const orig = (fileMap.get(op.id)?.relativePath || '').replace(/'/g, "'\\''");
        const folder = op.suggestedFolder.replace(/'/g, "'\\''");
        const name = sanitizePathSegment(op.suggestedName).replace(/'/g, "'\\''");
        return `mkdir -p "$DEST_ROOT/${folder}" && cp -n '${orig}' "$DEST_ROOT/${folder}/${name}"`;
      }),
    ];
    return { ps: psLines.join('\n'), bash: bashLines.join('\n') };
  };

  const copyScript = async (type: 'ps' | 'bash') => {
    const scripts = generateSafeScripts();
    await navigator.clipboard.writeText(scripts[type]);
    setCopiedScript(type);
    setTimeout(() => setCopiedScript(null), 1800);
  };

  const totalSize = files.reduce((acc, f) => acc + f.size, 0);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div className="space-y-1">
          <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
            منظّم ملفات الجهاز الآمن
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
            امنح المتصفح إذن الوصول لمجلد على هاتفك أو حاسوبك ليحلّل أسماء الملفات وبياناتها الوصفية ويقترح ترتيباً نظيفاً بالنسخ فقط — معاينة كاملة قبل التنفيذ دون أي حذف أو تخريب.
          </p>
        </div>

        <div className="inline-flex items-center gap-2 text-xs font-medium text-zinc-900 dark:text-zinc-100 shrink-0">
          <ShieldCheck className="w-4 h-4" />
          <span>لا يتم حذف أي ملف إطلاقاً</span>
        </div>
      </div>

      {/* Step 1: Grant Folder Permission / Pick Files */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={handlePickLiveDirectory}
          className="text-right p-5 rounded-2xl glass-panel glass-card-hover space-y-2 cursor-pointer"
        >
          <FolderOpen className="w-5 h-5 text-teal-600 dark:text-teal-400" />
          <div className="font-display font-semibold text-sm text-slate-900 dark:text-white">
            1. منح إذن مجلد مباشر
          </div>
          <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            {supportsDirectoryPicker
              ? 'ينسخ الملفات مباشرة داخل مجلد منظم جديد مع الاحتفاظ بالأصول (Chrome / Edge / Android).'
              : 'المتصفح الحالي يفضّل خيار «اختيار مجلد / ملفات» المجاور للعمل بأمان تام.'}
          </p>
        </button>

        <div className="p-5 rounded-2xl glass-panel space-y-2">
          <input
            ref={folderPickerRef}
            type="file"
            multiple
            webkitdirectory=""
            onChange={handleUniversalFiles}
            className="hidden"
          />
          <input
            ref={multiFileRef}
            type="file"
            multiple
            onChange={handleUniversalFiles}
            className="hidden"
          />
          <FolderArchive className="w-5 h-5 text-teal-600 dark:text-teal-400" />
          <div className="font-display font-semibold text-sm text-slate-900 dark:text-white">
            2. اختيار مجلد أو ملفات (كل الهواتف)
          </div>
          <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            متوافق مع iPhone و Android و Safari ويصدّر لك مجلد ZIP منظماً مع ملف تراجع.
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={() => folderPickerRef.current?.click()}
              className="btn-future-primary px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
            >
              اختر مجلداً
            </button>
            <button
              type="button"
              onClick={() => multiFileRef.current?.click()}
              className="px-3 py-1.5 rounded-lg border border-slate-300/80 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-xs font-medium cursor-pointer"
            >
              اختر ملفات متعددة
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={loadSampleFiles}
          className="text-right p-5 rounded-2xl glass-panel glass-card-hover space-y-2 cursor-pointer"
        >
          <Sparkles className="w-5 h-5 text-zinc-900 dark:text-zinc-100" />
          <div className="font-display font-semibold text-sm text-slate-900 dark:text-white">
            3. تجربة فورية على ملفات نموذجية
          </div>
          <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            حمّل 12 ملفاً نموذجياً (صور واتساب مكررة، فواتير، عقود، فيديو) لترى كيف يعمل الترتيب الآمن قبل استخدام ملفاتك.
          </p>
        </button>
      </section>

      {/* Honest status / error banner */}
      {statusMessage && (
        <div className="text-xs text-teal-900 dark:text-teal-200 bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 rounded-lg px-4 py-3 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 shrink-0 text-zinc-900 dark:text-zinc-100" />
          <span>{statusMessage}</span>
        </div>
      )}
      {errorMessage && (
        <div className="text-xs text-rose-800 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-lg px-4 py-3 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Step 2: Organization Settings & Run */}
      {files.length > 0 && (
        <section className="bg-white dark:bg-[#111923] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-sm text-slate-800 dark:text-slate-100">
              المصدر: <strong>{rootDirName}</strong>
              <span className="mx-2 text-slate-300 dark:text-slate-700">|</span>
              <span className="tabular-nums text-xs text-slate-500">
                {files.length} ملفاً · {formatBytes(totalSize)}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setFiles([]);
                setPlan(null);
                setDirHandle(null);
                setStatusMessage('');
              }}
              className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-rose-600"
            >
              <Trash2 className="w-3.5 h-3.5" />
              مسح القائمة
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-4">
              <label className="block text-xs text-slate-500 mb-1">استراتيجية الترتيب</label>
              <select
                value={strategy}
                onChange={(e) =>
                  setStrategy(
                    e.target.value as
                      | 'smart_arabic'
                      | 'by_type'
                      | 'by_project_and_type'
                      | 'by_date'
                  )
                }
                className="w-full px-3 py-2.5 rounded-lg text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              >
                <option value="smart_arabic">تصنيف عربي ذكي (النوع + السياق + السنة)</option>
                <option value="by_type">حسب نوع الملف فقط</option>
                <option value="by_date">حسب السنة والشهر</option>
                <option value="by_project_and_type">حسب المشروع ثم النوع</option>
              </select>
            </div>
            <div className="md:col-span-5">
              <label className="block text-xs text-slate-500 mb-1">ملاحظة اختيارية للذكاء الاصطناعي</label>
              <input
                type="text"
                value={customNote}
                onChange={(e) => setCustomNote(e.target.value)}
                placeholder="مثال: اجمع كل الفواتير والعقود في مجلد المالية..."
                className="w-full px-3 py-2.5 rounded-lg text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="md:col-span-3">
              <button
                type="button"
                disabled={isPlanning}
                onClick={handleGeneratePlan}
                className="w-full py-2.5 px-4 rounded-lg bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-zinc-200 dark:text-zinc-950 disabled:opacity-50 text-white text-sm font-medium inline-flex items-center justify-center gap-2"
              >
                <Sparkles className="w-4 h-4" />
                {isPlanning ? 'جاري التحليل...' : 'إنشاء معاينة الترتيب'}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Step 3: Dry-Run Preview Table & Safe Execution */}
      {plan && (
        <section className="space-y-4">
          <div className="bg-white dark:bg-[#111923] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
              <div className="space-y-1.5">
                <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                  معاينة الترتيب الآمن (Dry-Run)
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400">{plan.summary}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {dirHandle && (
                  <button
                    type="button"
                    disabled={isExecuting || approvedOps.length === 0}
                    onClick={executeLiveCopyIntoFolder}
                    className="px-4 py-2 rounded-lg bg-zinc-900 dark:bg-zinc-100 disabled:opacity-50 text-white dark:text-zinc-950 text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {isExecuting ? 'جاري النسخ...' : `نسخ آمن للمجلد (${approvedOps.length})`}
                  </button>
                )}
                <button
                  type="button"
                  disabled={isExecuting || approvedOps.length === 0}
                  onClick={executeZipExport}
                  className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 disabled:opacity-50 text-white dark:text-slate-900 text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  تنزيل كـ ZIP منظم ({approvedOps.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const m = buildManifest('script_export');
                    onSaveManifest(m);
                    downloadJsonManifest(m);
                  }}
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 inline-flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  تنزيل ملف التراجع JSON
                </button>
              </div>
            </div>

            {plan.warnings.length > 0 && (
              <div className="rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 p-3 space-y-1">
                {plan.warnings.map((w, i) => (
                  <p key={i} className="text-xs text-amber-800 dark:text-amber-200 flex items-start gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{w}</span>
                  </p>
                ))}
              </div>
            )}

            {/* Folder filter & select all */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setFolderFilter('all')}
                  className={`px-3 py-1 rounded-md text-xs font-medium whitespace-nowrap ${
                    folderFilter === 'all'
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  الكل ({plan.operations.length})
                </button>
                {uniqueFolders.map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setFolderFilter(f)}
                    className={`px-3 py-1 rounded-md text-xs font-medium whitespace-nowrap ${
                      folderFilter === f
                        ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => toggleAllVisible(true)}
                  className="text-zinc-900 dark:text-zinc-100 hover:underline"
                >
                  تحديد المعروض
                </button>
                <span className="text-slate-300">|</span>
                <button
                  type="button"
                  onClick={() => toggleAllVisible(false)}
                  className="text-slate-500 hover:underline"
                >
                  إلغاء التحديد
                </button>
              </div>
            </div>

            {/* Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                    <th className="py-2.5 px-2 text-right w-10">موافقة</th>
                    <th className="py-2.5 px-3 text-right">الملف الأصلي</th>
                    <th className="py-2.5 px-3 text-right">المجلد المقترح</th>
                    <th className="py-2.5 px-3 text-right">الاسم المقترح</th>
                    <th className="py-2.5 px-3 text-right">الإجراء والسبب</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {visibleOps.map((op) => {
                    const entry = fileMap.get(op.id);
                    return (
                      <tr
                        key={op.id}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 align-top"
                      >
                        <td className="py-3 px-2">
                          <button
                            type="button"
                            onClick={() => toggleApprove(op.id)}
                            aria-label="موافقة على العملية"
                            className="text-zinc-900 dark:text-zinc-100"
                          >
                            {op.approved ? (
                              <CheckSquare className="w-4.5 h-4.5" />
                            ) : (
                              <Square className="w-4.5 h-4.5 text-slate-400" />
                            )}
                          </button>
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-medium text-xs text-slate-900 dark:text-slate-100 break-all">
                            {entry?.relativePath || op.id}
                          </div>
                          {entry && (
                            <div className="text-[11px] text-slate-400 tabular-nums mt-0.5">
                              {formatBytes(entry.size)}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <input
                            type="text"
                            value={op.suggestedFolder}
                            onChange={(e) =>
                              updateOpField(op.id, 'suggestedFolder', e.target.value)
                            }
                            className="w-full min-w-[160px] px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-transparent text-xs text-slate-800 dark:text-slate-200"
                          />
                        </td>
                        <td className="py-3 px-3">
                          <input
                            type="text"
                            value={op.suggestedName}
                            onChange={(e) =>
                              updateOpField(op.id, 'suggestedName', e.target.value)
                            }
                            className="w-full min-w-[170px] px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-transparent text-xs text-slate-800 dark:text-slate-200"
                          />
                        </td>
                        <td className="py-3 px-3 text-xs">
                          <div
                            className={`font-medium ${
                              op.action === 'review_duplicate'
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {ACTION_LABELS[op.action] || op.action}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">{op.reason}</div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Safe Copy-Only Scripts */}
          <div className="bg-white dark:bg-[#111923] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-sm font-display font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <FileCode2 className="w-4 h-4 text-zinc-800 dark:text-zinc-200" />
                سكربت نسخ آمن (اختياري للمحترفين)
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                ينسخ الملفات إلى مجلد جديد باستخدام أوامر Copy فقط دون أي أمر حذف (`rm` / `del`).
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => copyScript('ps')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                {copiedScript === 'ps' ? <Check className="w-3.5 h-3.5 text-teal-600" /> : <Copy className="w-3.5 h-3.5" />}
                نسخ PowerShell
              </button>
              <button
                type="button"
                onClick={() => copyScript('bash')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                {copiedScript === 'bash' ? <Check className="w-3.5 h-3.5 text-teal-600" /> : <Copy className="w-3.5 h-3.5" />}
                نسخ Bash
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
