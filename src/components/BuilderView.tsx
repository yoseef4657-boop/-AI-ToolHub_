import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Monitor,
  Tablet,
  Smartphone,
  Code2,
  Eye,
  Columns2,
  Download,
  Copy,
  Check,
  ArrowUp,
  Trash2,
  FileCode2,
  FileType2,
  FileJson2,
  Plus,
  Upload,
  Save,
  Home,
  ChevronDown,
  RotateCw,
  GitBranch,
  Layers,
  Loader2,
  Maximize2,
  Minimize2,
  Wrench,
  Hammer,
  Compass,
  Pencil,
  X,
} from 'lucide-react';
import type {
  AuditReport,
  BuildQualityStats,
  DeconstructReport,
  FeaturesReport,
  ProjectVersion,
  SavedWebProject,
  SiteDnaInfo,
  StudioBuildAction,
} from '../types';
import { runStaticHtmlAudit } from '../utils/htmlAudit';
import { detectStudioIntent, tokenizeCodeLine } from '../utils/studioAutoIntent';
import {
  mergeProjectFiles,
  splitProjectHtml,
  type VirtualFileKey,
  type VirtualProjectFiles,
} from '../utils/projectFiles';
import { MadarLogo } from './MadarLogo';
import { StudioInspector, type InspectorSection } from './StudioInspector';
import { BlueprintPreview, type BlueprintKind } from './BuilderBlueprints';

interface BuilderViewProps {
  savedProjects: SavedWebProject[];
  onSaveProject: (project: SavedWebProject) => void;
  onDeleteProject: (id: string) => void;
  handoff?: { project: SavedWebProject; analysis?: DeconstructReport } | null;
  onConsumeHandoff?: () => void;
}

const VERSIONS_STORAGE_KEY = 'addcat_studio_versions_v1';

const MODE_LABELS: Record<'app' | 'website' | 'browser', string> = {
  app: 'تطبيق',
  website: 'موقع',
  browser: 'متصفح',
};

const QUICK_CHIPS = [
  'أضف وضع ليلي ونهاري',
  'حسّن التصميم للجوال',
  'أضف نافذة منبثقة تفاعلية',
  'أضف شريط بحث وتصفية',
];

const BLUEPRINTS: Array<{
  kind: BlueprintKind;
  mode: 'app' | 'website' | 'browser';
  title: string;
  desc: string;
  prompt: string;
}> = [
  {
    kind: 'kanban',
    mode: 'app',
    title: 'لوحة مهام Kanban',
    desc: 'أعمدة منظّمة مع بحث وحفظ محلي وتصدير JSON',
    prompt: 'تطبيق لوحة مهام Kanban بثلاثة أعمدة مع بحث وإضافة وتعديل وحذف وحفظ محلي وتصدير JSON',
  },
  {
    kind: 'finance',
    mode: 'app',
    title: 'لوحة مصاريف وميزانية',
    desc: 'تصنيفات ومخطط توزيع تلقائي وتصدير CSV',
    prompt: 'تطبيق متابعة المصاريف الشهرية والميزانية مع تصنيفات ومخطط توزيع وحفظ محلي وتصدير CSV',
  },
  {
    kind: 'store',
    mode: 'website',
    title: 'متجر قهوة مختصة',
    desc: 'واجهة تسوّق أنيقة مع تصفية وسلة تفاعلية',
    prompt: 'موقع متجر قهوة مختصة عربي أنيق مع تصفية المنتجات وسلة مشتريات تفاعلية',
  },
  {
    kind: 'browser',
    mode: 'browser',
    title: 'متصفح دراسي ذكي',
    desc: 'تبويبات ومفضلة وملاحظات جانبية سريعة',
    prompt: 'متصفح ويب عربي بتبويبات وإشارات مرجعية وسجل بحث ووضع ليلي وملاحظات جانبية سريعة',
  },
];

const BUILD_STEPS = [
  'تحليل الوصف وهيكل المشروع...',
  'تصميم الواجهة المتجاوبة...',
  'كتابة index.html و styles.css و app.js...',
  'فحص الأمان ومعالجة الحالات...',
  'تجهيز المعاينة الحيّة...',
];

const ACTION_HEADINGS: Record<StudioBuildAction, string> = {
  build: 'جاري البناء...',
  clone: 'جاري استنساخ التطبيق...',
  rebuild: 'جاري إعادة البناء...',
  fix: 'جاري إصلاح الأخطاء...',
  add_feature: 'جاري إضافة الميزة...',
};

const TONE_CLASS: Record<ReturnType<typeof tokenizeCodeLine>[number]['tone'], string> = {
  plain: 'text-zinc-300',
  comment: 'text-zinc-500 italic',
  tag: 'text-rose-300',
  attr: 'text-sky-300',
  string: 'text-emerald-300',
  keyword: 'text-zinc-200',
};

const FILE_META: Record<
  VirtualFileKey,
  { icon: React.ComponentType<{ className?: string }>; color: string }
> = {
  'index.html': { icon: FileCode2, color: 'text-rose-400' },
  'styles.css': { icon: FileType2, color: 'text-sky-400' },
  'app.js': { icon: FileJson2, color: 'text-emerald-400' },
};

function loadAllVersions(): Record<string, ProjectVersion[]> {
  try {
    const raw = window.localStorage.getItem(VERSIONS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, ProjectVersion[]>;
    }
    return {};
  } catch {
    return {};
  }
}

function saveAllVersions(map: Record<string, ProjectVersion[]>) {
  try {
    window.localStorage.setItem(VERSIONS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}

function htmlFingerprint(html: string): string {
  let hash = 0;
  for (let i = 0; i < html.length; i += Math.max(1, Math.floor(html.length / 400))) {
    hash = ((hash << 5) - hash + html.charCodeAt(i)) | 0;
  }
  return `${html.length}:${hash}`;
}

export const BuilderView: React.FC<BuilderViewProps> = ({
  savedProjects,
  onSaveProject,
  onDeleteProject,
  handoff,
  onConsumeHandoff,
}) => {
  const [mode, setMode] = useState<'app' | 'website' | 'browser'>('app');
  const [execMode, setExecMode] = useState<'build' | 'plan'>('build');
  const [prompt, setPrompt] = useState('');
  const [currentProject, setCurrentProject] = useState<SavedWebProject | null>(
    savedProjects[0] || null
  );
  const [versionsMap, setVersionsMap] = useState<Record<string, ProjectVersion[]>>(() =>
    loadAllVersions()
  );

  // Studio view toggles matching reference top bar
  const [viewTab, setViewTab] = useState<'split' | 'code' | 'preview'>('split');
  const [viewport, setViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [previewKey, setPreviewKey] = useState(0);
  const [activeFile, setActiveFile] = useState<VirtualFileKey>('index.html');

  // Virtual multi-file editor buffers
  const [virtualFiles, setVirtualFiles] = useState<VirtualProjectFiles>(() =>
    splitProjectHtml(savedProjects[0]?.html || '')
  );
  const [isEditingCode, setIsEditingCode] = useState(false);
  const [dirtyFiles, setDirtyFiles] = useState(false);

  // Menus & Inspector
  const [menuOpen, setMenuOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [inspectorSection, setInspectorSection] = useState<InspectorSection>('overview');

  // Live streaming build state
  const [isBuilding, setIsBuilding] = useState(false);
  const [buildStepIdx, setBuildStepIdx] = useState(0);
  const [buildingAction, setBuildingAction] = useState<StudioBuildAction>('build');
  const [buildingIsUpdate, setBuildingIsUpdate] = useState(false);
  const [streamLines, setStreamLines] = useState(0);
  const [streamTitle, setStreamTitle] = useState('');
  const [streamingCode, setStreamingCode] = useState('');
  const [liveStageLabel, setLiveStageLabel] = useState('');
  const [siteDna, setSiteDna] = useState<SiteDnaInfo | null>(null);
  const [buildStats, setBuildStats] = useState<BuildQualityStats | null>(null);

  // Auto-analysis reports
  const [isAutoAnalyzing, setIsAutoAnalyzing] = useState(false);
  const [deconstructReport, setDeconstructReport] = useState<DeconstructReport | null>(null);
  const [auditReport, setAuditReport] = useState<AuditReport | null>(null);
  const [featuresReport, setFeaturesReport] = useState<FeaturesReport | null>(null);

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [copied, setCopied] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const codeScrollRef = useRef<HTMLDivElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const analyzedFingerprintRef = useRef<string>('');
  const analysisAbortRef = useRef<AbortController | null>(null);
  const preserveDeconstructRef = useRef<boolean>(false);

  // Keep virtual tabs in sync whenever project HTML changes externally
  useEffect(() => {
    if (isBuilding) return;
    setVirtualFiles(splitProjectHtml(currentProject?.html || ''));
    setDirtyFiles(false);
    setIsEditingCode(false);
  }, [currentProject?.id, currentProject?.html, isBuilding]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [menuOpen]);

  useEffect(() => {
    if (!isBuilding) {
      setBuildStepIdx(0);
      return;
    }
    const timer = window.setInterval(() => {
      setBuildStepIdx((prev) => (prev + 1) % BUILD_STEPS.length);
    }, 1500);
    return () => window.clearInterval(timer);
  }, [isBuilding]);

  useEffect(() => {
    if (isBuilding && codeScrollRef.current) {
      codeScrollRef.current.scrollTop = codeScrollRef.current.scrollHeight;
    }
  }, [isBuilding, streamingCode]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(''), 2800);
    return () => window.clearTimeout(t);
  }, [notice]);

  const runAutoAnalysis = useCallback(async (html: string, force = false) => {
    const trimmed = (html || '').trim();
    if (trimmed.length < 40) return;

    const fp = htmlFingerprint(trimmed);
    if (!force && analyzedFingerprintRef.current === fp) return;
    analyzedFingerprintRef.current = fp;

    analysisAbortRef.current?.abort();
    const controller = new AbortController();
    analysisAbortRef.current = controller;
    setIsAutoAnalyzing(true);

    const payloadCode = trimmed.slice(0, 145_000);
    const postTask = async (task: 'deconstruct' | 'audit' | 'features') => {
      const res = await fetch('/api/ai/app-studio/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ task, code: payloadCode }),
      });
      if (!res.ok) return null;
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) return null;
      const data = await res.json().catch(() => null);
      return data?.report || null;
    };

    try {
      const [dec, aud, feat] = await Promise.allSettled([
        postTask('deconstruct'),
        postTask('audit'),
        postTask('features'),
      ]);
      if (controller.signal.aborted) return;
      if (dec.status === 'fulfilled' && dec.value) {
        setDeconstructReport(dec.value as DeconstructReport);
      }
      if (aud.status === 'fulfilled' && aud.value) {
        setAuditReport(aud.value as AuditReport);
      }
      if (feat.status === 'fulfilled' && feat.value) {
        setFeaturesReport(feat.value as FeaturesReport);
      }
    } finally {
      if (!controller.signal.aborted) {
        setIsAutoAnalyzing(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!handoff?.project) return;
    setCurrentProject(handoff.project);
    setMode(handoff.project.mode);
    setError('');
    if (handoff.analysis) {
      setDeconstructReport(handoff.analysis);
      setInspectorSection('overview');
      setInspectorOpen(true);
    }
    setNotice(`تم فتح «${handoff.project.title}» من الدردشة`);
    onConsumeHandoff?.();
  }, [handoff, onConsumeHandoff]);

  useEffect(() => {
    if (!currentProject?.html || isBuilding) {
      if (!currentProject) {
        setDeconstructReport(null);
        setAuditReport(null);
        setFeaturesReport(null);
        setSiteDna(null);
        setBuildStats(null);
        analyzedFingerprintRef.current = '';
      }
      return;
    }
    if (preserveDeconstructRef.current) {
      preserveDeconstructRef.current = false;
    } else {
      setDeconstructReport(null);
    }
    setAuditReport(null);
    setFeaturesReport(null);
    void runAutoAnalysis(currentProject.html);
  }, [currentProject?.id, currentProject?.html, isBuilding, runAutoAnalysis]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      analysisAbortRef.current?.abort();
    };
  }, []);

  const currentVersions = useMemo(
    () => (currentProject ? versionsMap[currentProject.id] || [] : []),
    [versionsMap, currentProject]
  );

  const localAuditIssues = useMemo(
    () => (currentProject?.html ? runStaticHtmlAudit(currentProject.html) : []),
    [currentProject?.html]
  );

  const combinedIssues = useMemo(() => {
    const aiIssues = auditReport?.issues || [];
    const seen = new Set(aiIssues.map((i) => i.title.trim().toLowerCase()));
    const merged = [...aiIssues];
    for (const local of localAuditIssues) {
      if (!seen.has(local.title.trim().toLowerCase())) {
        merged.push(local);
      }
    }
    const order = { high: 0, medium: 1, low: 2 };
    return merged.sort((a, b) => order[a.severity] - order[b.severity]);
  }, [auditReport, localAuditIssues]);

  const highIssueCount = useMemo(
    () => combinedIssues.filter((i) => i.severity === 'high').length,
    [combinedIssues]
  );

  const displayedCodeText = useMemo(() => {
    if (isBuilding) return streamingCode;
    return virtualFiles[activeFile] || '';
  }, [isBuilding, streamingCode, virtualFiles, activeFile]);

  const codeLines = useMemo(
    () => (displayedCodeText ? displayedCodeText.split('\n') : []),
    [displayedCodeText]
  );

  const detectedPreview = useMemo(() => {
    if (!prompt.trim()) return null;
    return detectStudioIntent(prompt, Boolean(currentProject));
  }, [prompt, currentProject]);

  const openInspector = (section: InspectorSection) => {
    setInspectorSection(section);
    setInspectorOpen(true);
  };

  const createSnapshotForProject = (
    proj: SavedWebProject,
    label: string,
    note?: string
  ) => {
    const snapshot: ProjectVersion = {
      id: `ver-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      projectId: proj.id,
      label,
      note,
      html: proj.html,
      title: proj.title,
      lineCount: proj.html ? proj.html.split('\n').length : 0,
      createdAt: Date.now(),
    };
    setVersionsMap((prev) => {
      const existing = prev[proj.id] || [];
      const next = {
        ...prev,
        [proj.id]: [snapshot, ...existing].slice(0, 20),
      };
      saveAllVersions(next);
      return next;
    });
  };

  const handleRestoreVersion = (version: ProjectVersion) => {
    if (!currentProject) return;
    createSnapshotForProject(currentProject, 'حفظ تلقائي قبل الاستعادة');
    const updated: SavedWebProject = {
      ...currentProject,
      html: version.html,
      updatedAt: Date.now(),
    };
    setCurrentProject(updated);
    onSaveProject(updated);
    setNotice(`تمت استعادة «${version.label}»`);
  };

  const handleDeleteVersion = (versionId: string) => {
    if (!currentProject) return;
    setVersionsMap((prev) => {
      const list = (prev[currentProject.id] || []).filter((v) => v.id !== versionId);
      const next = { ...prev, [currentProject.id]: list };
      saveAllVersions(next);
      return next;
    });
  };

  const handleForkProject = () => {
    if (!currentProject) return;
    const forkTitle = `${currentProject.title} (نسخة)`;
    const forked: SavedWebProject = {
      ...currentProject,
      id: `proj-${Date.now()}`,
      title: forkTitle,
      updatedAt: Date.now(),
    };
    onSaveProject(forked);
    setCurrentProject(forked);
    createSnapshotForProject(forked, 'نسخة البداية', `مفرّعة من ${currentProject.title}`);
    setNotice(`تم إنشاء نسخة مستقلة: «${forkTitle}»`);
  };

  const handleSaveVirtualFiles = () => {
    if (!currentProject) return;
    const mergedHtml = mergeProjectFiles(virtualFiles);
    createSnapshotForProject(currentProject, 'قبل حفظ التعديل اليدوي');
    const updated: SavedWebProject = {
      ...currentProject,
      html: mergedHtml,
      updatedAt: Date.now(),
    };
    setCurrentProject(updated);
    onSaveProject(updated);
    setDirtyFiles(false);
    setIsEditingCode(false);
    setPreviewKey((k) => k + 1);
    setNotice('تم حفظ الملفات وتحديث المعاينة');
  };

  const handleImportHtmlFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 300_000) {
      setError('حجم الملف كبير جداً (الحد الأقصى 300 كيلوبايت).');
      e.target.value = '';
      return;
    }
    try {
      const text = await file.text();
      if (!text.trim()) {
        setError('الملف المرفوع فارغ.');
        return;
      }
      const titleMatch = text.match(/<title[^>]*>([^<]{1,80})<\/title>/i);
      const importedTitle =
        titleMatch?.[1]?.trim() || file.name.replace(/\.[^.]+$/, '') || 'مشروع مستورد';
      const imported: SavedWebProject = {
        id: `proj-${Date.now()}`,
        mode: 'app',
        title: importedTitle,
        summary: `مستورد من ${file.name}`,
        prompt: importedTitle,
        html: text,
        updatedAt: Date.now(),
      };
      setCurrentProject(imported);
      onSaveProject(imported);
      createSnapshotForProject(imported, 'النسخة المستوردة');
      setError('');
      setInspectorSection('overview');
      setInspectorOpen(true);
      setNotice(`تم استيراد «${importedTitle}»`);
    } catch {
      setError('تعذّرت قراءة ملف HTML المرفق.');
    } finally {
      e.target.value = '';
    }
  };

  const handleCancelBuild = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsBuilding(false);
    setStreamLines(0);
    setStreamTitle('');
    setStreamingCode('');
  };

  const executeBuildStream = async (params: {
    action: StudioBuildAction;
    prompt: string;
    mode?: 'browser' | 'website' | 'app';
    sourceCode?: string;
    rebuildStyle?: string;
    refinement?: string;
    asNewProject?: boolean;
  }) => {
    const targetMode = params.mode || (currentProject ? currentProject.mode : mode);
    const shouldCreateNew = params.asNewProject || !currentProject;
    const isUpdate = !shouldCreateNew && Boolean(currentProject);

    if (isUpdate && currentProject) {
      const label =
        params.action === 'rebuild'
          ? 'قبل إعادة البناء'
          : params.action === 'fix'
          ? 'قبل إصلاح الأخطاء'
          : params.action === 'add_feature'
          ? 'قبل إضافة ميزة'
          : 'قبل التحديث';
      createSnapshotForProject(currentProject, label);
    }

    analysisAbortRef.current?.abort();
    setBuildingAction(params.action);
    setBuildingIsUpdate(isUpdate);
    setIsEditingCode(false);
    setActiveFile('index.html');
    setIsBuilding(true);
    setStreamLines(0);
    setStreamTitle('');
    setStreamingCode('');
    setLiveStageLabel('');
    if (shouldCreateNew) setSiteDna(null);
    setBuildStats(null);
    setError('');

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch('/api/ai/build-app', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          action: params.action,
          mode: targetMode,
          prompt: params.prompt,
          existingHtml: isUpdate && currentProject ? currentProject.html : undefined,
          refinement: params.refinement,
          rebuildStyle: params.rebuildStyle,
          sourceCode: params.sourceCode,
        }),
      });

      if (!res.ok) {
        const contentType = res.headers.get('content-type') || '';
        const errData = contentType.includes('application/json')
          ? await res.json().catch(() => ({}))
          : {};
        throw new Error(errData.error || 'تعذّر تنفيذ الطلب.');
      }

      const reader = res.body?.getReader();
      if (!reader) throw new Error('لم يصل البث من الخادم.');

      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let finalResult: { title: string; summary: string; html: string } | null = null;
      let streamError: string | null = null;

      const processChunk = (chunk: string) => {
        for (const rawLine of chunk.split('\n')) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const rawJson = line.slice(5).trim();
          if (!rawJson) continue;

          let payload: {
            error?: string;
            stage?: string;
            progress?: boolean;
            lines?: number;
            title?: string;
            codeDelta?: string;
            done?: boolean;
            result?: { title: string; summary: string; html: string };
            buildStats?: BuildQualityStats;
          };
          try {
            payload = JSON.parse(rawJson);
          } catch {
            continue;
          }

          if (payload.error) {
            streamError = payload.error;
            return;
          }
          if (payload.progress) {
            if (typeof payload.lines === 'number') setStreamLines(payload.lines);
            if (typeof payload.title === 'string' && payload.title) setStreamTitle(payload.title);
            if (typeof payload.codeDelta === 'string' && payload.codeDelta) {
              setStreamingCode((prev) => prev + payload.codeDelta);
            }
          }
          if (payload.done && payload.result) {
            finalResult = payload.result;
            if (payload.buildStats) setBuildStats(payload.buildStats);
          }
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split('\n\n');
        buffer = parts.pop() || '';
        for (const chunk of parts) {
          processChunk(chunk);
          if (streamError) throw new Error(streamError);
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) {
        processChunk(buffer);
        if (streamError) throw new Error(streamError);
      }

      if (!finalResult) {
        throw new Error('لم يكتمل توليد المشروع. يرجى إعادة المحاولة.');
      }
      const completed = finalResult as { title: string; summary: string; html: string };
      if (!completed.html) {
        throw new Error('لم يكتمل توليد المشروع. يرجى إعادة المحاولة.');
      }

      const project: SavedWebProject = {
        id: isUpdate && currentProject ? currentProject.id : `proj-${Date.now()}`,
        mode: targetMode,
        title: completed.title,
        summary: completed.summary,
        prompt: isUpdate && currentProject ? currentProject.prompt : params.prompt,
        html: completed.html,
        updatedAt: Date.now(),
      };

      analyzedFingerprintRef.current = '';
      setCurrentProject(project);
      onSaveProject(project);
      if (!isUpdate) {
        createSnapshotForProject(project, 'النسخة الأولى');
      }
      setNotice(
        params.action === 'fix'
          ? 'تم إصلاح الأخطاء وحفظ نسخة احتياطية'
          : isUpdate
          ? 'تم تحديث المشروع'
          : 'تم بناء المشروع بنجاح'
      );
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setError(err instanceof Error ? err.message : 'حدث خطأ أثناء التنفيذ.');
      }
    } finally {
      setIsBuilding(false);
      setStreamLines(0);
      setStreamTitle('');
      setStreamingCode('');
      abortRef.current = null;
    }
  };

  const executeBuildFromUrlStream = async (
    url: string,
    userText: string,
    targetMode: 'browser' | 'website' | 'app'
  ) => {
    analysisAbortRef.current?.abort();
    setBuildingAction('clone');
    setBuildingIsUpdate(false);
    setIsEditingCode(false);
    setActiveFile('index.html');
    setIsBuilding(true);
    setStreamLines(0);
    setStreamTitle('');
    setStreamingCode('');
    setLiveStageLabel('يدخل إلى الرابط ويستخرج البنية الحقيقية...');
    setSiteDna(null);
    setBuildStats(null);
    setDeconstructReport(null);
    setAuditReport(null);
    setFeaturesReport(null);
    setError('');

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch('/api/ai/build-from-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ url, prompt: userText, mode: targetMode }),
      });

      if (!res.ok) {
        const contentType = res.headers.get('content-type') || '';
        const errData = contentType.includes('application/json')
          ? await res.json().catch(() => ({}))
          : {};
        throw new Error(errData.error || 'تعذّر تحليل الرابط وبناء التطبيق.');
      }

      const reader = res.body?.getReader();
      if (!reader) throw new Error('لم يصل البث من الخادم.');

      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let finalResult: { title: string; summary: string; html: string } | null = null;
      let finalAnalysis: DeconstructReport | null = null;
      let streamError: string | null = null;

      const processChunk = (chunk: string) => {
        for (const rawLine of chunk.split('\n')) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const rawJson = line.slice(5).trim();
          if (!rawJson) continue;

          let payload: {
            error?: string;
            stage?: string;
            label?: string;
            sourceInfo?: SiteDnaInfo;
            progress?: boolean;
            lines?: number;
            title?: string;
            codeDelta?: string;
            analysisReady?: boolean;
            report?: DeconstructReport;
            done?: boolean;
            result?: { title: string; summary: string; html: string };
            analysis?: DeconstructReport | null;
            buildStats?: BuildQualityStats;
          };
          try {
            payload = JSON.parse(rawJson);
          } catch {
            continue;
          }

          if (payload.error) {
            streamError = payload.error;
            return;
          }
          if (typeof payload.label === 'string' && payload.label) {
            setLiveStageLabel(payload.label);
          }
          if (payload.sourceInfo) {
            setSiteDna(payload.sourceInfo);
            setInspectorSection('overview');
            setInspectorOpen(true);
          }
          if (payload.analysisReady && payload.report) {
            finalAnalysis = payload.report;
            setDeconstructReport(payload.report);
            setInspectorSection('overview');
            setInspectorOpen(true);
          }
          if (payload.progress) {
            if (typeof payload.lines === 'number') setStreamLines(payload.lines);
            if (typeof payload.title === 'string' && payload.title) setStreamTitle(payload.title);
            if (typeof payload.codeDelta === 'string' && payload.codeDelta) {
              setStreamingCode((prev) => prev + payload.codeDelta);
            }
          }
          if (payload.done && payload.result) {
            finalResult = payload.result;
            if (payload.analysis) finalAnalysis = payload.analysis;
            if (payload.buildStats) setBuildStats(payload.buildStats);
          }
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split('\n\n');
        buffer = parts.pop() || '';
        for (const chunk of parts) {
          processChunk(chunk);
          if (streamError) throw new Error(streamError);
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) {
        processChunk(buffer);
        if (streamError) throw new Error(streamError);
      }

      if (!finalResult) {
        throw new Error('لم يكتمل البناء من الرابط. يرجى إعادة المحاولة.');
      }
      const completed = finalResult as { title: string; summary: string; html: string };
      const project: SavedWebProject = {
        id: `proj-${Date.now()}`,
        mode: targetMode,
        title: completed.title,
        summary: completed.summary,
        prompt: userText,
        html: completed.html,
        updatedAt: Date.now(),
      };

      analyzedFingerprintRef.current = '';
      if (finalAnalysis) {
        preserveDeconstructRef.current = true;
        setDeconstructReport(finalAnalysis);
      }
      setCurrentProject(project);
      onSaveProject(project);
      createSnapshotForProject(project, 'نسخة مطوّرة من الرابط');
      setInspectorSection('overview');
      setInspectorOpen(true);
      setNotice('تم تفكيك الرابط وبناء نسخة مطوّرة بالتوازي');
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setError(err instanceof Error ? err.message : 'حدث خطأ أثناء التحليل والبناء.');
      }
    } finally {
      setIsBuilding(false);
      setStreamLines(0);
      setStreamTitle('');
      setStreamingCode('');
      abortRef.current = null;
    }
  };

  const handleSmartSubmit = async (
    customText?: string,
    forcedMode?: 'app' | 'website' | 'browser'
  ) => {
    const text = (customText ?? prompt).trim();
    if (!text) {
      setError('اكتب ما تريد بناءه أو تعديله، أو الصق رابط موقع / يوتيوب أو كود HTML.');
      return;
    }

    // Plan Mode: Analyze and present blueprint inside Inspector without modifying code
    if (execMode === 'plan' && !customText) {
      setPrompt('');
      setError('');
      openInspector('overview');
      if (currentProject?.html) {
        void runAutoAnalysis(currentProject.html, true);
      } else {
        setNotice('افتح مشروعاً أو تحوّل لوضع «بناء» لإنشاء التطبيق.');
      }
      return;
    }

    const urlMatch = text.match(/https?:\/\/[^\s<>"{}|\\^`[\]]+/i);
    const extractedUrl = urlMatch ? urlMatch[0].replace(/[),.;:!?]+$/, '') : null;
    if (extractedUrl) {
      if (!customText) setPrompt('');
      await executeBuildFromUrlStream(
        extractedUrl,
        text,
        forcedMode || currentProject?.mode || mode
      );
      return;
    }

    const detected = detectStudioIntent(text, Boolean(currentProject));
    const looksLikeHtml =
      /<!doctype\s+html|<html\b|<body\b|<script\b|<div\b[\s\S]*<\/div>/i.test(text) &&
      text.length > 60;

    if (!customText) setPrompt('');
    setError('');

    if (detected.intent === 'inspect_deconstruct') {
      if (looksLikeHtml && !currentProject) {
        const tempProj: SavedWebProject = {
          id: `proj-${Date.now()}`,
          mode: 'app',
          title: 'تطبيق قيد التحليل',
          summary: 'تحليل كود ملصق تلقائياً',
          prompt: 'تحليل كود',
          html: text,
          updatedAt: Date.now(),
        };
        setCurrentProject(tempProj);
        onSaveProject(tempProj);
      }
      openInspector('overview');
      if (currentProject?.html) {
        void runAutoAnalysis(currentProject.html, true);
      }
      return;
    }

    if (detected.intent === 'inspect_features') {
      openInspector('features');
      if (currentProject?.html) {
        void runAutoAnalysis(currentProject.html, true);
      }
      return;
    }

    if (detected.intent === 'clone') {
      await executeBuildStream({
        action: 'clone',
        mode: forcedMode || currentProject?.mode || mode,
        prompt: looksLikeHtml
          ? 'استنسخ وظائف وتصميم الكود التالي كنسخة عربية أصلية ونظيفة (RTL).'
          : text,
        sourceCode: looksLikeHtml ? text : currentProject?.html,
        asNewProject: true,
      });
      return;
    }

    if (detected.intent === 'fix') {
      const autoFindings =
        combinedIssues.length > 0
          ? '\n' + combinedIssues.map((i, idx) => `${idx + 1}. ${i.title}: ${i.fix}`).join('\n')
          : '';
      await executeBuildStream({
        action: 'fix',
        mode: currentProject?.mode || mode,
        prompt: `${text}${autoFindings}`,
        sourceCode: looksLikeHtml ? text : currentProject?.html,
        asNewProject: looksLikeHtml && !currentProject,
      });
      return;
    }

    if (detected.intent === 'rebuild') {
      await executeBuildStream({
        action: 'rebuild',
        mode: currentProject?.mode || mode,
        rebuildStyle: detected.rebuildStyle,
        prompt: text,
        sourceCode: currentProject?.html,
      });
      return;
    }

    if (detected.intent === 'add_feature' && currentProject) {
      await executeBuildStream({
        action: 'add_feature',
        mode: currentProject.mode,
        prompt: currentProject.prompt,
        refinement: text,
        sourceCode: currentProject.html,
      });
      return;
    }

    const isRefinement = Boolean(currentProject);
    await executeBuildStream({
      action: 'build',
      mode: forcedMode || (isRefinement && currentProject ? currentProject.mode : mode),
      prompt: isRefinement && currentProject ? currentProject.prompt : text,
      refinement: isRefinement ? text : undefined,
      asNewProject: !isRefinement,
    });
  };

  const handleCopyCode = async () => {
    if (!currentProject) return;
    await navigator.clipboard.writeText(currentProject.html);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadHtml = () => {
    if (!currentProject) return;
    const blob = new Blob([currentProject.html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${currentProject.title.replace(/[^\p{L}\p{N}_-]+/gu, '_') || 'addcat-app'}.html`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const previewWidth =
    viewport === 'mobile' ? '375px' : viewport === 'tablet' ? '768px' : '100%';

  const activeHeading =
    buildingAction === 'build'
      ? buildingIsUpdate
        ? 'جاري التحديث...'
        : 'جاري البناء...'
      : ACTION_HEADINGS[buildingAction];

  return (
    <div className="h-[calc(100vh-3.5rem)] lg:h-screen flex flex-col bg-[#09090D] text-zinc-100 relative overflow-hidden">
      <input
        ref={importInputRef}
        type="file"
        accept=".html,.htm,.txt"
        className="hidden"
        onChange={handleImportHtmlFile}
      />

      {/* Top Studio Bar — inspired cleanly by the user's attached reference layout */}
      <header className="h-12 px-3 border-b border-[#1D1D26] bg-[#0D0D12] flex items-center justify-between gap-2 shrink-0 z-30">
        {/* Start: Brand + Home + Active Project Tab + New (+) */}
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={() => {
              setCurrentProject(null);
              setError('');
              setInspectorOpen(false);
            }}
            className="flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-[#171720] transition-colors shrink-0 cursor-pointer"
          >
            <MadarLogo size={20} />
            <span className="hidden sm:inline font-display font-bold text-xs tracking-tight text-zinc-100 whitespace-nowrap">
              Add كات اي اي
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setCurrentProject(null);
              setError('');
              setInspectorOpen(false);
            }}
            aria-label="الرئيسية"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-[#171720] cursor-pointer shrink-0"
          >
            <Home className="w-3.5 h-3.5" />
          </button>

          <div className="relative flex items-center min-w-0" ref={menuRef}>
            <button
              type="button"
              disabled={isBuilding}
              onClick={() => setMenuOpen((o) => !o)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#181822] border border-[#282836] text-xs font-medium text-zinc-100 hover:border-zinc-500 min-w-0 max-w-[160px] sm:max-w-[220px] cursor-pointer disabled:opacity-50"
            >
              <span className="truncate">
                {currentProject ? currentProject.title : 'مشروع جديد'}
              </span>
              <ChevronDown className="w-3 h-3 text-zinc-400 shrink-0" />
            </button>

            {menuOpen && (
              <div className="absolute top-full right-0 mt-1.5 w-72 rounded-xl border border-[#282836] bg-[#101016] shadow-2xl py-1.5 z-50">
                <button
                  type="button"
                  onClick={() => {
                    setCurrentProject(null);
                    setPrompt('');
                    setError('');
                    setInspectorOpen(false);
                    setMenuOpen(false);
                  }}
                  className="w-full px-3 py-2 text-right text-xs font-medium text-zinc-100 hover:bg-[#1A1A25] flex items-center gap-2 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  مشروع جديد
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    importInputRef.current?.click();
                  }}
                  className="w-full px-3 py-2 text-right text-xs text-zinc-300 hover:bg-[#1A1A25] flex items-center gap-2 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  استيراد ملف HTML
                </button>

                {savedProjects.length > 0 && (
                  <>
                    <div className="my-1 border-t border-[#1F1F29]" />
                    <div className="max-h-56 overflow-y-auto">
                      {savedProjects.map((proj) => (
                        <div
                          key={proj.id}
                          onClick={() => {
                            setCurrentProject(proj);
                            setMode(proj.mode);
                            setMenuOpen(false);
                          }}
                          className={`px-3 py-2 flex items-center justify-between gap-2 text-xs cursor-pointer hover:bg-[#1A1A25] ${
                            currentProject?.id === proj.id
                              ? 'text-white font-semibold bg-[#161620]'
                              : 'text-zinc-400'
                          }`}
                        >
                          <span className="truncate">{proj.title}</span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteProject(proj.id);
                              if (currentProject?.id === proj.id) {
                                setCurrentProject(
                                  savedProjects.find((p) => p.id !== proj.id) || null
                                );
                              }
                            }}
                            aria-label="حذف"
                            className="text-zinc-500 hover:text-rose-400 p-0.5 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={isBuilding}
            onClick={() => {
              setCurrentProject(null);
              setPrompt('');
              setError('');
              setInspectorOpen(false);
            }}
            aria-label="مشروع جديد"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-[#171720] disabled:opacity-40 cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Center: Sleek Icon Segmented Control */}
        {(currentProject || isBuilding) && (
          <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-[#14141C] border border-[#23232F] shrink-0">
            <button
              type="button"
              onClick={() => setViewTab('split')}
              title="انقسام"
              aria-label="انقسام"
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                viewTab === 'split' ? 'bg-[#252534] text-white' : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              <Columns2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewTab('code')}
              title="الكود"
              aria-label="الكود"
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                viewTab === 'code' ? 'bg-[#252534] text-white' : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewTab('preview')}
              title="المعاينة"
              aria-label="المعاينة"
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                viewTab === 'preview' ? 'bg-[#252534] text-white' : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                if (inspectorOpen && inspectorSection === 'overview') {
                  setInspectorOpen(false);
                } else {
                  openInspector('overview');
                }
              }}
              title="التحليل والتفكيك"
              aria-label="التحليل والتفكيك"
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                inspectorOpen && inspectorSection !== 'versions'
                  ? 'bg-[#252534] text-zinc-200'
                  : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                if (inspectorOpen && inspectorSection === 'versions') {
                  setInspectorOpen(false);
                } else {
                  openInspector('versions');
                }
              }}
              title="النسخ والتفريع"
              aria-label="النسخ والتفريع"
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                inspectorOpen && inspectorSection === 'versions'
                  ? 'bg-[#252534] text-zinc-200'
                  : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              <GitBranch className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* End: Save + Export/Publish */}
        <div className="flex items-center gap-1.5 shrink-0">
          {!currentProject && !isBuilding ? (
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#282836] bg-[#14141C] text-xs font-medium text-zinc-200 hover:border-zinc-500 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">استيراد HTML</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={!currentProject || isBuilding}
                onClick={() => {
                  if (!currentProject) return;
                  if (dirtyFiles) {
                    handleSaveVirtualFiles();
                  } else {
                    createSnapshotForProject(
                      currentProject,
                      `نسخة ${currentVersions.length + 1}`
                    );
                    setNotice('تم حفظ نسخة احتياطية');
                  }
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#282836] bg-[#14141C] text-xs font-medium text-zinc-200 hover:border-zinc-500 disabled:opacity-40 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">حفظ</span>
              </button>

              <button
                type="button"
                disabled={!currentProject}
                onClick={handleDownloadHtml}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-zinc-200 dark:text-zinc-950 text-white text-xs font-semibold transition-colors disabled:opacity-40 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">تصدير</span>
              </button>
            </>
          )}
        </div>
      </header>

      {/* Main Content */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {!currentProject && !isBuilding ? (
          /* Flagship Architectural Launchpad */
          <main className="flex-1 relative overflow-y-auto">
            <div className="absolute inset-0 hidden pointer-events-none" />
            <div
              className="absolute inset-x-0 top-0 h-[380px] pointer-events-none"
              style={{
                background:
                  'radial-gradient(ellipse 55% 45% at 50% 0%, rgba(99, 102, 241, 0.14), transparent 75%)',
              }}
            />

            <div className="relative z-10 max-w-4xl mx-auto px-5 sm:px-8 py-10 sm:py-14 space-y-11">
              <div className="flex flex-col items-center text-center space-y-3.5">
                <div className="w-12 h-12 rounded-2xl border border-[#282836] bg-[#111118] flex items-center justify-center shadow-lg">
                  <MadarLogo size={30} />
                </div>
                <div className="space-y-2 max-w-2xl">
                  <h1 className="text-3xl sm:text-[42px] font-display font-bold tracking-tight text-white leading-[1.18]">
                    ماذا سنبني اليوم؟
                  </h1>
                  <p className="text-sm sm:text-[15px] text-zinc-400 leading-relaxed max-w-xl mx-auto">
                    صِف موقعك أو تطبيقك أو الصق رابط موقع / YouTube — يعمل الاستوديو تلقائياً بالتفكيك والبناء وإصلاح الأخطاء.
                  </p>
                </div>
              </div>

              {/* Elevated Signature Composer */}
              <div className="max-w-3xl mx-auto rounded-2xl border border-zinc-600/50 bg-[#0F0F16] shadow-[0_24px_65px_-24px_rgba(0,0,0,0.95)] focus-within:border-zinc-400 transition-colors overflow-hidden">
                <textarea
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSmartSubmit();
                    }
                  }}
                  rows={4}
                  placeholder="مثال: اصنع متجر إلكتروني عصري، أو الصق رابط موقع / فيديو YouTube لتحليله وبنائه بالتوازي..."
                  className="w-full px-5 pt-4 pb-2.5 bg-transparent text-[15px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none resize-none leading-relaxed"
                />

                {error && (
                  <div className="mx-5 mb-2.5 px-3 py-2 rounded-lg border border-rose-500/35 bg-rose-950/35 text-xs text-rose-200 flex items-center justify-between gap-2">
                    <span>{error}</span>
                    <button
                      type="button"
                      onClick={() => setError('')}
                      className="text-rose-300 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                <div className="px-4 py-2.5 bg-[#0B0B11] border-t border-[#1D1D28] flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    <div className="inline-flex items-center p-0.5 rounded-lg bg-[#161620]">
                      {(['app', 'website', 'browser'] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setMode(m)}
                          className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                            mode === m ? 'bg-[#262636] text-white' : 'text-zinc-500 hover:text-zinc-200'
                          }`}
                        >
                          {MODE_LABELS[m]}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => importInputRef.current?.click()}
                      className="px-2.5 py-1 rounded-md text-xs text-zinc-400 hover:text-white hover:bg-[#161620] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">HTML</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-2.5">
                    {detectedPreview && (
                      <span className="hidden sm:inline text-[11px] text-zinc-400">
                        {detectedPreview.label}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleSmartSubmit()}
                      className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-zinc-200 dark:text-zinc-950 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      ابدأ البناء
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Visual Blueprints */}
              <section className="space-y-3.5">
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="text-sm font-display font-semibold text-zinc-100">
                    قوالب جاهزة للانطلاق الفوري
                  </h2>
                  <span className="text-xs text-zinc-500">اختر قالباً لبنائه مباشرة</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  {BLUEPRINTS.map((bp) => (
                    <button
                      key={bp.kind}
                      type="button"
                      onClick={() => {
                        setMode(bp.mode);
                        void handleSmartSubmit(bp.prompt, bp.mode);
                      }}
                      className="group text-right rounded-xl border border-[#20202B] bg-[#0F0F15] hover:border-zinc-500/70 transition-all overflow-hidden flex flex-col cursor-pointer"
                    >
                      <div className="aspect-[240/124] w-full p-2 bg-[#0B0B10] border-b border-[#1A1A24] group-hover:scale-[1.015] transition-transform duration-200">
                        <BlueprintPreview kind={bp.kind} />
                      </div>
                      <div className="p-3.5 space-y-1 flex-1 flex flex-col">
                        <div className="text-[13px] font-display font-semibold text-zinc-100 leading-snug">
                          {bp.title}
                        </div>
                        <p className="text-[11px] text-zinc-500 leading-relaxed flex-1">
                          {bp.desc}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              </section>

              {savedProjects.length > 0 && (
                <section className="space-y-2.5">
                  <h2 className="text-sm font-display font-semibold text-zinc-100">
                    مشاريعك الأخيرة
                  </h2>
                  <div className="divide-y divide-[#1C1C26] border-t border-b border-[#1C1C26]">
                    {savedProjects.slice(0, 6).map((proj) => (
                      <div
                        key={proj.id}
                        onClick={() => {
                          setCurrentProject(proj);
                          setMode(proj.mode);
                        }}
                        className="py-3 px-2 flex items-center justify-between gap-4 hover:bg-[#111118] transition-colors cursor-pointer group"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-zinc-100 truncate">
                            {proj.title}
                          </div>
                          <div className="text-xs text-zinc-500 tabular-nums mt-0.5">
                            {MODE_LABELS[proj.mode]} · {proj.html ? proj.html.split('\n').length : 0} سطر
                          </div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <span className="text-xs text-zinc-500 group-hover:text-white">فتح</span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteProject(proj.id);
                            }}
                            aria-label="حذف"
                            className="p-1 text-zinc-500 hover:text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          </main>
        ) : (
          /* Active Reference-Inspired Studio Layout: Command Panel + Live Preview + Multi-File Editor */
          <div className="flex-1 flex flex-col lg:flex-row min-w-0 min-h-0 overflow-hidden">
            {/* 1. AI Command & Prompt Column (top on mobile, right rail on desktop RTL) */}
            <aside className="w-full lg:w-[320px] xl:w-[350px] shrink-0 border-b lg:border-b-0 lg:border-l border-[#1C1C26] bg-[#0B0B10] flex flex-col max-h-[34vh] lg:max-h-none overflow-y-auto">
              <div className="px-3.5 py-2 border-b border-[#181822] flex items-center justify-between gap-2 text-[11px] shrink-0">
                <span className="font-display font-semibold text-zinc-200 tracking-tight">
                  تحكّم Add كات اي اي
                </span>
                <button
                  type="button"
                  onClick={() => openInspector('audit')}
                  className={`inline-flex items-center gap-1 cursor-pointer tabular-nums ${
                    highIssueCount > 0 ? 'text-rose-400 font-medium' : 'text-zinc-500 hover:text-zinc-200'
                  }`}
                >
                  {isAutoAnalyzing && <Loader2 className="w-3 h-3 animate-spin" />}
                  {auditReport
                    ? `الجودة ${auditReport.score}/100`
                    : `${combinedIssues.length} ملاحظات`}
                </button>
              </div>

              <div className="p-3 space-y-2.5 flex-1 flex flex-col min-h-0">
                {/* Active prompt context bubble */}
                {currentProject?.prompt && (
                  <div className="hidden lg:block px-3 py-2 rounded-xl border border-[#1E1E29] bg-[#111118] text-xs text-zinc-300 leading-relaxed line-clamp-3">
                    {currentProject.prompt}
                  </div>
                )}

                {/* Notice or Error Banner (Clean — zero raw JSON bugs!) */}
                {error && (
                  <div className="px-3 py-2 rounded-xl border border-rose-500/35 bg-rose-950/35 text-xs text-rose-200 flex items-start justify-between gap-2">
                    <span className="leading-relaxed">{error}</span>
                    <button
                      type="button"
                      onClick={() => setError('')}
                      className="text-rose-300 hover:text-white shrink-0 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {notice && !error && (
                  <div className="px-2.5 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-[11px] text-emerald-300">
                    {notice}
                  </div>
                )}

                {/* Quick Refinement Chips matching screenshot */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 lg:flex-wrap lg:overflow-visible shrink-0">
                  {QUICK_CHIPS.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      disabled={isBuilding}
                      onClick={() => void handleSmartSubmit(chip)}
                      className="px-2.5 py-1 rounded-lg border border-[#242432] bg-[#12121A] hover:border-zinc-500/70 text-[11px] text-zinc-300 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 transition-colors"
                    >
                      {chip}
                    </button>
                  ))}
                  {highIssueCount > 0 && currentProject && (
                    <button
                      type="button"
                      disabled={isBuilding}
                      onClick={() =>
                        void executeBuildStream({
                          action: 'fix',
                          mode: currentProject.mode,
                          prompt: combinedIssues
                            .map((i, idx) => `${idx + 1}. ${i.title}: ${i.fix}`)
                            .join('\n'),
                          sourceCode: currentProject.html,
                        })
                      }
                      className="px-2.5 py-1 rounded-lg border border-rose-500/40 bg-rose-950/40 text-[11px] text-rose-300 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Wrench className="w-3 h-3" />
                      إصلاح {highIssueCount}
                    </button>
                  )}
                </div>

                {/* Indigo-bordered Composer Box with Plan | Build Toggle */}
                <div className="mt-auto rounded-xl border border-zinc-500/60 bg-[#0F0F17] focus-within:border-zinc-400 transition-colors overflow-hidden shrink-0">
                  <textarea
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey && !isBuilding) {
                        e.preventDefault();
                        void handleSmartSubmit();
                      }
                    }}
                    rows={2}
                    placeholder={
                      execMode === 'plan'
                        ? 'اسأل عن هيكلة التطبيق أو خطة تطويره...'
                        : 'صف التعديلات أو الصق رابط موقع / YouTube...'
                    }
                    className="w-full px-3 pt-2.5 pb-1.5 bg-transparent text-xs sm:text-[13px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none resize-none leading-relaxed"
                  />

                  <div className="px-2.5 py-2 flex items-center justify-between gap-2 border-t border-[#1D1D2A]">
                    <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[#161622]">
                      <button
                        type="button"
                        onClick={() => setExecMode('plan')}
                        className={`px-2 py-1 rounded-md text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                          execMode === 'plan'
                            ? 'bg-[#28283A] text-white'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <Compass className="w-3 h-3" />
                        خطة
                      </button>
                      <button
                        type="button"
                        onClick={() => setExecMode('build')}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                          execMode === 'build'
                            ? 'bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 text-white'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <Hammer className="w-3 h-3" />
                        بناء
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isBuilding}
                        onClick={() => importInputRef.current?.click()}
                        title="رفع HTML"
                        aria-label="رفع HTML"
                        className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-[#1A1A27] cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={isBuilding || !prompt.trim()}
                        onClick={() => void handleSmartSubmit()}
                        aria-label="تنفيذ"
                        className="w-7 h-7 rounded-lg bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-zinc-200 dark:text-zinc-950 disabled:opacity-35 text-white flex items-center justify-center cursor-pointer transition-colors"
                      >
                        {isBuilding ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ArrowUp className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </aside>

            {/* 2. Preview Canvas + Multi-File Code Editor Stack */}
            <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden bg-[#07070B]">
              {/* Live Preview Section */}
              {(viewTab === 'split' || viewTab === 'preview') && (
                <section
                  className={`${
                    viewTab === 'split' ? 'h-[48%] lg:h-[56%] border-b border-[#1C1C26]' : 'h-full'
                  } flex flex-col min-h-0`}
                >
                  {/* Slim Centered Preview Toolbar matching screenshot */}
                  <div className="h-9 px-3 border-b border-[#171720] bg-[#0B0B10] flex items-center justify-between gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setPreviewKey((k) => k + 1)}
                      aria-label="إعادة تحميل"
                      className="p-1 rounded text-zinc-500 hover:text-white cursor-pointer"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                    </button>

                    <div className="inline-flex items-center gap-1 px-1 py-0.5 rounded-lg bg-[#14141D] border border-[#222230]">
                      {[
                        { id: 'desktop' as const, icon: Monitor, label: 'حاسوب' },
                        { id: 'tablet' as const, icon: Tablet, label: 'لوحي' },
                        { id: 'mobile' as const, icon: Smartphone, label: 'هاتف' },
                      ].map((vp) => {
                        const Icon = vp.icon;
                        const active = viewport === vp.id;
                        return (
                          <button
                            key={vp.id}
                            type="button"
                            onClick={() => setViewport(vp.id)}
                            className={`px-2 py-0.5 rounded text-[11px] inline-flex items-center gap-1 cursor-pointer transition-colors ${
                              active ? 'bg-[#262636] text-white' : 'text-zinc-500 hover:text-zinc-200'
                            }`}
                          >
                            <Icon className="w-3 h-3" />
                            {active && <span className="hidden sm:inline">{vp.label}</span>}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={handleCopyCode}
                        aria-label="نسخ"
                        className="p-1 rounded text-zinc-500 hover:text-white cursor-pointer"
                      >
                        {copied ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewTab((t) => (t === 'preview' ? 'split' : 'preview'))}
                        aria-label="توسيع المعاينة"
                        className="p-1 rounded text-zinc-500 hover:text-white cursor-pointer"
                      >
                        {viewTab === 'preview' ? (
                          <Minimize2 className="w-3.5 h-3.5" />
                        ) : (
                          <Maximize2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Preview Canvas Area */}
                  <div className="flex-1 p-2.5 sm:p-3 flex justify-center overflow-auto bg-[#07070B]">
                    {isBuilding ? (
                      <div
                        className="w-full h-full rounded-xl border border-[#232330] bg-[#0B0B11] relative overflow-hidden flex items-center justify-center p-5"
                        role="status"
                        aria-live="polite"
                      >
                        <div className="absolute top-0 inset-x-0 h-[2px] bg-[#1D1D28] overflow-hidden">
                          <div className="absolute inset-y-0 right-0 w-1/3 bg-zinc-200 animate-progress-sweep" />
                        </div>
                        <div className="flex items-center gap-3.5 max-w-md">
                          <MadarLogo size={48} withEyes className="shrink-0" />
                          <div className="space-y-1 text-right">
                            <h2 className="text-base font-display font-bold text-white">
                              {activeHeading}
                            </h2>
                            <p className="text-xs text-zinc-400 leading-relaxed">
                              {streamLines > 0
                                ? `يُكتب الكود المطوّر الآن — ${streamLines} سطر${streamTitle ? ` · ${streamTitle}` : ''}`
                                : liveStageLabel || BUILD_STEPS[buildStepIdx]}
                            </p>
                            {siteDna && siteDna.palette.length > 0 && (
                              <div className="flex items-center gap-1.5 pt-1">
                                {siteDna.palette.slice(0, 6).map((hex) => (
                                  <span
                                    key={hex}
                                    title={hex}
                                    className="w-3.5 h-3.5 rounded-sm border border-white/20 shrink-0"
                                    style={{ backgroundColor: hex }}
                                  />
                                ))}
                                <span className="text-[11px] font-mono text-zinc-500 mr-1" dir="ltr">
                                  {siteDna.hostname}
                                </span>
                              </div>
                            )}
                            <button
                              type="button"
                              onClick={handleCancelBuild}
                              className="text-[11px] text-zinc-500 hover:text-rose-400 cursor-pointer"
                            >
                              إلغاء
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : currentProject ? (
                      <iframe
                        key={previewKey}
                        title={currentProject.title}
                        sandbox="allow-scripts"
                        srcDoc={currentProject.html}
                        style={{ width: previewWidth, maxWidth: '100%' }}
                        className="h-full min-h-[180px] rounded-xl border border-[#282836] bg-white transition-all duration-200"
                      />
                    ) : null}
                  </div>
                </section>
              )}

              {/* 3. Multi-File Code Editor (index.html | styles.css | app.js) */}
              {(viewTab === 'split' || viewTab === 'code') && (
                <section
                  dir="ltr"
                  className={`${
                    viewTab === 'split' ? 'h-[52%] lg:h-[44%]' : 'h-full'
                  } flex flex-col min-h-0 bg-[#08080C] font-mono text-[12px] leading-6 text-left`}
                >
                  {/* File Tabs Strip matching screenshot */}
                  <div className="h-9 px-2.5 border-b border-[#181822] bg-[#0C0C12] flex items-center justify-between gap-2 shrink-0 overflow-x-auto">
                    <div className="flex items-center gap-1 shrink-0">
                      {(['index.html', 'styles.css', 'app.js'] as VirtualFileKey[]).map((key) => {
                        const meta = FILE_META[key];
                        const Icon = meta.icon;
                        const active = activeFile === key;
                        const tabLineCount = isBuilding
                          ? key === 'index.html'
                            ? streamLines
                            : 0
                          : virtualFiles[key]
                          ? virtualFiles[key].split('\n').length
                          : 0;
                        return (
                          <button
                            key={key}
                            type="button"
                            disabled={isBuilding && key !== 'index.html'}
                            onClick={() => setActiveFile(key)}
                            className={`px-2.5 py-1 rounded-md text-[11px] inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                              active
                                ? 'bg-[#1A1A26] text-white border border-[#2B2B3C]'
                                : 'text-zinc-500 hover:text-zinc-200 border border-transparent'
                            }`}
                          >
                            <Icon className={`w-3.5 h-3.5 ${active ? meta.color : 'text-zinc-500'}`} />
                            <span>{key}</span>
                            {tabLineCount > 0 && (
                              <span className="text-[10px] font-mono tabular-nums text-zinc-500">
                                {tabLineCount}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-2 shrink-0 font-sans">
                      {!isBuilding && currentProject && (
                        isEditingCode ? (
                          <button
                            type="button"
                            onClick={handleSaveVirtualFiles}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-zinc-200 dark:text-zinc-950 text-white text-[11px] font-medium cursor-pointer"
                          >
                            <Save className="w-3 h-3" />
                            حفظ
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setIsEditingCode(true)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#272736] bg-[#14141D] text-zinc-300 hover:text-white text-[11px] cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                            تعديل
                          </button>
                        )
                      )}
                      <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                        {codeLines.length} lines
                      </span>
                    </div>
                  </div>

                  {isEditingCode && !isBuilding ? (
                    <textarea
                      dir="ltr"
                      value={virtualFiles[activeFile]}
                      onChange={(e) => {
                        const val = e.target.value;
                        setVirtualFiles((prev) => ({ ...prev, [activeFile]: val }));
                        setDirtyFiles(true);
                      }}
                      spellCheck={false}
                      className="flex-1 w-full p-3.5 bg-[#08080C] text-zinc-200 font-mono text-[12px] leading-6 focus:outline-none resize-none"
                    />
                  ) : (
                    <div ref={codeScrollRef} className="flex-1 overflow-auto min-h-0">
                      <div className="min-w-max py-2.5">
                        {isBuilding && codeLines.length === 0 ? (
                          <div className="flex px-3 text-zinc-500">
                            <span className="w-10 text-right pr-3 select-none text-zinc-600 tabular-nums shrink-0">
                              1
                            </span>
                            <span className="inline-flex items-center">
                              <span>{'<!-- '}جاري تهيئة index.html...{' -->'}</span>
                              <span
                                className="inline-block w-1.5 h-3.5 bg-zinc-200 ml-1 animate-cursor-blink"
                                aria-hidden="true"
                              />
                            </span>
                          </div>
                        ) : (
                          codeLines.map((line, i) => {
                            const isLastLine = i === codeLines.length - 1;
                            const tokens = tokenizeCodeLine(line);
                            return (
                              <div key={i} className="flex hover:bg-white/[0.025] px-3">
                                <span className="w-10 text-right pr-3 select-none text-zinc-600 tabular-nums shrink-0">
                                  {i + 1}
                                </span>
                                <pre className="whitespace-pre">
                                  {tokens.map((tok, ti) => (
                                    <span key={ti} className={TONE_CLASS[tok.tone]}>
                                      {tok.text}
                                    </span>
                                  ))}
                                  {isBuilding && isLastLine && (
                                    <span
                                      className="inline-block w-1.5 h-3.5 bg-zinc-200 align-middle ml-0.5 animate-cursor-blink"
                                      aria-hidden="true"
                                    />
                                  )}
                                </pre>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </section>
              )}
            </div>

            {/* Slide-in Inspector Drawer for Analysis, Audit, Features & Versions */}
            {inspectorOpen && (
              <div className="absolute inset-0 z-30 sm:static sm:inset-auto sm:z-auto flex shrink-0">
                <StudioInspector
                  section={inspectorSection}
                  onSelectSection={setInspectorSection}
                  onClose={() => setInspectorOpen(false)}
                  currentProject={currentProject}
                  isBuilding={isBuilding}
                  isAutoAnalyzing={isAutoAnalyzing}
                  deconstructReport={deconstructReport}
                  siteDna={siteDna}
                  buildStats={buildStats}
                  auditReport={auditReport}
                  combinedIssues={combinedIssues}
                  featuresReport={featuresReport}
                  versions={currentVersions}
                  onRefreshAnalysis={() => {
                    if (currentProject?.html) {
                      void runAutoAnalysis(currentProject.html, true);
                    }
                  }}
                  onRunStudioBuild={executeBuildStream}
                  onRestoreVersion={handleRestoreVersion}
                  onDeleteVersion={handleDeleteVersion}
                  onCreateSnapshot={() => {
                    if (!currentProject) return;
                    createSnapshotForProject(
                      currentProject,
                      `نسخة ${currentVersions.length + 1}`
                    );
                    setNotice('تم حفظ نسخة احتياطية');
                  }}
                  onForkProject={handleForkProject}
                />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
