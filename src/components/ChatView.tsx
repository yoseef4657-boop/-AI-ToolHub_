import React, { useEffect, useRef, useState } from 'react';
import {
  Send,
  Square,
  Copy,
  Check,
  RotateCcw,
  ArrowUp,
  ImagePlus,
  Download,
  Globe,
  Search,
  ExternalLink,
  Eye,
  Code2,
  X,
  ArrowUpRight,
  Paperclip,
  Wand2,
} from 'lucide-react';
import type { ChatMessage, DeconstructReport, SavedWebProject, SearchLinkItem } from '../types';
import { MadarLogo } from './MadarLogo';
import { MarkdownView } from './MarkdownView';
import { compressImageFile, type CompressedChatImage } from '../lib/imageCompress';
import { ChatImageStudioModal, type StudioResultImage } from './ChatImageStudioModal';

interface ChatViewProps {
  messages: ChatMessage[];
  onChangeMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  onOpenAppInStudio: (project: SavedWebProject, analysis?: DeconstructReport) => void;
}

type ChatComposerMode = 'auto' | 'search' | 'app' | 'image';

const THINKING_PHRASES = [
  'يفكّر...',
  'يحلّل طلبك...',
  'يرتّب الإجابة...',
  'يجهّز الرد...',
];

const STARTER_PROMPTS = [
  'ابحث في جوجل ويوتيوب عن تعلم تصميم واجهات الويب الحديثة',
  'اصنع لي تطبيق قائمة مهام احترافي مع بحث وحفظ محلي',
  'الصق رابط أي موقع أو يوتيوب لتحليله وبناء تطبيق مشابه فوراً',
  'ارسم منظر جبال عند الغروب بألوان هادئة',
];

const ASPECT_OPTIONS: Array<{ id: '1:1' | '16:9' | '9:16'; label: string }> = [
  { id: '1:1', label: 'مربع 1:1' },
  { id: '16:9', label: 'عريض 16:9' },
  { id: '9:16', label: 'عمودي 9:16' },
];

function extractUrl(text: string): string | null {
  const m = text.match(/https?:\/\/[^\s<>"{}|\\^`[\]]+/i);
  return m ? m[0].replace(/[),.;:!?]+$/, '') : null;
}

function detectAppBuildIntent(text: string): boolean {
  const t = text.trim();
  const hasUrl = Boolean(extractUrl(t));
  const buildWords =
    /(?:اصنع|ابني|ابنِ|اعمل|انشئ|أنشئ|سوي|سوّي|طور|طوّر|استنسخ|انسخ|مشابه|مثل\s+هذا|مثل\s+الموقع|حوّل|حول)\s+(?:لي\s+)?(?:تطبيق|موقع|صفحة|متصفح|برنامج|أداة|نظام|واجهة|نسخة|مثله)/i;
  if (buildWords.test(t)) return true;
  if (hasUrl && /(?:حلل|حلّل|فكك|فكّك|اصنع|ابني|انسخ|استنسخ|مشابه|مثله|build|clone|make|create)/i.test(t)) {
    return true;
  }
  return false;
}

function downloadDataUrl(url: string, filename: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
}

function downloadHtmlFile(html: string, title: string) {
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${title.replace(/[^\p{L}\p{N}_-]+/gu, '_') || 'addcat-app'}.html`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function downloadSvgAsPng(
  dataUrl: string,
  filename: string,
  aspectRatio: '1:1' | '16:9' | '9:16' = '1:1'
) {
  const width = aspectRatio === '16:9' ? 1280 : aspectRatio === '9:16' ? 720 : 1024;
  const height = aspectRatio === '16:9' ? 720 : aspectRatio === '9:16' ? 1280 : 1024;

  const img = new Image();
  img.crossOrigin = 'anonymous';
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('PNG export failed'));
    img.src = dataUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.drawImage(img, 0, 0, width, height);

  downloadDataUrl(canvas.toDataURL('image/png'), filename);
}

const SOURCE_LABELS: Record<SearchLinkItem['source'], string> = {
  google: 'Google',
  youtube: 'YouTube',
  web: 'GitHub',
};

export const ChatView: React.FC<ChatViewProps> = ({
  messages,
  onChangeMessages,
  onOpenAppInStudio,
}) => {
  const [input, setInput] = useState('');
  const [composerMode, setComposerMode] = useState<ChatComposerMode>('auto');
  const [aspectRatio, setAspectRatio] = useState<'1:1' | '16:9' | '9:16'>('1:1');

  const [isThinking, setIsThinking] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [workingEngine, setWorkingEngine] = useState<'text' | 'image' | 'search' | 'app'>('text');
  const [workingLabel, setWorkingLabel] = useState('');
  const [liveAppLines, setLiveAppLines] = useState(0);
  const [liveAppTitle, setLiveAppTitle] = useState('');
  const [liveAppAnalysis, setLiveAppAnalysis] = useState<DeconstructReport | null>(null);
  const [expandedPreviewIds, setExpandedPreviewIds] = useState<Record<string, boolean>>({});
  const [thinkingIdx, setThinkingIdx] = useState(0);

  const [error, setError] = useState('');
  const [lastFailedPrompt, setLastFailedPrompt] = useState('');
  const [lastFailedMode, setLastFailedMode] = useState<ChatComposerMode>('auto');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [attachedImage, setAttachedImage] = useState<CompressedChatImage | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [imageStudioOpen, setImageStudioOpen] = useState(false);
  const [studioInitImage, setStudioInitImage] = useState<string | null>(null);
  const [studioInitTitle, setStudioInitTitle] = useState<string>('');

  const openImageStudio = (url?: string | null, title?: string) => {
    setStudioInitImage(url || null);
    setStudioInitTitle(title || '');
    setImageStudioOpen(true);
  };

  const handleStudioResultToChat = (result: StudioResultImage) => {
    const newMsg: ChatMessage = {
      id: `a-img-${Date.now()}`,
      role: 'assistant',
      content: result.caption || result.title,
      createdAt: Date.now(),
      kind: 'image',
      imageUrl: result.dataUrl,
      imageTitle: result.title,
      aspectRatio: result.aspectRatio,
    };
    onChangeMessages((prev) => [...prev, newMsg]);
  };

  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messagesRef = useRef<ChatMessage[]>(messages);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    if (!isThinking || workingLabel) {
      setThinkingIdx(0);
      return;
    }
    const timer = window.setInterval(() => {
      setThinkingIdx((prev) => (prev + 1) % THINKING_PHRASES.length);
    }, 950);
    return () => window.clearInterval(timer);
  }, [isThinking, workingLabel]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
  }, [input]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, isThinking, liveAppLines]);

  const handleStop = () => {
    abortRef.current?.abort();
    setIsThinking(false);
    setIsStreaming(false);
    setWorkingLabel('');
    setLiveAppLines(0);
    setLiveAppTitle('');
    setLiveAppAnalysis(null);
  };

  const handleNewChat = () => {
    handleStop();
    onChangeMessages([]);
    setError('');
    setLastFailedPrompt('');
    setInput('');
    setComposerMode('auto');
    inputRef.current?.focus();
  };

  const runLiveAppFromChat = async (
    text: string,
    assistantId: string,
    controller: AbortController
  ) => {
    const foundUrl = extractUrl(text);
    setWorkingEngine('app');
    setWorkingLabel(
      foundUrl
        ? 'يفحص الرابط ويبدأ التحليل والبناء بالتوازي...'
        : 'يحلّل الفكرة ويبني التطبيق الآن...'
    );
    setLiveAppLines(0);
    setLiveAppTitle('');
    setLiveAppAnalysis(null);

    const res = await fetch('/api/ai/build-from-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        url: foundUrl || undefined,
        prompt: text,
        mode: 'app',
      }),
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || 'تعذّر بناء التطبيق حالياً.');
    }

    const reader = res.body?.getReader();
    if (!reader) throw new Error('لم يصل البث من الخادم.');

    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let gotDone = false;
    let streamError: string | null = null;

    const processBlock = (block: string) => {
      for (const rawLine of block.split('\n')) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const rawJson = line.slice(5).trim();
        if (!rawJson) continue;

        let payload: {
          error?: string;
          label?: string;
          progress?: boolean;
          lines?: number;
          title?: string;
          analysisReady?: boolean;
          report?: DeconstructReport;
          done?: boolean;
          result?: { title: string; summary: string; html: string };
          analysis?: DeconstructReport | null;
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
        if (payload.label) setWorkingLabel(payload.label);
        if (payload.analysisReady && payload.report) {
          setLiveAppAnalysis(payload.report);
        }
        if (payload.progress) {
          if (typeof payload.lines === 'number') setLiveAppLines(payload.lines);
          if (payload.title) setLiveAppTitle(payload.title);
        }
        if (payload.done && payload.result?.html) {
          gotDone = true;
          const project: SavedWebProject = {
            id: `proj-${Date.now()}`,
            mode: 'app',
            title: payload.result.title,
            summary: payload.result.summary,
            prompt: text,
            html: payload.result.html,
            updatedAt: Date.now(),
          };
          setIsThinking(false);
          onChangeMessages((prev) => [
            ...prev,
            {
              id: assistantId,
              role: 'assistant',
              content: payload.result!.summary || payload.result!.title,
              createdAt: Date.now(),
              kind: 'app',
              appProject: project,
              analysisReport: payload.analysis || liveAppAnalysis || undefined,
            },
          ]);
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
        processBlock(chunk);
        if (streamError) throw new Error(streamError);
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) {
      processBlock(buffer);
      if (streamError) throw new Error(streamError);
    }

    if (!gotDone) {
      throw new Error('لم يكتمل بناء التطبيق. يرجى إعادة المحاولة.');
    }
  };

  const handlePickChatImage = async (file: File | null | undefined) => {
    if (!file) return;
    setError('');
    try {
      const compressed = await compressImageFile(file);
      setAttachedImage(compressed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر إرفاق الصورة.');
    }
  };

  const sendMessage = async (
    textOverride?: string,
    isRetry = false,
    modeOverride?: ChatComposerMode
  ) => {
    const rawText = (textOverride ?? input).trim();
    const pendingImg = !isRetry ? attachedImage : null;
    if ((!rawText && !pendingImg) || isStreaming || isThinking) return;
    const text = rawText || 'صف وحلّل هذه الصورة بالتفصيل.';

    const selectedMode: ChatComposerMode = modeOverride ?? composerMode;
    const shouldBuildApp =
      !pendingImg && (selectedMode === 'app' || (selectedMode === 'auto' && detectAppBuildIntent(text)));

    setError('');
    setLastFailedPrompt('');
    if (!isRetry) {
      setInput('');
      setAttachedImage(null);
    }

    const currentHistory = messagesRef.current;
    let nextHistory: ChatMessage[];

    if (
      isRetry &&
      currentHistory.length > 0 &&
      currentHistory[currentHistory.length - 1].role === 'user'
    ) {
      nextHistory = currentHistory;
    } else {
      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        content: rawText || 'صورة مرفقة',
        createdAt: Date.now(),
        kind: shouldBuildApp ? 'app' : selectedMode === 'image' ? 'image' : 'text',
        attachmentUrl: pendingImg?.dataUrl,
      };
      nextHistory = [...currentHistory, userMsg];
      onChangeMessages(nextHistory);
    }

    const assistantId = `a-${Date.now() + 1}`;
    setIsThinking(true);
    setIsStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      if (shouldBuildApp) {
        await runLiveAppFromChat(text, assistantId, controller);
        return;
      }

      setWorkingEngine(
        selectedMode === 'image' ? 'image' : selectedMode === 'search' ? 'search' : 'text'
      );
      setWorkingLabel(
        selectedMode === 'image'
          ? pendingImg
            ? 'يعدّل الصورة بالذكاء الاصطناعي...'
            : 'يولّد الصورة بالذكاء الاصطناعي...'
          : selectedMode === 'search'
          ? 'يجهّز البحث وروابط Google وYouTube...'
          : ''
      );

      let accumulated = '';
      let addedAssistant = false;
      let gotImage = false;
      let capturedLinks: SearchLinkItem[] = [];
      let streamError: string | null = null;

      const processEventBlock = (block: string) => {
        for (const rawLine of block.split('\n')) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const rawJson = line.slice(5).trim();
          if (!rawJson) continue;

          let payload: {
            error?: string;
            engine?: 'text' | 'image' | 'search';
            label?: string;
            delta?: string;
            done?: boolean;
            kind?: 'text' | 'image';
            searchLinks?: SearchLinkItem[];
            image?: {
              title: string;
              caption: string;
              dataUrl: string;
              aspectRatio: '1:1' | '16:9' | '9:16';
            };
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
          if (payload.engine) setWorkingEngine(payload.engine);
          if (typeof payload.label === 'string' && payload.label) {
            setWorkingLabel(payload.label);
          }
          if (Array.isArray(payload.searchLinks) && payload.searchLinks.length > 0) {
            capturedLinks = payload.searchLinks;
          }
          if (payload.kind === 'image' && payload.image?.dataUrl) {
            gotImage = true;
            setIsThinking(false);
            const img = payload.image;
            onChangeMessages((prev) => [
              ...prev,
              {
                id: assistantId,
                role: 'assistant',
                content: img.caption || img.title,
                createdAt: Date.now(),
                kind: 'image',
                imageUrl: img.dataUrl,
                imageTitle: img.title,
                aspectRatio: img.aspectRatio,
              },
            ]);
            return;
          }
          if (typeof payload.delta === 'string' && payload.delta.length > 0) {
            setIsThinking(false);
            accumulated += payload.delta;
            const snapshot = accumulated;
            if (!addedAssistant) {
              addedAssistant = true;
              onChangeMessages((prev) => [
                ...prev,
                {
                  id: assistantId,
                  role: 'assistant',
                  content: snapshot,
                  createdAt: Date.now(),
                  kind: 'text',
                  searchLinks: capturedLinks.length > 0 ? capturedLinks : undefined,
                },
              ]);
            } else {
              onChangeMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? {
                        ...m,
                        content: snapshot,
                        searchLinks: capturedLinks.length > 0 ? capturedLinks : m.searchLinks,
                      }
                    : m
                )
              );
            }
          }
        }
      };

      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          mode: selectedMode,
          aspectRatio,
          attachment: pendingImg
            ? { data: pendingImg.base64, mimeType: pendingImg.mimeType }
            : undefined,
          messages: nextHistory.map((m) => ({
            role: m.role,
            content: m.content,
            kind: m.kind,
          })),
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'تعذّر إرسال الرسالة حالياً.');
      }

      const reader = res.body?.getReader();
      if (!reader) throw new Error('لم يصل بث الرد من الخادم.');

      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const parts = buffer.split('\n\n');
        buffer = parts.pop() || '';

        for (const chunk of parts) {
          processEventBlock(chunk);
          if (streamError) throw new Error(streamError);
        }
      }

      buffer += decoder.decode();
      if (buffer.trim()) {
        processEventBlock(buffer);
        if (streamError) throw new Error(streamError);
      }

      if (!gotImage && !accumulated.trim()) {
        throw new Error('لم يصل رد من الخادم. اضغط إعادة المحاولة.');
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setError(err instanceof Error ? err.message : 'حدث خطأ أثناء التنفيذ.');
        setLastFailedPrompt(text);
        setLastFailedMode(selectedMode);
      }
    } finally {
      setIsThinking(false);
      setIsStreaming(false);
      setWorkingLabel('');
      setLiveAppLines(0);
      setLiveAppTitle('');
      setLiveAppAnalysis(null);
      abortRef.current = null;
    }
  };

  const handleCopy = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const isEmpty = messages.length === 0 && !isThinking;
  const activeStatusText = workingLabel || THINKING_PHRASES[thinkingIdx];

  return (
    <div className="h-[calc(100vh-3.5rem)] lg:h-screen flex flex-col bg-[var(--bg-canvas)]">
      {/* Minimal opaque Top Bar */}
      <div className="h-16 px-4 sm:px-8 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <MadarLogo size={24} className="shrink-0" />
          <span className="font-display font-semibold text-sm text-[var(--text-primary)] truncate">
            محادثة Add كات اي اي
          </span>
        </div>

        {messages.length > 0 && (
          <button
            type="button"
            onClick={handleNewChat}
            className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-[var(--radius-sm)] text-xs font-medium btn-secondary cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            محادثة جديدة
          </button>
        )}
      </div>

      {/* Scrollable Chat Viewport */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-8">
        {isEmpty ? (
          <div className="h-full max-w-2xl mx-auto flex flex-col items-center justify-center text-center py-12 space-y-8 animate-card-reveal">
            <MadarLogo size={48} />

            <div className="space-y-2.5">
              <h1 className="text-2xl sm:text-3xl font-display font-bold text-[var(--text-primary)] tracking-tight">
                من أين نبدأ؟
              </h1>
              <p className="text-sm sm:text-[15px] text-[var(--text-secondary)] max-w-md mx-auto leading-relaxed">
                محادثة مباشرة، بحث ويب مع مصادر، تحليل روابط وبناء تطبيقات، وتوليد رسومات.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full pt-2">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => {
                    if (prompt.includes('الصق رابط')) {
                      setComposerMode('app');
                      setInput('https://');
                      inputRef.current?.focus();
                    } else {
                      void sendMessage(prompt);
                    }
                  }}
                  className="text-right px-4 py-3.5 rounded-[var(--radius-md)] surface-panel surface-interactive text-[13px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer leading-relaxed"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="max-w-3xl mx-auto py-6 space-y-6">
            {messages.map((msg, idx) => {
              const isLast = idx === messages.length - 1;
              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="flex justify-start">
                    <div className="max-w-[85%] sm:max-w-[75%] rounded-2xl rounded-tr-sm bg-zinc-200/80 dark:bg-[#1E1E24] border border-zinc-300/70 dark:border-zinc-700/60 px-4 py-3 text-sm leading-relaxed text-zinc-900 dark:text-zinc-100 whitespace-pre-wrap break-words space-y-2">
                      {msg.attachmentUrl && (
                        <div className="space-y-1.5">
                          <button
                            type="button"
                            onClick={() => setLightboxUrl(msg.attachmentUrl || null)}
                            className="block rounded-xl overflow-hidden border border-zinc-300/60 dark:border-zinc-700/70 cursor-pointer"
                          >
                            <img
                              src={msg.attachmentUrl}
                              alt="صورة مرفقة"
                              className="max-h-60 max-w-full object-cover block"
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => openImageStudio(msg.attachmentUrl || null, msg.content)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border border-zinc-300/80 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-300/50 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                          >
                            <Wand2 className="w-3 h-3" />
                            تعديل AI
                          </button>
                        </div>
                      )}
                      {msg.content && <div>{msg.content}</div>}
                    </div>
                  </div>
                );
              }

              // Live Built App Card inside Chat
              if (msg.kind === 'app' && msg.appProject) {
                const proj = msg.appProject;
                const isExpanded = Boolean(expandedPreviewIds[msg.id]);
                const lineCount = proj.html ? proj.html.split('\n').length : 0;
                return (
                  <div key={msg.id} className="flex items-start gap-3.5 animate-card-reveal">
                    <div className="mt-1 shrink-0">
                      <MadarLogo size={28} />
                    </div>
                    <div className="flex-1 min-w-0 rounded-2xl border border-zinc-200 dark:border-[#262630] bg-white dark:bg-[#111116] overflow-hidden shadow-sm">
                      <div className="p-4 space-y-2.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 space-y-1">
                            <h3 className="text-sm font-display font-bold text-zinc-900 dark:text-white truncate">
                              {proj.title}
                            </h3>
                            <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                              {proj.summary}
                            </p>
                          </div>
                          <span className="text-[11px] font-mono text-zinc-500 tabular-nums shrink-0">
                            {lineCount} سطر
                          </span>
                        </div>

                        {msg.analysisReport?.components && msg.analysisReport.components.length > 0 && (
                          <div className="pt-2 border-t border-zinc-100 dark:border-[#1E1E26] text-[11px] text-zinc-500 leading-relaxed">
                            <span className="font-medium text-zinc-700 dark:text-zinc-300">
                              التحليل:{' '}
                            </span>
                            {msg.analysisReport.components.slice(0, 4).join(' · ')}
                          </div>
                        )}

                        <div className="flex items-center gap-2 flex-wrap pt-1">
                          <button
                            type="button"
                            onClick={() => onOpenAppInStudio(proj, msg.analysisReport)}
                            className="btn-future-primary px-3.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Code2 className="w-3.5 h-3.5" />
                            فتح في الاستوديو
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedPreviewIds((prev) => ({
                                ...prev,
                                [msg.id]: !prev[msg.id],
                              }))
                            }
                            className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            {isExpanded ? 'إخفاء المعاينة' : 'معاينة مباشرة'}
                          </button>
                          <button
                            type="button"
                            onClick={() => downloadHtmlFile(proj.html, proj.title)}
                            className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            HTML
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="border-t border-zinc-200 dark:border-[#22222B] bg-white">
                          <iframe
                            title={proj.title}
                            sandbox="allow-scripts"
                            srcDoc={proj.html}
                            className="w-full h-[380px] border-0 bg-white block"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                );
              }

              // Generated Image Message
              if (msg.kind === 'image' && msg.imageUrl) {
                const safeFilename = (msg.imageTitle || 'addcat-art')
                  .replace(/[^\p{L}\p{N}_-]+/gu, '_')
                  .slice(0, 40);
                return (
                  <div key={msg.id} className="flex items-start gap-3.5 animate-card-reveal">
                    <div className="mt-1 shrink-0">
                      <MadarLogo size={28} />
                    </div>
                    <div className="flex-1 min-w-0 space-y-2.5 max-w-md">
                      <button
                        type="button"
                        onClick={() => setLightboxUrl(msg.imageUrl || null)}
                        className="block w-full overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#141418] shadow-sm cursor-pointer"
                      >
                        <img
                          src={msg.imageUrl}
                          alt={msg.imageTitle || 'رسمة مُنشأة بالذكاء الاصطناعي'}
                          referrerPolicy="no-referrer"
                          className="w-full h-auto block"
                        />
                      </button>
                      <div className="space-y-1.5 px-0.5">
                        {msg.imageTitle && (
                          <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                            {msg.imageTitle}
                          </div>
                        )}
                        <p className="text-xs text-zinc-500 dark:text-zinc-400">{msg.content}</p>
                        <div className="flex items-center gap-2 pt-0.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => openImageStudio(msg.imageUrl || null, msg.imageTitle)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:opacity-90 transition-opacity cursor-pointer"
                          >
                            <Wand2 className="w-3 h-3" />
                            تعديل AI
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              downloadSvgAsPng(
                                msg.imageUrl!,
                                `${safeFilename || 'addcat-art'}.png`,
                                msg.aspectRatio
                              ).catch(() => {})
                            }
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                          >
                            <Download className="w-3 h-3" />
                            تحميل PNG
                          </button>
                          {msg.imageUrl.startsWith('data:image/svg+xml') && (
                            <button
                              type="button"
                              onClick={() =>
                                downloadDataUrl(
                                  msg.imageUrl!,
                                  `${safeFilename || 'addcat-art'}.svg`
                                )
                              }
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                            >
                              <Download className="w-3 h-3" />
                              SVG
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              }

              // Text Assistant Message (+ Optional Google/YouTube/GitHub Search Links)
              return (
                <div key={msg.id} className="flex items-start gap-3.5">
                  <div className="mt-1 shrink-0">
                    <MadarLogo size={26} />
                  </div>
                  <div className="flex-1 min-w-0 space-y-2.5">
                    <div className="text-sm text-zinc-800 dark:text-zinc-100">
                      <MarkdownView content={msg.content} />
                      {isStreaming && isLast && (
                        <span
                          className="inline-block w-2 h-4 bg-zinc-400 dark:bg-zinc-200 align-middle mr-1 animate-cursor-blink"
                          aria-hidden="true"
                        />
                      )}
                    </div>

                    {msg.searchLinks && msg.searchLinks.length > 0 && (
                      <div className="pt-2 border-t border-zinc-200/80 dark:border-[#1E1E24] space-y-1.5">
                        <div className="text-[11px] font-medium text-zinc-500">
                          روابط بحث مباشرة
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          {msg.searchLinks.map((link) => (
                            <a
                              key={link.url}
                              href={link.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-[#24242E] bg-white dark:bg-[#121217] hover:border-zinc-400 dark:hover:border-zinc-600 transition-colors flex items-center justify-between gap-2 text-xs text-zinc-800 dark:text-zinc-200"
                            >
                              <span className="truncate font-medium">
                                {SOURCE_LABELS[link.source]}
                              </span>
                              <ExternalLink className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                            </a>
                          ))}
                        </div>
                      </div>
                    )}

                    {(!isStreaming || !isLast) && (
                      <button
                        type="button"
                        onClick={() => handleCopy(msg.id, msg.content)}
                        className="inline-flex items-center gap-1 text-[11px] text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200 transition-colors cursor-pointer"
                      >
                        {copiedId === msg.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-500" />
                            تم النسخ
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            نسخ
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Calm minimal status indicator while working */}
            {isThinking && (
              <div className="flex items-start gap-3.5 animate-card-reveal" role="status" aria-live="polite">
                <div className="relative overflow-hidden max-w-lg w-full sm:w-auto px-4 py-3 rounded-[var(--radius-md)] surface-panel space-y-2">
                  <div className="flex items-center gap-3">
                    <MadarLogo size={26} withEyes={workingEngine === 'image' || workingEngine === 'app'} className="shrink-0" />

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
                        <span className="truncate">{activeStatusText}</span>
                        <span className="inline-flex items-center gap-1 shrink-0" aria-hidden="true">
                          <span className="w-1 h-1 rounded-full bg-[var(--accent)] animate-dot-bounce" />
                          <span
                            className="w-1 h-1 rounded-full bg-[var(--accent)] animate-dot-bounce"
                            style={{ animationDelay: '180ms' }}
                          />
                          <span
                            className="w-1 h-1 rounded-full bg-[var(--accent)] animate-dot-bounce"
                            style={{ animationDelay: '360ms' }}
                          />
                        </span>
                      </div>

                      {workingEngine === 'app' && liveAppLines > 0 && (
                        <div className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
                          {liveAppTitle ? `${liveAppTitle} · ` : ''}يُكتب الكود الآن ({liveAppLines} سطر)
                        </div>
                      )}
                    </div>
                  </div>

                  {workingEngine === 'app' && liveAppAnalysis && (
                    <div className="pt-2 border-t border-[var(--border-hairline)] text-[11px] text-[var(--text-secondary)] leading-relaxed">
                      <span className="font-semibold text-[var(--text-primary)]">
                        تم التحليل: {liveAppAnalysis.appName}
                      </span>
                      {liveAppAnalysis.overview ? ` — ${liveAppAnalysis.overview.slice(0, 110)}...` : ''}
                    </div>
                  )}

                  <div className="absolute bottom-0 inset-x-0 h-[2px] bg-[var(--border-hairline)] overflow-hidden">
                    <div className="absolute inset-y-0 right-0 w-2/5 bg-[var(--accent)] animate-progress-sweep" />
                  </div>
                </div>
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-950/30 px-4 py-3 text-xs text-rose-600 dark:text-rose-200 flex items-center justify-between gap-3">
                <span>{error}</span>
                {lastFailedPrompt && (
                  <button
                    type="button"
                    onClick={() => void sendMessage(lastFailedPrompt, true, lastFailedMode)}
                    className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-700 dark:text-rose-100 font-medium shrink-0 cursor-pointer"
                  >
                    إعادة المحاولة
                  </button>
                )}
              </div>
            )}

            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {/* Bottom Smart Composer */}
      <div className="px-4 sm:px-8 pb-5 pt-2 shrink-0 bg-[var(--bg-canvas)]">
        <div className="max-w-3xl mx-auto space-y-2">
          {composerMode === 'image' && (
            <div className="flex items-center justify-between gap-2 px-1 animate-card-reveal">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] font-medium text-[var(--accent)] ml-1">
                  مقاس التصميم:
                </span>
                {ASPECT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setAspectRatio(opt.id)}
                    className={`px-2.5 py-1 rounded-[var(--radius-sm)] text-[11px] font-medium border transition-colors cursor-pointer ${
                      aspectRatio === opt.id
                        ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                        : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setComposerMode('auto')}
                aria-label="إلغاء"
                className="p-1 rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="rounded-[var(--radius-md)] surface-panel p-2 space-y-2 focus-within:border-[var(--accent)] transition-colors">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                void handlePickChatImage(e.target.files?.[0]);
                e.currentTarget.value = '';
              }}
            />

            {attachedImage && (
              <div className="flex items-center gap-2 px-1">
                <div className="relative inline-block">
                  <img
                    src={attachedImage.dataUrl}
                    alt={attachedImage.name}
                    className="h-16 w-16 rounded-xl object-cover border border-zinc-300 dark:border-zinc-700"
                  />
                  <button
                    type="button"
                    aria-label="إزالة الصورة"
                    onClick={() => setAttachedImage(null)}
                    className="absolute -top-1.5 -left-1.5 w-5 h-5 rounded-full bg-zinc-900 text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
                <span className="text-[11px] text-zinc-500 truncate max-w-[180px]">
                  {attachedImage.name}
                </span>
              </div>
            )}

            <div className="flex items-end gap-2">
              <button
                type="button"
                disabled={isStreaming || isThinking}
                onClick={() => fileInputRef.current?.click()}
                title="إرفاق صورة"
                aria-label="إرفاق صورة"
                className="w-9 h-9 rounded-xl border border-zinc-200 dark:border-[#2A2A34] text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-[#1F1F27] flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-40"
              >
                <Paperclip className="w-4 h-4" />
              </button>
              <textarea
                ref={inputRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onPaste={(e) => {
                  const items = Array.from(e.clipboardData?.items || []);
                  const imgItem = items.find((it) => it.type.startsWith('image/'));
                  if (imgItem) {
                    const f = imgItem.getAsFile();
                    if (f) {
                      e.preventDefault();
                      void handlePickChatImage(f);
                    }
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendMessage();
                  }
                }}
                placeholder={
                  attachedImage
                    ? composerMode === 'image'
                      ? 'اكتب التعديل المطلوب على الصورة (تغيير خلفية، أسلوب أنمي، إضاءة...)...'
                      : 'اكتب سؤالك عن الصورة أو اطلب تعديلها مباشرة...'
                    : composerMode === 'image'
                    ? 'صف الصورة أو الشعار الذي تريد تصميمه...'
                    : composerMode === 'search'
                    ? 'اكتب موضوع البحث في Google وYouTube وGitHub...'
                    : composerMode === 'app'
                    ? 'صف التطبيق أو الصق رابط موقع / يوتيوب لتحليله وبنائه فوراً...'
                    : 'اكتب سؤالك، أرفق صورة، اطلب البحث، أو اطلب بناء تطبيق...'
                }
                className="flex-1 bg-transparent px-2.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-500 focus:outline-none resize-none max-h-36"
              />
              {isStreaming || isThinking ? (
                <button
                  type="button"
                  onClick={handleStop}
                  aria-label="إيقاف"
                  className="w-9 h-9 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!input.trim() && !attachedImage}
                  onClick={() => void sendMessage()}
                  aria-label="إرسال"
                  className="w-9 h-9 rounded-xl bg-zinc-900 dark:bg-white disabled:opacity-35 text-white dark:text-zinc-950 flex items-center justify-center shrink-0 transition-opacity cursor-pointer"
                >
                  {messages.length === 0 ? (
                    <ArrowUp className="w-4 h-4" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 pt-1 border-t border-zinc-100 dark:border-[#202027]">
              {[
                { id: 'search' as const, label: 'بحث Google / YouTube', icon: Search },
                { id: 'app' as const, label: 'بناء من رابط أو وصف', icon: Globe },
                { id: 'image' as const, label: 'تصميم صورة', icon: ImagePlus },
              ].map((m) => {
                const Icon = m.icon;
                const active = composerMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    disabled={isStreaming || isThinking}
                    onClick={() => {
                      setComposerMode((prev) => (prev === m.id ? 'auto' : m.id));
                      inputRef.current?.focus();
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40 ${
                      active
                        ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                        : 'text-zinc-500 hover:bg-zinc-100 dark:hover:bg-[#1E1E24] hover:text-zinc-900 dark:hover:text-zinc-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{m.label}</span>
                  </button>
                );
              })}
              <button
                type="button"
                disabled={isStreaming || isThinking}
                onClick={() => openImageStudio(attachedImage?.dataUrl || null, attachedImage?.name || '')}
                className="mr-auto px-2.5 py-1 rounded-lg text-[11px] font-medium inline-flex items-center gap-1.5 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-[#1E1E24] transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap"
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>استوديو الصور</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {lightboxUrl && (
        <div
          onClick={() => setLightboxUrl(null)}
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
        >
          <div className="absolute top-4 left-4 flex items-center gap-2">
            <button
              type="button"
              aria-label="إغلاق"
              onClick={() => setLightboxUrl(null)}
              className="w-9 h-9 rounded-full bg-zinc-900/90 text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                const targetUrl = lightboxUrl;
                setLightboxUrl(null);
                openImageStudio(targetUrl);
              }}
              className="h-9 px-3 rounded-full bg-white text-zinc-950 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Wand2 className="w-3.5 h-3.5" />
              تعديل في الاستوديو
            </button>
          </div>
          <img
            src={lightboxUrl}
            alt="معاينة الصورة"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[88vh] max-w-[92vw] rounded-2xl object-contain"
          />
        </div>
      )}

      <ChatImageStudioModal
        open={imageStudioOpen}
        initialImageUrl={studioInitImage}
        initialTitle={studioInitTitle}
        onClose={() => setImageStudioOpen(false)}
        onSendToChat={handleStudioResultToChat}
      />
    </div>
  );
};
