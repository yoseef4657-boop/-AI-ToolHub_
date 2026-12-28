import { Suspense, lazy, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { Loader2, Menu } from 'lucide-react';
import type {
  AppView,
  CategoryId,
  ChatMessage,
  DeconstructReport,
  LocalFileEntry,
  RestoreManifestRecord,
  SavedWebProject,
  ScannedFileItem,
  ToolDef,
  ToolRunHistoryItem,
} from './types';
import { auth, testFirestoreConnection } from './lib/firebase';
import {
  clearUserToolRuns,
  deleteProjectFromCloud,
  ensureUserProfileAndLoad,
  saveManifestToCloud,
  saveProjectToCloud,
  saveToolRunToCloud,
  saveUserDarkMode,
  saveUserFavorites,
} from './lib/firestoreStore';
import { TOOL_MAP, TOOLS_CATALOG } from './data/toolsCatalog';
import { LoginScreen } from './components/LoginScreen';
import { MadarLogo } from './components/MadarLogo';
import { Sidebar } from './components/Sidebar';
import { OverviewView } from './components/OverviewView';
import { MaintenanceScreen } from './components/MaintenanceScreen';

// Lazy-load secondary & heavy workspaces (Three.js, builder, studio, catalog) for fast initial load
const ChatView = lazy(() =>
  import('./components/ChatView').then((m) => ({ default: m.ChatView }))
);
const ToolsCatalogView = lazy(() =>
  import('./components/ToolsCatalogView').then((m) => ({ default: m.ToolsCatalogView }))
);
const ToolWorkbench = lazy(() =>
  import('./components/ToolWorkbench').then((m) => ({ default: m.ToolWorkbench }))
);
const ScannerView = lazy(() =>
  import('./components/ScannerView').then((m) => ({ default: m.ScannerView }))
);
const OrganizerView = lazy(() =>
  import('./components/OrganizerView').then((m) => ({ default: m.OrganizerView }))
);
const BuilderView = lazy(() =>
  import('./components/BuilderView').then((m) => ({ default: m.BuilderView }))
);
const VoiceControlView = lazy(() =>
  import('./components/VoiceControlView').then((m) => ({ default: m.VoiceControlView }))
);
const ImageTo3DView = lazy(() =>
  import('./components/ImageTo3DView').then((m) => ({ default: m.ImageTo3DView }))
);
const AiRoomView = lazy(() =>
  import('./components/AiRoomView').then((m) => ({ default: m.AiRoomView }))
);
const HistoryView = lazy(() =>
  import('./components/HistoryView').then((m) => ({ default: m.HistoryView }))
);

const ViewFallback = () => (
  <div
    className="min-h-[60vh] flex items-center justify-center gap-2.5 text-sm text-[var(--text-muted)]"
    role="status"
    aria-live="polite"
  >
    <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" />
    <span>جاري فتح القسم...</span>
  </div>
);

const DARK_KEY = 'madar_dark_mode_v2';

// Lock only the published production site; keep localhost & ais-dev preview fully open for development.
const isDevPreviewHost =
  typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1' ||
    window.location.hostname.startsWith('ais-dev-'));
const SHOW_PUBLISHED_MAINTENANCE = Boolean(import.meta.env.PROD) && !isDevPreviewHost;

function isDirectRoomShareLink(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('view') === 'room' || Boolean(params.get('room'));
}

function AppContent() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [activeView, setActiveView] = useState<AppView>(() =>
    isDirectRoomShareLink() ? 'room' : 'overview'
  );
  const [catalogCategory, setCatalogCategory] = useState<CategoryId | 'all' | 'favorites'>('all');
  const [activeTool, setActiveTool] = useState<ToolDef | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [favorites, setFavorites] = useState<string[]>(['data-analysis-1', 'files-vision-51']);
  const [history, setHistory] = useState<ToolRunHistoryItem[]>([]);
  const [manifests, setManifests] = useState<RestoreManifestRecord[]>([]);
  const [savedProjects, setSavedProjects] = useState<SavedWebProject[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatLoadedUid, setChatLoadedUid] = useState<string | null>(null);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(DARK_KEY);
      return saved === null ? true : JSON.parse(saved) === true;
    } catch {
      return true;
    }
  });
  const [prefilledOrgFiles, setPrefilledOrgFiles] = useState<LocalFileEntry[] | undefined>(
    undefined
  );
  const [studioHandoff, setStudioHandoff] = useState<{
    project: SavedWebProject;
    analysis?: DeconstructReport;
  } | null>(null);

  // Validate Firestore connectivity once on boot
  useEffect(() => {
    testFirestoreConnection();
  }, []);

  // Apply theme class
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    localStorage.setItem(DARK_KEY, JSON.stringify(darkMode));
  }, [darkMode]);

  // Persist conversation per signed-in user only after initial load completes
  useEffect(() => {
    if (!user || chatLoadedUid !== user.uid) return;
    try {
      localStorage.setItem(`addcat_chat_${user.uid}`, JSON.stringify(chatMessages.slice(-80)));
    } catch {
      // Ignore storage quota issues
    }
  }, [user, chatLoadedUid, chatMessages]);

  // Auth Readiness Gate + Load Owner-Scoped Cloud Data
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      if (currentUser) {
        try {
          const savedChat = localStorage.getItem(`addcat_chat_${currentUser.uid}`);
          if (savedChat) {
            const parsed = JSON.parse(savedChat);
            setChatMessages(Array.isArray(parsed) ? parsed.slice(-80) : []);
          } else {
            setChatMessages([]);
          }
        } catch {
          setChatMessages([]);
        }
        setChatLoadedUid(currentUser.uid);
        setUser(currentUser);
        try {
          const cloud = await ensureUserProfileAndLoad(currentUser, darkMode);
          setFavorites(cloud.favorites);
          setDarkMode(cloud.darkMode);
          setHistory(cloud.history);
          setManifests(cloud.manifests);
          setSavedProjects(cloud.projects);
        } catch (err) {
          console.error('Failed loading user cloud data:', err);
        }
      } else {
        setUser(null);
        setChatLoadedUid(null);
        setHistory([]);
        setManifests([]);
        setSavedProjects([]);
        setChatMessages([]);
        setActiveView('overview');
        setActiveTool(null);
      }
      setAuthReady(true);
    });
    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleToggleDarkMode = () => {
    const next = !darkMode;
    setDarkMode(next);
    if (user) {
      saveUserDarkMode(user.uid, next).catch((e) => console.error(e));
    }
  };

  const handleToggleFavorite = (toolId: string) => {
    const next = favorites.includes(toolId)
      ? favorites.filter((id) => id !== toolId)
      : [toolId, ...favorites];
    setFavorites(next);
    if (user) {
      saveUserFavorites(user.uid, next).catch((e) => console.error(e));
    }
  };

  const handleOpenTool = (tool: ToolDef) => {
    if (tool.id === 'study-productivity-251') {
      setActiveView('voice');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setActiveTool(tool);
    setActiveView('workbench');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenToolById = (toolId: string) => {
    const found = TOOL_MAP.get(toolId);
    if (found) handleOpenTool(found);
  };

  const handleOpenCategory = (catId: string) => {
    setCatalogCategory(catId as CategoryId);
    setActiveView('tools');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSaveRun = (item: ToolRunHistoryItem) => {
    setHistory((prev) => [item, ...prev].slice(0, 60));
    if (user) {
      saveToolRunToCloud(user.uid, item).catch((e) => console.error(e));
    }
  };

  const handleClearHistory = () => {
    const ids = history.map((h) => h.id);
    setHistory([]);
    if (user && ids.length > 0) {
      clearUserToolRuns(user.uid, ids).catch((e) => console.error(e));
    }
  };

  const handleSaveManifest = (record: RestoreManifestRecord) => {
    setManifests((prev) => [record, ...prev].slice(0, 30));
    if (user) {
      saveManifestToCloud(user.uid, record).catch((e) => console.error(e));
    }
  };

  const handleSaveProject = (project: SavedWebProject) => {
    setSavedProjects((prev) => {
      const rest = prev.filter((p) => p.id !== project.id);
      return [project, ...rest].slice(0, 20);
    });
    if (user) {
      saveProjectToCloud(user.uid, project).catch((e) => console.error(e));
    }
  };

  const handleDeleteProject = (id: string) => {
    setSavedProjects((prev) => prev.filter((p) => p.id !== id));
    if (user) {
      deleteProjectFromCloud(user.uid, id).catch((e) => console.error(e));
    }
  };

  const handleOpenAppInStudio = (project: SavedWebProject, analysis?: DeconstructReport) => {
    handleSaveProject(project);
    setStudioHandoff({ project, analysis });
    setActiveView('builder');
    window.scrollTo({ top: 0 });
  };

  const handleSendScannedToOrganizer = (items: ScannedFileItem[]) => {
    const converted: LocalFileEntry[] = items.map((item, idx) => ({
      id: `scan-${idx + 1}`,
      name: item.result?.suggestedName || item.originalName,
      relativePath: item.originalName,
      size: item.size,
      type: item.mimeType,
      lastModified: Date.now(),
    }));
    setPrefilledOrgFiles(converted);
    setActiveView('organizer');
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  // Loading auth gate
  if (!authReady) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 app-canvas">
        <MadarLogo size={40} />
        <div className="text-sm font-display text-[var(--text-muted)]">جاري تهيئة Add كات اي اي...</div>
      </div>
    );
  }

  // First screen: Futuristic Login with Animated Logo/Name/Traits Marquee Behind
  if (!user) {
    return <LoginScreen />;
  }

  const viewTitle: Record<AppView, string> = {
    overview: 'Add كات اي اي',
    chat: 'الدردشة',
    tools: 'مكتبة الأدوات',
    workbench: activeTool?.name || 'أداة',
    scanner: 'تصوير وتصنيف الملفات',
    organizer: 'منظّم ملفات الجهاز',
    builder: 'بناء ويب وتطبيقات',
    voice: 'التحكم الصوتي المقيّد',
    model3d: 'صانع النماذج 3D',
    room: 'غرفة الذكاء المستقل',
    history: 'السجل والمحفوظات',
  };

  return (
    <div className="min-h-screen flex app-canvas relative">
      <Sidebar
        activeView={activeView}
        onSelectView={(v) => {
          setActiveView(v);
          window.scrollTo({ top: 0 });
        }}
        totalTools={TOOLS_CATALOG.length}
        favoritesCount={favorites.length}
        historyCount={history.length + manifests.length}
        darkMode={darkMode}
        onToggleDarkMode={handleToggleDarkMode}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        user={user}
        onSignOut={handleSignOut}
      />

      <div className="flex-1 flex flex-col min-w-0 relative z-10">
        <header className="lg:hidden sticky top-0 z-30 h-14 px-4 bg-[var(--bg-surface)] border-b border-[var(--border-hairline)] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="فتح القائمة"
            className="min-w-[40px] min-h-[40px] -mr-2 flex items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
          >
            <Menu className="w-5 h-5" />
          </button>
          <span className="font-display font-semibold text-sm truncate flex-1 text-center text-[var(--text-primary)]">
            {viewTitle[activeView]}
          </span>
          <button
            type="button"
            onClick={() => setActiveView('tools')}
            className="text-xs font-medium text-[var(--accent)] whitespace-nowrap shrink-0 tabular-nums cursor-pointer"
          >
            {TOOLS_CATALOG.length} أداة
          </button>
        </header>

        <main className="flex-1 min-w-0">
          <Suspense fallback={<ViewFallback />}>
          {activeView === 'overview' && (
            <OverviewView
              onSelectView={setActiveView}
              onOpenTool={handleOpenTool}
              onOpenCategory={handleOpenCategory}
              historyCount={history.length}
              savedAppsCount={savedProjects.length}
              recentRuns={history}
              userName={user.displayName || undefined}
            />
          )}

          {activeView === 'chat' && (
            <ChatView
              messages={chatMessages}
              onChangeMessages={setChatMessages}
              onOpenAppInStudio={handleOpenAppInStudio}
            />
          )}

          {activeView === 'tools' && (
            <ToolsCatalogView
              initialCategory={catalogCategory}
              onCategoryChange={setCatalogCategory}
              favorites={favorites}
              onToggleFavorite={handleToggleFavorite}
              onOpenTool={handleOpenTool}
            />
          )}

          {activeView === 'workbench' && activeTool && (
            <ToolWorkbench
              tool={activeTool}
              isFavorite={favorites.includes(activeTool.id)}
              onToggleFavorite={handleToggleFavorite}
              onBack={() => setActiveView('tools')}
              onOpenTool={handleOpenTool}
              onSaveRun={handleSaveRun}
            />
          )}

          {activeView === 'scanner' && (
            <ScannerView onSendToOrganizer={handleSendScannedToOrganizer} />
          )}

          {activeView === 'organizer' && (
            <OrganizerView
              onSaveManifest={handleSaveManifest}
              prefilledFiles={prefilledOrgFiles}
            />
          )}

          {activeView === 'builder' && (
            <BuilderView
              savedProjects={savedProjects}
              onSaveProject={handleSaveProject}
              onDeleteProject={handleDeleteProject}
              handoff={studioHandoff}
              onConsumeHandoff={() => setStudioHandoff(null)}
            />
          )}

          {activeView === 'voice' && (
            <VoiceControlView onSelectView={setActiveView} />
          )}

          {activeView === 'model3d' && <ImageTo3DView />}

          {activeView === 'room' && (
            <AiRoomView
              platformBridge={{
                userName: user.displayName || user.email?.split('@')[0] || 'المستخدم',
                darkMode,
                favorites,
                history,
                manifestsCount: manifests.length,
                savedProjects,
                chatMessages,
                onSelectView: setActiveView,
                onOpenToolById: handleOpenToolById,
                onOpenCategory: handleOpenCategory,
                onOpenProject: (projectId) => {
                  const found = savedProjects.find((p) => p.id === projectId);
                  if (found) handleOpenAppInStudio(found);
                },
                onToggleFavorite: handleToggleFavorite,
                onSetDarkMode: (enabled) => {
                  if (enabled !== darkMode) handleToggleDarkMode();
                },
              }}
            />
          )}

          {activeView === 'history' && (
            <HistoryView
              history={history}
              manifests={manifests}
              onClearHistory={handleClearHistory}
              onOpenToolById={handleOpenToolById}
            />
          )}
          </Suspense>
        </main>
      </div>
    </div>
  );
}

export default function App() {
  if (isDirectRoomShareLink()) {
    // Allow direct shareable 3D AI Room links (?view=room / ?room=...) straight into the isolated chamber!
    return (
      <div className="min-h-screen app-canvas">
        <Suspense fallback={<ViewFallback />}>
          <AiRoomView />
        </Suspense>
      </div>
    );
  }
  if (SHOW_PUBLISHED_MAINTENANCE) {
    return <MaintenanceScreen />;
  }
  return <AppContent />;
}

