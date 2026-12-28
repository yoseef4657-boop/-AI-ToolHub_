import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  getDocs,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  type Timestamp,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, auth } from './firebase';
import type {
  RestoreManifestRecord,
  SavedWebProject,
  ToolRunHistoryItem,
} from '../types';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function sanitizeId(raw: string): string {
  const clean = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return clean || `doc_${Date.now()}`;
}

function toMillis(val: unknown): number {
  if (typeof val === 'number') return val;
  if (val && typeof (val as Timestamp).toMillis === 'function') {
    return (val as Timestamp).toMillis();
  }
  return Date.now();
}

function detectProvider(user: User): 'google' | 'github' | 'other' {
  const pid = user.providerData?.[0]?.providerId || '';
  if (pid.includes('google')) return 'google';
  if (pid.includes('github')) return 'github';
  return 'other';
}

export interface UserCloudData {
  favorites: string[];
  darkMode: boolean;
  history: ToolRunHistoryItem[];
  manifests: RestoreManifestRecord[];
  projects: SavedWebProject[];
}

export async function ensureUserProfileAndLoad(
  user: User,
  fallbackDarkMode: boolean
): Promise<UserCloudData> {
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const provider = detectProvider(user);

  let favorites: string[] = ['data-analysis-1', 'files-vision-51'];
  let darkMode = fallbackDarkMode;

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        displayName: (user.displayName || 'مستخدم Add كات اي اي').slice(0, 120),
        email: (user.email || '').slice(0, 200),
        photoURL: (user.photoURL || '').slice(0, 500),
        provider,
        favorites,
        darkMode,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const data = snap.data();
      if (Array.isArray(data.favorites)) {
        favorites = data.favorites.filter((x): x is string => typeof x === 'string').slice(0, 251);
      }
      if (typeof data.darkMode === 'boolean') {
        darkMode = data.darkMode;
      }
      const nextName = (user.displayName || data.displayName || 'مستخدم Add كات اي اي').slice(0, 120);
      const nextPhoto = (user.photoURL || data.photoURL || '').slice(0, 500);
      const nextEmail = (user.email || data.email || '').slice(0, 200);
      if (
        nextName !== data.displayName ||
        nextPhoto !== data.photoURL ||
        nextEmail !== data.email ||
        provider !== data.provider
      ) {
        await updateDoc(userRef, {
          displayName: nextName,
          photoURL: nextPhoto,
          email: nextEmail,
          provider,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }

  // Load bounded subcollections with strict ownerId filter matching security rules
  let history: ToolRunHistoryItem[] = [];
  const runsPath = `users/${user.uid}/toolRuns`;
  try {
    const q = query(
      collection(db, runsPath),
      where('ownerId', '==', user.uid),
      orderBy('createdAt', 'desc'),
      limit(30)
    );
    const snap = await getDocs(q);
    history = snap.docs.map((d) => {
      const r = d.data();
      return {
        id: String(r.id || d.id),
        toolId: String(r.toolId || ''),
        toolName: String(r.toolName || ''),
        categoryTitle: String(r.categoryTitle || ''),
        inputPreview: String(r.inputPreview || ''),
        output: String(r.output || ''),
        createdAt: toMillis(r.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, runsPath);
  }

  let manifests: RestoreManifestRecord[] = [];
  const manifestsPath = `users/${user.uid}/manifests`;
  try {
    const q = query(
      collection(db, manifestsPath),
      where('ownerId', '==', user.uid),
      orderBy('createdAt', 'desc'),
      limit(20)
    );
    const snap = await getDocs(q);
    manifests = snap.docs.map((d) => {
      const r = d.data();
      return {
        id: String(r.id || d.id),
        createdAt: toMillis(r.createdAt),
        rootFolderName: String(r.rootFolderName || ''),
        mode: (r.mode as RestoreManifestRecord['mode']) || 'zip_export',
        totalFiles: typeof r.totalFiles === 'number' ? r.totalFiles : 0,
        mappings: [],
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, manifestsPath);
  }

  let projects: SavedWebProject[] = [];
  const projectsPath = `users/${user.uid}/projects`;
  try {
    const q = query(
      collection(db, projectsPath),
      where('ownerId', '==', user.uid),
      orderBy('updatedAt', 'desc'),
      limit(20)
    );
    const snap = await getDocs(q);
    projects = snap.docs.map((d) => {
      const r = d.data();
      return {
        id: String(r.id || d.id),
        mode: (r.mode as SavedWebProject['mode']) || 'app',
        title: String(r.title || ''),
        summary: String(r.summary || ''),
        prompt: String(r.prompt || ''),
        html: String(r.html || ''),
        updatedAt: toMillis(r.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, projectsPath);
  }

  return { favorites, darkMode, history, manifests, projects };
}

export async function saveUserFavorites(uid: string, favorites: string[]): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      favorites: favorites.slice(0, 251),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveUserDarkMode(uid: string, darkMode: boolean): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      darkMode,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveToolRunToCloud(uid: string, item: ToolRunHistoryItem): Promise<void> {
  const safeId = sanitizeId(item.id);
  const path = `users/${uid}/toolRuns/${safeId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'toolRuns', safeId), {
      id: safeId,
      ownerId: uid,
      toolId: item.toolId.slice(0, 100),
      toolName: item.toolName.slice(0, 200),
      categoryTitle: item.categoryTitle.slice(0, 100),
      inputPreview: item.inputPreview.slice(0, 500),
      output: item.output.slice(0, 60000),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveManifestToCloud(
  uid: string,
  record: RestoreManifestRecord
): Promise<void> {
  const safeId = sanitizeId(record.id);
  const path = `users/${uid}/manifests/${safeId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'manifests', safeId), {
      id: safeId,
      ownerId: uid,
      rootFolderName: record.rootFolderName.slice(0, 200),
      mode: record.mode,
      totalFiles: Math.max(0, Math.min(50000, record.totalFiles)),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveProjectToCloud(uid: string, project: SavedWebProject): Promise<void> {
  const safeId = sanitizeId(project.id);
  const path = `users/${uid}/projects/${safeId}`;
  const ref = doc(db, 'users', uid, 'projects', safeId);
  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        mode: project.mode,
        title: project.title.slice(0, 200),
        summary: project.summary.slice(0, 1000),
        prompt: project.prompt.slice(0, 8000),
        html: project.html.slice(0, 200000),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: safeId,
        ownerId: uid,
        mode: project.mode,
        title: project.title.slice(0, 200),
        summary: project.summary.slice(0, 1000),
        prompt: project.prompt.slice(0, 8000),
        html: project.html.slice(0, 200000),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteProjectFromCloud(uid: string, projectId: string): Promise<void> {
  const safeId = sanitizeId(projectId);
  const path = `users/${uid}/projects/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'projects', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearUserToolRuns(uid: string, runIds: string[]): Promise<void> {
  for (const rawId of runIds.slice(0, 30)) {
    const safeId = sanitizeId(rawId);
    const path = `users/${uid}/toolRuns/${safeId}`;
    try {
      await deleteDoc(doc(db, 'users', uid, 'toolRuns', safeId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }
}
