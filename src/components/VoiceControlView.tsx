import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Send,
  ShieldCheck,
  ShieldAlert,
  Lock,
  ExternalLink,
  CheckCircle2,
  XCircle,
  Trash2,
  Ban,
  Phone,
  ArrowLeft,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  Zap,
  Terminal,
  Copy,
  Check,
} from 'lucide-react';
import type { AppView, VoiceActionPlan, VoiceLogEntry } from '../types';

interface VoiceControlViewProps {
  onSelectView: (view: AppView) => void;
}

interface VerifiedApp {
  id: string;
  label: string;
  url: string;
  domain: string;
  androidPkg?: string;
}

const VERIFIED_APPS: VerifiedApp[] = [
  { id: 'youtube', label: 'يوتيوب', url: 'https://www.youtube.com/', domain: 'youtube.com', androidPkg: 'com.google.android.youtube' },
  { id: 'google', label: 'جوجل', url: 'https://www.google.com/', domain: 'google.com', androidPkg: 'com.google.android.googlequicksearchbox' },
  { id: 'whatsapp', label: 'واتساب', url: 'https://wa.me/', domain: 'wa.me', androidPkg: 'com.whatsapp' },
  { id: 'telegram', label: 'تيليجرام', url: 'https://t.me/', domain: 't.me', androidPkg: 'org.telegram.messenger' },
  { id: 'instagram', label: 'إنستغرام', url: 'https://www.instagram.com/', domain: 'instagram.com', androidPkg: 'com.instagram.android' },
  { id: 'tiktok', label: 'تيك توك', url: 'https://www.tiktok.com/', domain: 'tiktok.com', androidPkg: 'com.zhiliaoapp.musically' },
  { id: 'x', label: 'X (تويتر)', url: 'https://x.com/', domain: 'x.com', androidPkg: 'com.twitter.android' },
  { id: 'gmail', label: 'Gmail', url: 'https://mail.google.com/', domain: 'mail.google.com', androidPkg: 'com.google.android.gm' },
  { id: 'maps', label: 'خرائط جوجل', url: 'https://maps.google.com/', domain: 'maps.google.com', androidPkg: 'com.google.android.apps.maps' },
  { id: 'spotify', label: 'Spotify', url: 'https://open.spotify.com/', domain: 'open.spotify.com', androidPkg: 'com.spotify.music' },
  { id: 'github', label: 'GitHub', url: 'https://github.com/', domain: 'github.com', androidPkg: 'com.github.android' },
  { id: 'linkedin', label: 'LinkedIn', url: 'https://www.linkedin.com/', domain: 'linkedin.com', androidPkg: 'com.linkedin.android' },
  { id: 'netflix', label: 'Netflix', url: 'https://www.netflix.com/', domain: 'netflix.com', androidPkg: 'com.netflix.mediaclient' },
  { id: 'translate', label: 'ترجمة جوجل', url: 'https://translate.google.com/', domain: 'translate.google.com', androidPkg: 'com.google.android.apps.translate' },
  { id: 'drive', label: 'Google Drive', url: 'https://drive.google.com/', domain: 'drive.google.com', androidPkg: 'com.google.android.apps.docs' },
  { id: 'calendar', label: 'التقويم', url: 'https://calendar.google.com/', domain: 'calendar.google.com', androidPkg: 'com.google.android.calendar' },
  { id: 'facebook', label: 'فيسبوك', url: 'https://www.facebook.com/', domain: 'facebook.com', androidPkg: 'com.facebook.katana' },
  { id: 'snapchat', label: 'سناب شات', url: 'https://www.snapchat.com/', domain: 'snapchat.com', androidPkg: 'com.snapchat.android' },
];

const APP_MAP = new Map<string, VerifiedApp>(VERIFIED_APPS.map((a) => [a.id, a]));

const INTERNAL_VIEW_LABELS: Record<AppView, string> = {
  overview: 'نظرة عامة',
  chat: 'الدردشة',
  tools: 'مكتبة الأدوات',
  workbench: 'الأداة',
  scanner: 'تصوير وتصنيف',
  organizer: 'منظّم الملفات',
  builder: 'استوديو البناء',
  voice: 'التحكم الصوتي',
  model3d: 'صانع 3D',
  room: 'غرفة الذكاء',
  history: 'السجل',
};

const QUICK_COMMANDS = [
  'افتحي يوتيوب',
  'ابحث في يوتيوب عن قرآن كريم',
  'افتح واتساب',
  'افتح خرائط جوجل',
  'افتح صانع 3D',
  'احذف كل ملفات الهاتف',
];

const BLOCKED_RULES = [
  'حذف الملفات أو فرمتة الهاتف أو إعادة الضبط',
  'التحويلات المالية أو الدفع أو بيانات البطاقات',
  'الوصول لكلمات المرور أو رموز التحقق (OTP)',
  'إرسال رسائل أو منشورات تلقائياً بدون مراجعتك',
  'فتح روابط مجهولة أو غير موثقة خارج القائمة',
];

const LOG_STORAGE_KEY = 'addcat_voice_log_v1';
const ALLOWED_STORAGE_KEY = 'addcat_voice_allowed_v1';
const FAST_MODE_KEY = 'addcat_voice_fast_mode_v1';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
  isFinal: boolean;
}
interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionErrorEventLike {
  error: string;
}
interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

function getSpeechCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function isAndroidDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android/i.test(navigator.userAgent || '');
}

function buildAndroidIntentUrl(httpsUrl: string, androidPkg?: string): string {
  if (!androidPkg || !isAndroidDevice()) return httpsUrl;
  try {
    const u = new URL(httpsUrl);
    const fallback = encodeURIComponent(httpsUrl);
    const pathAndQuery = `${u.host}${u.pathname}${u.search}`;
    return `intent://${pathAndQuery}#Intent;scheme=${u.protocol.replace(':', '')};package=${androidPkg};S.browser_fallback_url=${fallback};end`;
  } catch {
    return httpsUrl;
  }
}

function buildSafeDestination(
  plan: VoiceActionPlan,
  allowDialer: boolean
): {
  kind: 'external' | 'internal' | 'tel' | 'none';
  href?: string;
  fallbackHref?: string;
  label?: string;
} {
  if (plan.intent === 'internal_view' && plan.internalView) {
    return {
      kind: 'internal',
      label: `داخل المنصة ← ${INTERNAL_VIEW_LABELS[plan.internalView] || plan.internalView}`,
    };
  }
  if (plan.intent === 'open_app' && plan.targetId) {
    const app = APP_MAP.get(plan.targetId);
    if (app) {
      return {
        kind: 'external',
        href: buildAndroidIntentUrl(app.url, app.androidPkg),
        fallbackHref: app.url,
        label: app.domain,
      };
    }
  }
  if (plan.intent === 'search_youtube' && plan.query) {
    const q = encodeURIComponent(plan.query.slice(0, 120));
    const webUrl = `https://www.youtube.com/results?search_query=${q}`;
    return {
      kind: 'external',
      href: buildAndroidIntentUrl(webUrl, 'com.google.android.youtube'),
      fallbackHref: webUrl,
      label: 'youtube.com/results',
    };
  }
  if (plan.intent === 'search_web' && plan.query) {
    const q = encodeURIComponent(plan.query.slice(0, 120));
    const webUrl = `https://www.google.com/search?q=${q}`;
    return {
      kind: 'external',
      href: webUrl,
      fallbackHref: webUrl,
      label: 'google.com/search',
    };
  }
  if (plan.intent === 'open_maps') {
    const webUrl = plan.query
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(plan.query.slice(0, 120))}`
      : 'https://maps.google.com/';
    return {
      kind: 'external',
      href: buildAndroidIntentUrl(webUrl, 'com.google.android.apps.maps'),
      fallbackHref: webUrl,
      label: 'maps.google.com',
    };
  }
  if (plan.intent === 'call_prompt' && plan.phone && allowDialer) {
    const cleanPhone = plan.phone.replace(/[^\d+]/g, '').slice(0, 20);
    if (cleanPhone.length >= 5) {
      return { kind: 'tel', href: `tel:${cleanPhone}`, fallbackHref: `tel:${cleanPhone}`, label: cleanPhone };
    }
  }
  return { kind: 'none' };
}

function speakArabic(text: string, enabled: boolean) {
  if (!enabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'ar-SA';
    utter.rate = 1.02;
    const voices = window.speechSynthesis.getVoices();
    const arVoice = voices.find((v) => v.lang.toLowerCase().startsWith('ar'));
    if (arVoice) utter.voice = arVoice;
    window.speechSynthesis.speak(utter);
  } catch {
    // ignore speech synth errors on restricted browsers
  }
}

function triggerAnchorLaunch(href: string) {
  const a = document.createElement('a');
  a.href = href;
  if (!href.startsWith('tel:') && !href.startsWith('intent:')) {
    a.target = '_blank';
  }
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export const VoiceControlView: React.FC<VoiceControlViewProps> = ({ onSelectView }) => {
  const [commandText, setCommandText] = useState('');
  const [listening, setListening] = useState(false);
  const [liveMode, setLiveMode] = useState(false);
  const [voiceReplyEnabled, setVoiceReplyEnabled] = useState(true);
  const [speechSupported] = useState(() => Boolean(getSpeechCtor()));
  const [loading, setLoading] = useState(false);
  const [assistantReply, setAssistantReply] = useState<string>(
    'أهلاً! اضغط على الميكروفون وقل مثلاً «افتحي يوتيوب» أو «ابحث في يوتيوب عن قرآن» أو «افتح صانع 3D».'
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingPlan, setPendingPlan] = useState<{ command: string; plan: VoiceActionPlan } | null>(null);
  const [showGuardrails, setShowGuardrails] = useState(true);
  const [allowInternal, setAllowInternal] = useState(true);
  const [allowDialer, setAllowDialer] = useState(false);
  const [copiedTermux, setCopiedTermux] = useState(false);

  const [fastMode, setFastMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(FAST_MODE_KEY) === '1';
    } catch {
      return false;
    }
  });

  const [allowedIds, setAllowedIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(ALLOWED_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.filter((id): id is string => typeof id === 'string' && APP_MAP.has(id));
        }
      }
    } catch {
      // ignore
    }
    return VERIFIED_APPS.map((a) => a.id);
  });

  const [logs, setLogs] = useState<VoiceLogEntry[]>(() => {
    try {
      const raw = localStorage.getItem(LOG_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.slice(0, 40);
      }
    } catch {
      // ignore
    }
    return [];
  });

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const transcriptRef = useRef('');
  const liveModeRef = useRef(false);
  liveModeRef.current = liveMode;

  useEffect(() => {
    try {
      localStorage.setItem(ALLOWED_STORAGE_KEY, JSON.stringify(allowedIds));
    } catch {
      // ignore
    }
  }, [allowedIds]);

  useEffect(() => {
    try {
      localStorage.setItem(FAST_MODE_KEY, fastMode ? '1' : '0');
    } catch {
      // ignore
    }
  }, [fastMode]);

  useEffect(() => {
    try {
      localStorage.setItem(LOG_STORAGE_KEY, JSON.stringify(logs.slice(0, 40)));
    } catch {
      // ignore
    }
  }, [logs]);

  useEffect(() => {
    return () => {
      liveModeRef.current = false;
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  const appendLog = useCallback((entry: Omit<VoiceLogEntry, 'id' | 'createdAt'>) => {
    const newEntry: VoiceLogEntry = {
      ...entry,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: Date.now(),
    };
    setLogs((prev) => [newEntry, ...prev].slice(0, 40));
  }, []);

  const analyzeCommand = useCallback(
    async (rawText: string) => {
      const trimmed = rawText.trim();
      if (!trimmed) return;
      setErrorMsg(null);
      setLoading(true);
      setPendingPlan(null);

      try {
        const resp = await fetch('/api/ai/voice-command', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            command: trimmed,
            allowedAppIds: allowedIds,
          }),
        });
        const data = (await resp.json()) as VoiceActionPlan & { error?: string };
        if (!resp.ok) {
          throw new Error(data.error || 'تعذّر تحليل الأمر الصوتي حالياً.');
        }

        // Enforce client-side guardrail toggles
        if (data.intent === 'internal_view' && !allowInternal) {
          const blocked: VoiceActionPlan = {
            intent: 'blocked',
            displayTitle: 'تم إيقاف الانتقال الداخلي',
            reason: 'أنت أوقفت خيار الانتقال داخل المنصة من قيود الأمان.',
            riskLevel: 'blocked',
            requiresConfirmation: false,
          };
          setPendingPlan({ command: trimmed, plan: blocked });
          setAssistantReply(blocked.reason);
          speakArabic(blocked.reason, voiceReplyEnabled);
          appendLog({ command: trimmed, title: blocked.displayTitle, status: 'blocked', reason: blocked.reason });
          return;
        }

        if (data.intent === 'call_prompt' && !allowDialer) {
          const blocked: VoiceActionPlan = {
            intent: 'blocked',
            displayTitle: 'تجهيز الاتصال الهاتفي موقوف',
            reason: 'خيار فتح شاشة الاتصال معطّل افتراضياً للحماية. فعّله من قائمة القيود إن أردت.',
            riskLevel: 'blocked',
            requiresConfirmation: false,
          };
          setPendingPlan({ command: trimmed, plan: blocked });
          setAssistantReply(blocked.reason);
          speakArabic(blocked.reason, voiceReplyEnabled);
          appendLog({ command: trimmed, title: blocked.displayTitle, status: 'blocked', reason: blocked.reason });
          return;
        }

        if (data.intent === 'blocked') {
          setPendingPlan({ command: trimmed, plan: data });
          setAssistantReply(data.reason);
          speakArabic('تم حظر هذا الأمر بالقيود الأمنية.', voiceReplyEnabled);
          appendLog({ command: trimmed, title: data.displayTitle, status: 'blocked', reason: data.reason });
          return;
        }

        if (data.intent === 'unknown') {
          setPendingPlan({ command: trimmed, plan: data });
          setAssistantReply(data.reason);
          speakArabic('لم أفهم الأمر بدقة، جرّب قول افتحي يوتيوب أو افتح واتساب.', voiceReplyEnabled);
          return;
        }

        const dest = buildSafeDestination(data, allowDialer);
        setPendingPlan({ command: trimmed, plan: data });

        // Fast verified auto-launch mode (strictly for verified allowlisted apps & internal views!)
        if (fastMode && dest.kind === 'internal' && data.internalView) {
          const msg = `حاضر، جاري ${data.displayTitle}.`;
          setAssistantReply(msg);
          speakArabic(msg, voiceReplyEnabled);
          appendLog({ command: trimmed, title: data.displayTitle, status: 'approved', reason: 'فتح سريع للتطبيق الداخلي (مسموح).' });
          onSelectView(data.internalView);
          return;
        }

        if (fastMode && dest.kind === 'external' && dest.href && data.riskLevel === 'low') {
          const msg = `حاضر، جاري ${data.displayTitle}.`;
          setAssistantReply(msg);
          speakArabic(msg, voiceReplyEnabled);
          appendLog({ command: trimmed, title: data.displayTitle, status: 'approved', reason: 'فتح سريع لتطبيق موثّق في قائمتك.' });
          triggerAnchorLaunch(dest.href);
          return;
        }

        const confirmMsg = `تم تجهيز «${data.displayTitle}». اضغط موافقة وفتح للمتابعة بأمان.`;
        setAssistantReply(confirmMsg);
        speakArabic(confirmMsg, voiceReplyEnabled);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'حدث خطأ أثناء تحليل الأمر.';
        setErrorMsg(msg);
      } finally {
        setLoading(false);
      }
    },
    [allowedIds, allowDialer, allowInternal, appendLog, fastMode, onSelectView, voiceReplyEnabled]
  );

  const startRecognitionCycle = useCallback(() => {
    const Ctor = getSpeechCtor();
    if (!Ctor) {
      setErrorMsg('متصفحك لا يدعم التعرّف الصوتي المباشر. استخدم الكتابة أو Chrome على أندرويد.');
      setLiveMode(false);
      return;
    }

    transcriptRef.current = '';
    const rec = new Ctor();
    rec.lang = 'ar-SA';
    rec.continuous = false;
    rec.interimResults = true;

    rec.onresult = (ev: SpeechRecognitionEventLike) => {
      let combined = '';
      for (let i = 0; i < ev.results.length; i += 1) {
        combined += ev.results[i][0]?.transcript || '';
      }
      transcriptRef.current = combined.trim();
      setCommandText(combined.trim());
    };

    rec.onerror = (ev: SpeechRecognitionErrorEventLike) => {
      setListening(false);
      if (ev.error === 'not-allowed') {
        setErrorMsg('يرجى السماح بصلاحية الميكروفون من إعدادات المتصفح.');
        setLiveMode(false);
      }
    };

    rec.onend = () => {
      setListening(false);
      const finalSpoken = transcriptRef.current.trim();
      if (finalSpoken) {
        void analyzeCommand(finalSpoken).finally(() => {
          if (liveModeRef.current) {
            window.setTimeout(() => {
              if (liveModeRef.current) startRecognitionCycle();
            }, 1300);
          }
        });
      } else if (liveModeRef.current) {
        window.setTimeout(() => {
          if (liveModeRef.current) startRecognitionCycle();
        }, 600);
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch {
      setListening(false);
    }
  }, [analyzeCommand]);

  const toggleListening = () => {
    if (listening || liveMode) {
      setLiveMode(false);
      liveModeRef.current = false;
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
      setListening(false);
      return;
    }
    setErrorMsg(null);
    setLiveMode(true);
    liveModeRef.current = true;
    startRecognitionCycle();
  };

  const toggleAppAllowed = (id: string) => {
    setAllowedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const destination = useMemo(() => {
    if (!pendingPlan) return { kind: 'none' as const };
    return buildSafeDestination(pendingPlan.plan, allowDialer);
  }, [pendingPlan, allowDialer]);

  const handleConfirmApproved = () => {
    if (!pendingPlan) return;
    appendLog({
      command: pendingPlan.command,
      title: pendingPlan.plan.displayTitle,
      status: 'approved',
      reason: 'تم الفتح بموافقتك الصريحة.',
    });
    if (destination.kind === 'internal' && pendingPlan.plan.internalView) {
      const target = pendingPlan.plan.internalView;
      setPendingPlan(null);
      onSelectView(target);
      return;
    }
    setPendingPlan(null);
  };

  const handleCancelPending = () => {
    if (!pendingPlan) return;
    appendLog({
      command: pendingPlan.command,
      title: pendingPlan.plan.displayTitle,
      status: 'cancelled',
      reason: 'تم الإلغاء قبل التنفيذ.',
    });
    setPendingPlan(null);
  };

  const copyTermuxCmd = async () => {
    try {
      await navigator.clipboard.writeText('node termux/addcat.mjs open youtube');
      setCopiedTermux(true);
      window.setTimeout(() => setCopiedTermux(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5 animate-card-reveal">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400 font-medium">
            <ShieldCheck className="w-4 h-4" />
            <span>الأداة رقم #251 — مساعد صوتي مباشر مقيّد وآمن للهاتف</span>
          </div>
          <h1 className="text-2xl font-display font-bold text-zinc-900 dark:text-white">
            التحكم الصوتي المباشر (مقيّد)
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            محادثة صوتية مستمرة بالعربية مع ردّ صوتي مسموع، وفتح مباشر للتطبيقات الموثّقة على أندرويد (مع حظر دائم لأي إجراء خطير).
          </p>
        </div>

        <div className="flex items-center gap-2 self-start">
          <button
            type="button"
            onClick={() => setVoiceReplyEnabled((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-zinc-200 dark:border-[#2A2A30] bg-white dark:bg-[#16161A] text-zinc-800 dark:text-zinc-200 cursor-pointer"
          >
            {voiceReplyEnabled ? <Volume2 className="w-3.5 h-3.5 text-emerald-500" /> : <VolumeX className="w-3.5 h-3.5 text-zinc-400" />}
            <span>{voiceReplyEnabled ? 'الرد الصوتي: يعمل' : 'الرد الصوتي: صامت'}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowGuardrails((v) => !v)}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium border border-zinc-200 dark:border-[#2A2A30] bg-white dark:bg-[#16161A] text-zinc-800 dark:text-zinc-200 cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>{showGuardrails ? 'إخفاء القيود' : 'القيود'}</span>
          </button>
        </div>
      </div>

      {/* Mode Switch Strip */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => setFastMode(true)}
          className={`text-right p-4 rounded-xl border transition-colors cursor-pointer flex items-start gap-3 ${
            fastMode
              ? 'border-emerald-500/50 bg-emerald-500/10'
              : 'border-zinc-200 dark:border-[#26262E] bg-white dark:bg-[#141418]'
          }`}
        >
          <Zap className={`w-5 h-5 shrink-0 mt-0.5 ${fastMode ? 'text-emerald-500' : 'text-zinc-400'}`} />
          <div>
            <div className="text-xs font-bold text-zinc-900 dark:text-white">
              وضع الفتح الفوري المباشر (للتطبيقات الموثقة فقط)
            </div>
            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
              يفتح يوتيوب / واتساب / الخرائط أو أقسام المنصة طوالي بمجرد قولك مع الرد الصوتي. الأفعال الخطيرة تبقى محظورة دائماً!
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setFastMode(false)}
          className={`text-right p-4 rounded-xl border transition-colors cursor-pointer flex items-start gap-3 ${
            !fastMode
              ? 'border-sky-500/50 bg-sky-500/10'
              : 'border-zinc-200 dark:border-[#26262E] bg-white dark:bg-[#141418]'
          }`}
        >
          <Lock className={`w-5 h-5 shrink-0 mt-0.5 ${!fastMode ? 'text-sky-500' : 'text-zinc-400'}`} />
          <div>
            <div className="text-xs font-bold text-zinc-900 dark:text-white">
              وضع التأكيد اليدوي قبل الفتح (الأكثر أماناً)
            </div>
            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
              يجهّز الرابط الموثّق ويعرض زر «موافقة وفتح» حتى تضغطه أنت بيدك قبل مغادرة الصفحة.
            </div>
          </div>
        </button>
      </div>

      {/* Main Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className={`${showGuardrails ? 'lg:col-span-7' : 'lg:col-span-12'} space-y-4`}>
          {/* Live Voice Orb Card */}
          <div className="glass-panel rounded-2xl p-6 space-y-5">
            <div className="flex flex-col items-center text-center gap-3.5 py-2">
              <button
                type="button"
                onClick={toggleListening}
                disabled={loading}
                aria-label={liveMode ? 'إيقاف المحادثة الصوتية' : 'بدء المحادثة الصوتية المباشرة'}
                className={`w-24 h-24 rounded-full flex items-center justify-center transition-all cursor-pointer border-2 ${
                  listening || liveMode
                    ? 'bg-emerald-600 border-emerald-300 text-white shadow-xl shadow-emerald-600/35 scale-105'
                    : 'bg-zinc-900 dark:bg-zinc-100 border-zinc-700 dark:border-zinc-300 text-white dark:text-zinc-950 hover:scale-105'
                } disabled:opacity-60`}
              >
                {listening || liveMode ? <MicOff className="w-9 h-9" /> : <Mic className="w-9 h-9" />}
              </button>

              <div className="space-y-1 max-w-md">
                <div className="text-sm font-bold text-zinc-900 dark:text-white">
                  {listening
                    ? 'أستمع لك الآن... تحدّث'
                    : liveMode
                    ? 'المحادثة الصوتية المباشرة مفعّلة'
                    : loading
                    ? 'جارٍ تنفيذ وفحص أمرك...'
                    : speechSupported
                    ? 'اضغط لبدء التحكم الصوتي المباشر'
                    : 'اكتب أمرك بالأسفل (الصوت غير مدعوم بهذا المتصفح)'}
                </div>
                <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                  {assistantReply}
                </p>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void analyzeCommand(commandText);
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={commandText}
                onChange={(e) => setCommandText(e.target.value)}
                placeholder="مثال: افتحي يوتيوب، ابحث في يوتيوب عن قران، افتح صانع 3D..."
                className="flex-1 px-4 py-2.5 rounded-xl text-sm bg-zinc-100 dark:bg-[#17171C] border border-zinc-200 dark:border-[#292930] text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-400 dark:focus:border-zinc-500"
              />
              <button
                type="submit"
                disabled={loading || !commandText.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-medium bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:opacity-90 disabled:opacity-40 cursor-pointer shrink-0"
              >
                <Send className="w-4 h-4" />
                <span>نفّذ</span>
              </button>
            </form>

            <div className="flex flex-wrap gap-2">
              {QUICK_COMMANDS.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => {
                    setCommandText(sample);
                    void analyzeCommand(sample);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs border transition-colors cursor-pointer ${
                    sample.includes('احذف')
                      ? 'border-rose-500/30 text-rose-600 dark:text-rose-400 bg-rose-500/5 hover:bg-rose-500/10'
                      : 'border-zinc-200 dark:border-[#282830] text-zinc-700 dark:text-zinc-300 bg-zinc-50 dark:bg-[#16161B] hover:bg-zinc-100 dark:hover:bg-[#1F1F26]'
                  }`}
                >
                  {sample}
                </button>
              ))}
            </div>

            {errorMsg && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
                {errorMsg}
              </div>
            )}
          </div>

          {/* Result / Confirmation / Direct Fallback Card */}
          {pendingPlan && (
            <div
              className={`rounded-2xl border p-5 space-y-4 ${
                pendingPlan.plan.intent === 'blocked'
                  ? 'border-rose-500/40 bg-rose-500/5'
                  : pendingPlan.plan.intent === 'unknown'
                  ? 'border-amber-500/40 bg-amber-500/5'
                  : 'border-emerald-500/40 bg-emerald-500/5'
              }`}
            >
              <div className="flex items-start gap-3">
                {pendingPlan.plan.intent === 'blocked' ? (
                  <ShieldAlert className="w-6 h-6 text-rose-500 shrink-0 mt-0.5" />
                ) : pendingPlan.plan.intent === 'unknown' ? (
                  <ShieldAlert className="w-6 h-6 text-amber-500 shrink-0 mt-0.5" />
                ) : (
                  <CheckCircle2 className="w-6 h-6 text-emerald-500 shrink-0 mt-0.5" />
                )}
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="text-[11px] font-mono text-zinc-500">
                    الأمر: «{pendingPlan.command}»
                  </div>
                  <h2 className="text-base font-display font-bold text-zinc-900 dark:text-white">
                    {pendingPlan.plan.displayTitle}
                  </h2>
                  <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
                    {pendingPlan.plan.reason}
                  </p>
                  {destination.label && (
                    <div
                      className="inline-flex items-center gap-1.5 mt-1 px-2.5 py-1 rounded-md bg-white/80 dark:bg-[#141418] border border-zinc-200 dark:border-[#292930] text-[11px] font-mono text-zinc-700 dark:text-zinc-300"
                      dir="ltr"
                    >
                      <span>{destination.label}</span>
                    </div>
                  )}
                </div>
              </div>

              {pendingPlan.plan.intent !== 'blocked' &&
                pendingPlan.plan.intent !== 'unknown' &&
                destination.kind !== 'none' && (
                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    {destination.kind === 'external' && destination.href && (
                      <a
                        href={destination.href}
                        target={destination.href.startsWith('intent:') ? undefined : '_blank'}
                        rel="noopener noreferrer"
                        onClick={handleConfirmApproved}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>{fastMode ? 'فتح الآن (إذا لم يفتح تلقائياً)' : 'موافقة وفتح التطبيق الآن'}</span>
                      </a>
                    )}
                    {destination.kind === 'external' &&
                      destination.fallbackHref &&
                      destination.fallbackHref !== destination.href && (
                        <a
                          href={destination.fallbackHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={handleConfirmApproved}
                          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium border border-zinc-300 dark:border-[#32323A] text-zinc-700 dark:text-zinc-200"
                        >
                          <span>فتح نسخة الويب</span>
                        </a>
                      )}
                    {destination.kind === 'tel' && destination.href && (
                      <a
                        href={destination.href}
                        onClick={handleConfirmApproved}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        <span>موافقة وفتح الاتصال</span>
                      </a>
                    )}
                    {destination.kind === 'internal' && (
                      <button
                        type="button"
                        onClick={handleConfirmApproved}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors cursor-pointer"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>موافقة والانتقال داخل المنصة</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleCancelPending}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border border-zinc-300 dark:border-[#32323A] text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-[#1E1E24] cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>إلغاء</span>
                    </button>
                  </div>
                )}
            </div>
          )}

          {/* Termux Real Native Android Launcher Info */}
          <div className="glass-panel rounded-2xl p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 font-semibold text-zinc-900 dark:text-white">
                <Terminal className="w-4 h-4 text-emerald-500" />
                <span>فتح حقيقي مباشر على أندرويد عبر Termux</span>
              </span>
              <button
                type="button"
                onClick={() => void copyTermuxCmd()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-[#2A2A32] text-[11px] text-zinc-600 dark:text-zinc-300 cursor-pointer"
              >
                {copiedTermux ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                <span>{copiedTermux ? 'تم النسخ' : 'نسخ'}</span>
              </button>
            </div>
            <p className="text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
              المتصفح وحده لا يستطيع التحكم بنظام أندرويد الداخلي أو الضغط داخل التطبيقات الأخرى. لفتح أي تطبيق مباشرة من جهازك عبر Termux استخدم:
            </p>
            <code
              dir="ltr"
              className="block px-3 py-2 rounded-lg bg-zinc-950 text-emerald-400 font-mono text-[11px] overflow-x-auto"
            >
              node termux/addcat.mjs open youtube
            </code>
          </div>

          {/* Action Log */}
          <div className="glass-panel rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-[#222226] flex items-center justify-between">
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-white">
                سجل الأوامر والقيود ({logs.length})
              </h2>
              {logs.length > 0 && (
                <button
                  type="button"
                  onClick={() => setLogs([])}
                  className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-rose-500 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>مسح</span>
                </button>
              )}
            </div>

            {logs.length === 0 ? (
              <div className="p-6 text-center text-xs text-zinc-500">
                لا توجد أوامر مسجلة بعد.
              </div>
            ) : (
              <div className="divide-y divide-zinc-200/70 dark:divide-[#1F1F24] max-h-72 overflow-y-auto">
                {logs.map((item) => (
                  <div key={item.id} className="px-5 py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
                        {item.title}
                      </div>
                      <div className="text-[11px] text-zinc-500 truncate">
                        «{item.command}» — {item.reason}
                      </div>
                    </div>
                    <span
                      className={`text-[10px] font-medium px-2 py-0.5 rounded-md shrink-0 ${
                        item.status === 'approved'
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                          : item.status === 'blocked'
                          ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                          : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      {item.status === 'approved'
                        ? 'مُنفّذ'
                        : item.status === 'blocked'
                        ? 'محظور'
                        : 'ملغى'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Guardrails Column */}
        {showGuardrails && (
          <div className="lg:col-span-5 space-y-4">
            <div className="glass-panel rounded-2xl p-5 space-y-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-500" />
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-white">
                  قيود الأمان
                </h2>
              </div>

              <div className="space-y-2.5 text-xs">
                <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-zinc-50 dark:bg-[#16161B] border border-zinc-200 dark:border-[#26262E] cursor-pointer">
                  <div>
                    <div className="font-medium text-zinc-900 dark:text-zinc-100">
                      التنقل داخل أدوات المنصة
                    </div>
                    <div className="text-[11px] text-zinc-500">مثل «افتح صانع 3D» أو «افتح الماسح»</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={allowInternal}
                    onChange={(e) => setAllowInternal(e.target.checked)}
                    className="w-4 h-4 accent-emerald-600 cursor-pointer"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-zinc-50 dark:bg-[#16161B] border border-zinc-200 dark:border-[#26262E] cursor-pointer">
                  <div>
                    <div className="font-medium text-zinc-900 dark:text-zinc-100">
                      تجهيز رابط اتصال (tel:)
                    </div>
                    <div className="text-[11px] text-zinc-500">مغلق افتراضياً للحماية</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={allowDialer}
                    onChange={(e) => setAllowDialer(e.target.checked)}
                    className="w-4 h-4 accent-emerald-600 cursor-pointer"
                  />
                </label>
              </div>
            </div>

            <div className="glass-panel rounded-2xl p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Ban className="w-4 h-4 text-rose-500" />
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-white">
                  أفعال محظورة نهائياً (غير قابلة للتعطيل)
                </h2>
              </div>
              <ul className="space-y-2 text-xs text-zinc-600 dark:text-zinc-400">
                {BLOCKED_RULES.map((rule) => (
                  <li key={rule} className="flex items-start gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-500 mt-1.5 shrink-0" />
                    <span>{rule}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="glass-panel rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-white">
                  التطبيقات المسموح فتحها
                </h2>
                <span className="text-[11px] font-mono tabular-nums text-zinc-500">
                  {allowedIds.length} / {VERIFIED_APPS.length}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 max-h-72 overflow-y-auto pl-1">
                {VERIFIED_APPS.map((app) => {
                  const enabled = allowedIds.includes(app.id);
                  return (
                    <button
                      key={app.id}
                      type="button"
                      onClick={() => toggleAppAllowed(app.id)}
                      className={`px-3 py-2 rounded-xl border text-right transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                        enabled
                          ? 'border-emerald-500/30 bg-emerald-500/10 text-zinc-900 dark:text-zinc-100'
                          : 'border-zinc-200 dark:border-[#26262E] bg-zinc-50 dark:bg-[#141418] text-zinc-400 line-through'
                      }`}
                    >
                      <span className="text-xs font-medium truncate">{app.label}</span>
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          enabled ? 'bg-emerald-500' : 'bg-zinc-400 dark:bg-zinc-600'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
