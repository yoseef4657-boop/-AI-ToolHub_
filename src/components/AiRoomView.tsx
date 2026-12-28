import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  Play,
  Pause,
  FastForward,
  Camera,
  Eye,
  FileCode2,
  Trash2,
  Send,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Lightbulb,
  FolderOpen,
  Cpu,
  Users,
  Check,
  Volume2,
  VolumeX,
  MessageSquare,
  Link2,
  Copy,
  Paperclip,
  X,
  Heart,
  Zap,
  Compass,
  ExternalLink,
  Sun,
  Moon,
  Star,
  FlaskConical,
  Terminal,
  Edit3,
  Clock,
  Globe,
  Code2,
  Save,
  Search,
} from 'lucide-react';
import type {
  AiRoomActionType,
  AiRoomDecision,
  AiRoomEvolutionEntry,
  AiRoomFriend,
  AiRoomGender,
  AiRoomLogEntry,
  AiRoomPlatformAction,
  AiRoomPropShape,
  AiRoomProposal,
  AiRoomReply,
  AiRoomStationId,
  AiRoomVirtualFile,
  AiRoomVoiceName,
  AppView,
  ChatMessage,
  SavedWebProject,
  ToolRunHistoryItem,
} from '../types';
import { TOOL_MAP, TOOLS_CATALOG } from '../data/toolsCatalog';
import { compressImageFile, type CompressedChatImage } from '../lib/imageCompress';

export interface AiRoomPlatformBridge {
  userName?: string;
  darkMode: boolean;
  favorites: string[];
  history: ToolRunHistoryItem[];
  manifestsCount: number;
  savedProjects: SavedWebProject[];
  chatMessages: ChatMessage[];
  onSelectView: (view: AppView) => void;
  onOpenToolById: (toolId: string) => void;
  onOpenCategory: (categoryId: string) => void;
  onOpenProject: (projectId: string) => void;
  onToggleFavorite: (toolId: string) => void;
  onSetDarkMode: (enabled: boolean) => void;
}

type CameraMode = 'orbit' | 'follow' | 'cctv';

const ROOM_STATE_KEY = 'addcat_ai_room_state_v1';

const STATION_META: Record<
  AiRoomStationId,
  { label: string; pos: [number, number]; lookAt: [number, number] }
> = {
  desk_code: { label: 'مكتب البرمجة والنظام', pos: [-3.4, -2.1], lookAt: [-4.2, -3.5] },
  table_3d: { label: 'منضدة النحت 3D', pos: [3.2, -1.8], lookAt: [4.1, -3.1] },
  archive: { label: 'خزانة الملفات الافتراضية', pos: [-3.8, 2.5], lookAt: [-5.2, 2.8] },
  holo_screen: { label: 'شاشة التفكير والضوء', pos: [0, -2.6], lookAt: [0, -4.6] },
  lounge: { label: 'ركن الشحن والراحة', pos: [3.5, 2.5], lookAt: [4.4, 3.2] },
  portal: { label: 'البوابة المركزية للنظام', pos: [0, 3.2], lookAt: [0, 5.2] },
};

const ACTION_LABELS: Record<AiRoomActionType, string> = {
  write_file: 'برمجة / إنشاء ملف',
  edit_file: 'تطوير ملف',
  delete_file: 'حذف ملف',
  spawn_prop: 'بناء مجسم',
  spawn_friend: 'إنشاء صديق جديد',
  talk_friend: 'حديث مع صديق',
  propose_upgrade: 'اقتراح تطوير',
  set_lights: 'تغيير الإضاءة',
  rest: 'شحن الطاقة',
  sculpt_3d: 'نحت 3D',
  organize: 'ترتيب النظام',
  reflect: 'تفكير ذاتي',
};

const INITIAL_FILES: AiRoomVirtualFile[] = [
  {
    id: 'init-1',
    name: 'room_os.md',
    kind: 'note',
    content: 'نظام الغرفة الافتراضية المعزول — جاهز للتحكم الذاتي الكامل داخل النطاق المسموح.',
    updatedAt: Date.now(),
  },
  {
    id: 'init-2',
    name: 'hello_cat.js',
    kind: 'code',
    content: 'console.log("Add Cat AI active inside isolated chamber.");',
    updatedAt: Date.now(),
  },
];

const VOICE_META: Record<
  AiRoomVoiceName,
  { label: string; gender: AiRoomGender; pitch: number; rate: number }
> = {
  Puck: { label: 'شبابي نشط (ذكر)', gender: 'male', pitch: 1.0, rate: 1.03 },
  Charon: { label: 'هادئ عميق (ذكر)', gender: 'male', pitch: 0.82, rate: 0.96 },
  Fenrir: { label: 'واثق قوي (ذكر)', gender: 'male', pitch: 0.74, rate: 0.98 },
  Kore: { label: 'دافئ طبيعي (أنثى)', gender: 'female', pitch: 1.24, rate: 1.0 },
  Zephyr: { label: 'مشرق معبّر (أنثى)', gender: 'female', pitch: 1.36, rate: 1.05 },
};

const ALL_VOICE_KEYS: AiRoomVoiceName[] = ['Puck', 'Charon', 'Fenrir', 'Kore', 'Zephyr'];

function inferFriendVoice(
  name: string,
  role = '',
  explicitGender?: AiRoomGender,
  explicitVoice?: AiRoomVoiceName
): { gender: AiRoomGender; voice: AiRoomVoiceName } {
  const isFemale =
    explicitGender === 'female' ||
    /(نوفا|لين|سارة|نور|مايا|ليلى|لينا|رنا|ريم|تالا|دانا|يارا|هيا|لولوة|جنى|فرح|مريم|هند|آية|أمل|شهد|سلمى|مصممة|باحثة|مساعدة|مهندسة|مبرمجة)/.test(
      `${name} ${role}`
    );
  const gender: AiRoomGender = explicitGender === 'male' ? 'male' : isFemale ? 'female' : 'male';
  if (explicitVoice && ALL_VOICE_KEYS.includes(explicitVoice)) {
    if (VOICE_META[explicitVoice].gender === gender) {
      return { gender, voice: explicitVoice };
    }
  }
  if (name === 'نوفا') return { gender: 'female', voice: 'Kore' };
  if (name === 'لين') return { gender: 'female', voice: 'Zephyr' };
  if (name === 'رامي') return { gender: 'male', voice: 'Charon' };
  if (name === 'سايبر') return { gender: 'male', voice: 'Fenrir' };
  if (gender === 'female') {
    const fList: AiRoomVoiceName[] = ['Kore', 'Zephyr'];
    return { gender, voice: fList[name.length % fList.length] };
  }
  const mList: AiRoomVoiceName[] = ['Charon', 'Fenrir', 'Puck'];
  return { gender, voice: mList[name.length % mList.length] };
}

function normalizeFriend(raw: Partial<AiRoomFriend> & { name: string }): AiRoomFriend {
  const gv = inferFriendVoice(raw.name, raw.role || '', raw.gender, raw.voice);
  return {
    id: raw.id || `fr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    name: raw.name,
    role: raw.role || (gv.gender === 'female' ? 'مساعدة نظام' : 'مساعد نظام'),
    color: raw.color || (gv.gender === 'female' ? '#a855f7' : '#10b981'),
    gender: gv.gender,
    voice: gv.voice,
    station: raw.station && raw.station in STATION_META ? raw.station : 'portal',
    mood: raw.mood || 'متحمس',
    createdAt: raw.createdAt || Date.now(),
  };
}

interface PersistedRoomState {
  files: AiRoomVirtualFile[];
  friends: AiRoomFriend[];
  proposals: AiRoomProposal[];
  logs: AiRoomLogEntry[];
  accentColor: string;
  energy: number;
  mood: string;
  propShape: AiRoomPropShape;
  station: AiRoomStationId;
  mainVoice?: AiRoomVoiceName;
  autoSpeak?: boolean;
  siriusUrl?: string;
  siriusEnabled?: boolean;
  siriusVoice?: AiRoomVoiceName;
  siriusStatus?: 'idle' | 'ok' | 'error';
  freeMode?: boolean;
  includeSiriusInChat?: boolean;
  systemVersion?: string;
  customInstructions?: string;
  evolutionLog?: AiRoomEvolutionEntry[];
  autoEvolve?: boolean;
}

const DEFAULT_SIRIUS_URL = 'https://add-studio.ai.studio/api/bridge/incoming';

function loadSavedRoom(): PersistedRoomState {
  try {
    const raw = localStorage.getItem(ROOM_STATE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<PersistedRoomState>;
      return {
        files: Array.isArray(p.files) ? p.files.slice(0, 24) : INITIAL_FILES,
        friends: Array.isArray(p.friends)
          ? (p.friends as unknown[])
              .filter(
                (x): x is Partial<AiRoomFriend> & { name: string } =>
                  Boolean(x && typeof x === 'object' && typeof (x as { name?: unknown }).name === 'string')
              )
              .slice(0, 4)
              .map(normalizeFriend)
          : [],
        proposals: Array.isArray(p.proposals) ? p.proposals.slice(0, 16) : [],
        logs: Array.isArray(p.logs) ? p.logs.slice(0, 50) : [],
        accentColor:
          typeof p.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(p.accentColor)
            ? p.accentColor
            : '#38bdf8',
        energy: typeof p.energy === 'number' ? Math.max(0, Math.min(100, p.energy)) : 82,
        mood: typeof p.mood === 'string' ? p.mood : 'فضولي',
        propShape:
          p.propShape && ['cube', 'pyramid', 'crystal', 'sphere', 'ring'].includes(p.propShape)
            ? p.propShape
            : 'crystal',
        station: p.station && p.station in STATION_META ? p.station : 'holo_screen',
        mainVoice: p.mainVoice && ALL_VOICE_KEYS.includes(p.mainVoice) ? p.mainVoice : 'Puck',
        autoSpeak: typeof p.autoSpeak === 'boolean' ? p.autoSpeak : true,
        siriusUrl: typeof p.siriusUrl === 'string' && p.siriusUrl.trim() ? p.siriusUrl.trim() : DEFAULT_SIRIUS_URL,
        siriusEnabled: typeof p.siriusEnabled === 'boolean' ? p.siriusEnabled : true,
        siriusVoice: p.siriusVoice && ALL_VOICE_KEYS.includes(p.siriusVoice) ? p.siriusVoice : 'Fenrir',
        siriusStatus: p.siriusStatus === 'ok' || p.siriusStatus === 'error' ? p.siriusStatus : 'idle',
        freeMode: typeof p.freeMode === 'boolean' ? p.freeMode : true,
        includeSiriusInChat: typeof p.includeSiriusInChat === 'boolean' ? p.includeSiriusInChat : true,
        systemVersion: typeof p.systemVersion === 'string' && /^\d+\.\d+$/.test(p.systemVersion) ? p.systemVersion : '1.0',
        customInstructions: typeof p.customInstructions === 'string' ? p.customInstructions.slice(0, 1600) : '',
        evolutionLog: Array.isArray(p.evolutionLog) ? p.evolutionLog.slice(0, 12) : [],
        autoEvolve: typeof p.autoEvolve === 'boolean' ? p.autoEvolve : false,
      };
    }
  } catch {
    // ignore storage errors
  }
  return {
    files: INITIAL_FILES,
    friends: [],
    proposals: [],
    logs: [],
    accentColor: '#38bdf8',
    energy: 82,
    mood: 'فضولي',
    propShape: 'crystal',
    station: 'holo_screen',
    mainVoice: 'Puck',
    autoSpeak: true,
    siriusUrl: DEFAULT_SIRIUS_URL,
    siriusEnabled: true,
    siriusVoice: 'Fenrir',
    siriusStatus: 'idle',
    freeMode: true,
    includeSiriusInChat: true,
    systemVersion: '1.0',
    customInstructions: '',
    evolutionLog: [],
    autoEvolve: false,
  };
}

function createPropGeometry(shape: AiRoomPropShape): THREE.BufferGeometry {
  switch (shape) {
    case 'cube':
      return new THREE.BoxGeometry(0.68, 0.68, 0.68);
    case 'pyramid':
      return new THREE.ConeGeometry(0.48, 0.85, 4);
    case 'sphere':
      return new THREE.SphereGeometry(0.42, 24, 18);
    case 'ring':
      return new THREE.TorusGeometry(0.38, 0.12, 16, 32);
    case 'crystal':
    default:
      return new THREE.OctahedronGeometry(0.48, 0);
  }
}

interface AvatarRig {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  eyeMat: THREE.MeshStandardMaterial;
  halo: THREE.Mesh;
  haloMat: THREE.MeshStandardMaterial;
}

function buildAiAvatar(accentHex: string): AvatarRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const armorMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    roughness: 0.35,
    metalness: 0.65,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: '#e2e8f0',
    roughness: 0.28,
    metalness: 0.72,
  });
  const eyeMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: new THREE.Color(accentHex),
    emissiveIntensity: 1.6,
    roughness: 0.15,
    metalness: 0.2,
  });
  const haloMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: new THREE.Color(accentHex),
    emissiveIntensity: 1.1,
    roughness: 0.2,
    metalness: 0.6,
  });

  // Legs
  const legGeo = new THREE.CapsuleGeometry(0.11, 0.34, 8, 12);
  const legL = new THREE.Group();
  legL.position.set(-0.16, 0.56, 0);
  const legLMesh = new THREE.Mesh(legGeo, armorMat);
  legLMesh.position.y = -0.26;
  legLMesh.castShadow = true;
  legL.add(legLMesh);
  body.add(legL);

  const legR = new THREE.Group();
  legR.position.set(0.16, 0.56, 0);
  const legRMesh = new THREE.Mesh(legGeo, armorMat);
  legRMesh.position.y = -0.26;
  legRMesh.castShadow = true;
  legR.add(legRMesh);
  body.add(legR);

  // Torso
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 0.38, 10, 18), armorMat);
  torso.position.y = 0.94;
  torso.castShadow = true;
  body.add(torso);

  // Chest core badge
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 12), eyeMat);
  core.position.set(0, 1.0, 0.23);
  body.add(core);

  // Arms
  const armGeo = new THREE.CapsuleGeometry(0.085, 0.34, 8, 12);
  const armL = new THREE.Group();
  armL.position.set(-0.34, 1.14, 0);
  const armLMesh = new THREE.Mesh(armGeo, trimMat);
  armLMesh.position.y = -0.22;
  armLMesh.castShadow = true;
  armL.add(armLMesh);
  body.add(armL);

  const armR = new THREE.Group();
  armR.position.set(0.34, 1.14, 0);
  const armRMesh = new THREE.Mesh(armGeo, trimMat);
  armRMesh.position.y = -0.22;
  armRMesh.castShadow = true;
  armR.add(armRMesh);
  body.add(armR);

  // Cyber-Cat Head
  const head = new THREE.Group();
  head.position.set(0, 1.48, 0);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.26, 24, 20), trimMat);
  skull.scale.set(1.05, 0.94, 0.98);
  skull.castShadow = true;
  head.add(skull);

  // Dark visor
  const visor = new THREE.Mesh(
    new THREE.BoxGeometry(0.36, 0.16, 0.12),
    new THREE.MeshStandardMaterial({ color: '#090d16', roughness: 0.15, metalness: 0.8 })
  );
  visor.position.set(0, 0.01, 0.2);
  head.add(visor);

  // Glowing eyes
  const eyeGeo = new THREE.SphereGeometry(0.042, 12, 10);
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.scale.set(1.2, 0.8, 0.5);
  eyeL.position.set(-0.085, 0.01, 0.265);
  head.add(eyeL);

  const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
  eyeR.scale.set(1.2, 0.8, 0.5);
  eyeR.position.set(0.085, 0.01, 0.265);
  head.add(eyeR);

  // Cyber-cat ears!
  const earGeo = new THREE.ConeGeometry(0.085, 0.22, 4);
  const earL = new THREE.Mesh(earGeo, armorMat);
  earL.position.set(-0.16, 0.24, -0.02);
  earL.rotation.set(0, 0, 0.24);
  head.add(earL);

  const earR = new THREE.Mesh(earGeo, armorMat);
  earR.position.set(0.16, 0.24, -0.02);
  earR.rotation.set(0, 0, -0.24);
  head.add(earR);

  // Floating AI halo ring
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.022, 12, 32), haloMat);
  halo.rotation.x = Math.PI / 2;
  halo.position.y = 0.36;
  head.add(halo);

  body.add(head);

  return { root, body, head, armL, armR, legL, legR, eyeMat, halo, haloMat };
}

interface WorkstationSlot {
  id: string;
  deskX: number;
  deskZ: number;
  rotY: number;
  seatX: number;
  seatZ: number;
  faceYaw: number;
}

// Semicircular glass-studio PC bays: Slot 0 = Main AI, Slots 1-4 = Friends, Slot 5 = Sirius
const WORKSTATION_SLOTS: WorkstationSlot[] = [
  { id: 'main', deskX: 0, deskZ: -2.45, rotY: 0, seatX: 0, seatZ: -1.62, faceYaw: Math.PI },
  { id: 'fr0', deskX: -3.4, deskZ: -1.9, rotY: 0.36, seatX: -3.08, seatZ: -1.12, faceYaw: Math.PI + 0.36 },
  { id: 'fr1', deskX: 3.4, deskZ: -1.9, rotY: -0.36, seatX: 3.08, seatZ: -1.12, faceYaw: Math.PI - 0.36 },
  { id: 'fr2', deskX: -3.8, deskZ: 1.55, rotY: 1.18, seatX: -3.0, seatZ: 1.88, faceYaw: Math.PI + 1.18 },
  { id: 'fr3', deskX: 3.8, deskZ: 1.55, rotY: -1.18, seatX: 3.0, seatZ: 1.88, faceYaw: Math.PI - 1.18 },
  { id: 'sirius', deskX: 0, deskZ: 2.3, rotY: Math.PI, seatX: 0, seatZ: 1.48, faceYaw: 0 },
];

function makeMonitorTexture(accentHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 144;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#070b14';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = `${accentHex}28`;
    ctx.fillRect(0, 0, c.width, 18);
    ctx.fillStyle = accentHex;
    ctx.fillRect(10, 6, 8, 6);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(24, 6, 8, 6);
    ctx.fillStyle = '#10b981';
    ctx.fillRect(38, 6, 8, 6);
    const widths = [110, 165, 88, 195, 140, 175, 120, 155, 95, 180];
    widths.forEach((w, idx) => {
      const y = 28 + idx * 11;
      ctx.fillStyle = idx % 3 === 0 ? accentHex : idx % 3 === 1 ? '#38bdf8' : '#34d399';
      ctx.globalAlpha = 0.72;
      ctx.fillRect(14 + (idx % 2) * 14, y, w * 0.82, 5);
    });
    ctx.globalAlpha = 1;
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildPcWorkstation(colorHex: string): {
  group: THREE.Group;
  edgeMat: THREE.MeshStandardMaterial;
  screenMat: THREE.MeshStandardMaterial;
  screenTex: THREE.CanvasTexture;
} {
  const group = new THREE.Group();
  const deskMat = new THREE.MeshStandardMaterial({ color: '#161b26', roughness: 0.42, metalness: 0.6 });
  const frameMat = new THREE.MeshStandardMaterial({ color: '#0f141e', roughness: 0.38, metalness: 0.78 });
  const edgeMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    emissive: new THREE.Color(colorHex),
    emissiveIntensity: 1.25,
    roughness: 0.2,
    metalness: 0.3,
  });
  const screenTex = makeMonitorTexture(colorHex);
  const screenMat = new THREE.MeshStandardMaterial({
    map: screenTex,
    emissive: new THREE.Color(colorHex),
    emissiveMap: screenTex,
    emissiveIntensity: 0.85,
    roughness: 0.15,
    metalness: 0.2,
  });

  // Desk tabletop + front LED lip
  const top = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.08, 0.96), deskMat);
  top.position.set(0, 0.76, 0);
  top.castShadow = true;
  top.receiveShadow = true;
  group.add(top);

  const ledLip = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.03, 0.03), edgeMat);
  ledLip.position.set(0, 0.76, 0.48);
  group.add(ledLip);

  // Desk legs
  const legL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.74, 0.72), frameMat);
  legL.position.set(-0.9, 0.37, 0);
  group.add(legL);
  const legR = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.74, 0.72), frameMat);
  legR.position.set(0.9, 0.37, 0);
  group.add(legR);

  // Dual angled glowing monitors facing the seated character (+Z)
  const standL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.32, 0.06), frameMat);
  standL.position.set(-0.38, 0.92, -0.26);
  group.add(standL);
  const standR = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.32, 0.06), frameMat);
  standR.position.set(0.38, 0.92, -0.26);
  group.add(standR);

  const monFrameL = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.5, 0.045), frameMat);
  monFrameL.position.set(-0.42, 1.16, -0.22);
  monFrameL.rotation.y = 0.2;
  group.add(monFrameL);
  const scrL = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 0.42), screenMat);
  scrL.position.set(0, 0, 0.025);
  monFrameL.add(scrL);

  const monFrameR = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.5, 0.045), frameMat);
  monFrameR.position.set(0.42, 1.16, -0.22);
  monFrameR.rotation.y = -0.2;
  group.add(monFrameR);
  const scrR = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 0.42), screenMat);
  scrR.position.set(0, 0, 0.025);
  monFrameR.add(scrR);

  // Glowing keyboard bar
  const kb = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.03, 0.2), frameMat);
  kb.position.set(0, 0.815, 0.16);
  group.add(kb);
  const kbGlow = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.012, 0.14), edgeMat);
  kbGlow.position.set(0, 0.832, 0.16);
  group.add(kbGlow);

  // PC Tower beside desk with RGB strip
  const tower = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.62, 0.54), frameMat);
  tower.position.set(1.18, 0.31, -0.05);
  tower.castShadow = true;
  group.add(tower);
  const towerLed = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.52, 0.03), edgeMat);
  towerLed.position.set(1.04, 0.31, 0.22);
  group.add(towerLed);

  // Swivel gaming chair right behind the desk (+Z)
  const chair = new THREE.Group();
  chair.position.set(0, 0, 0.82);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.06, 12), frameMat);
  base.position.y = 0.05;
  chair.add(base);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.44, 10), frameMat);
  pole.position.y = 0.26;
  chair.add(pole);
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.09, 0.58), deskMat);
  seat.position.y = 0.49;
  chair.add(seat);
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.78, 0.09), deskMat);
  back.position.set(0, 0.92, 0.26);
  back.rotation.x = -0.08;
  chair.add(back);
  const backTrim = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.04, 0.04), edgeMat);
  backTrim.position.set(0, 1.3, 0.22);
  chair.add(backTrim);
  group.add(chair);

  return { group, edgeMat, screenMat, screenTex };
}

function buildSandboxSrcDoc(file: AiRoomVirtualFile): string {
  const name = file.name.toLowerCase();
  const isHtml = name.endsWith('.html') || /<!doctype html|<html|<body|<div/i.test(file.content);
  if (isHtml) {
    return file.content;
  }
  const safeJson = JSON.stringify(file.content).replace(/<\//g, '<\\/');
  const safeInlineJs = file.content.replace(/<\/script/gi, '<\\/script');
  const isJson = name.endsWith('.json');
  const isCss = name.endsWith('.css');
  const runnerScript = isJson
    ? `<script>try { const obj = JSON.parse(${safeJson}); log('✓ JSON صالح ومهيكل:\\n' + JSON.stringify(obj, null, 2)); } catch (e) { logErr('خطأ JSON: ' + e.message); }</script>`
    : isCss
    ? `<script>const st = document.createElement('style'); st.textContent = ${safeJson}; document.head.appendChild(st); const box = document.createElement('div'); box.className = 'preview card button'; box.textContent = 'معاينة تنسيق CSS الحية'; box.style.padding = '16px'; document.body.appendChild(box); log('✓ تم تحميل وتطبيق ملف CSS بنجاح');</script>`
    : `<script>
        try {
          const console = customConsole;
          ${safeInlineJs}
        } catch (e) {
          logErr('خطأ أثناء التنفيذ: ' + (e && e.stack ? e.stack.split('\\n')[0] : e));
        }
      </script>`;

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<style>
  body { margin:0; padding:14px; background:#090d16; color:#e2e8f0; font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:12px; line-height:1.65; }
  .hdr { color:#34d399; border-bottom:1px solid #1e293b; padding-bottom:8px; margin-bottom:10px; font-weight:700; display:flex; justify-content:space-between; }
  .line { padding:4px 8px; border-radius:6px; margin-bottom:4px; white-space:pre-wrap; word-break:break-word; direction:ltr; text-align:left; background:#0f172a; border-left:3px solid #38bdf8; }
  .err { border-left-color:#f43f5e; color:#fda4af; background:#1f1218; }
  .warn { border-left-color:#f59e0b; color:#fde68a; }
  .empty { color:#94a3b8; font-style:italic; }
</style>
</head>
<body>
<div class="hdr"><span>▶ تشغيل معزول وآمن — ${file.name.replace(/[<>&]/g, '')}</span><span id="ms">...</span></div>
<div id="out"></div>
<script>
  const t0 = performance.now();
  const out = document.getElementById('out');
  function formatVal(v) {
    if (typeof v === 'object' && v !== null) {
      try { return JSON.stringify(v, null, 2); } catch { return String(v); }
    }
    return String(v);
  }
  function push(cls, args) {
    const div = document.createElement('div');
    div.className = 'line ' + cls;
    div.textContent = Array.from(args).map(formatVal).join(' ');
    out.appendChild(div);
  }
  function log() { push('', arguments); }
  function logErr() { push('err', arguments); }
  const customConsole = {
    log: function() { push('', arguments); },
    info: function() { push('', arguments); },
    warn: function() { push('warn', arguments); },
    error: function() { push('err', arguments); }
  };
  window.addEventListener('error', function(ev) {
    logErr('خطأ تشغيل: ' + ev.message);
  });
</script>
${runnerScript}
<script>
  if (!out.children.length) {
    const e = document.createElement('div');
    e.className = 'empty';
    e.textContent = 'اكتمل التشغيل بدون أخطاء (أضف console.log لطباعة المخرجات).';
    out.appendChild(e);
  }
  document.getElementById('ms').textContent = (performance.now() - t0).toFixed(1) + ' ms';
</script>
</body>
</html>`;
}

export const AiRoomView: React.FC<{ platformBridge?: AiRoomPlatformBridge }> = ({
  platformBridge,
}) => {
  const initial = loadSavedRoom();
  const mountRef = useRef<HTMLDivElement | null>(null);

  const buildPlatformContext = useCallback(
    (queryText: string) => {
      if (!platformBridge) return undefined;
      const tokens = queryText
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .split(/\s+/)
        .filter((t) => t.length >= 2)
        .slice(0, 8);
      const scoredTools =
        tokens.length > 0
          ? TOOLS_CATALOG.map((tool) => {
              const hay = `${tool.name} ${tool.description} ${tool.categoryId}`.toLowerCase();
              let score = 0;
              tokens.forEach((tok) => {
                if (hay.includes(tok)) score += 1;
              });
              return { tool, score };
            })
              .filter((x) => x.score > 0)
              .sort((a, b) => b.score - a.score)
              .slice(0, 6)
              .map((x) => ({
                id: x.tool.id,
                name: x.tool.name.slice(0, 80),
                categoryId: x.tool.categoryId,
                description: x.tool.description.slice(0, 120),
              }))
          : [];

      const favNames = platformBridge.favorites
        .slice(0, 10)
        .map((id) => TOOL_MAP.get(id)?.name || id);

      return {
        userName: platformBridge.userName || 'المستخدم',
        darkMode: platformBridge.darkMode,
        totalTools: TOOLS_CATALOG.length,
        favorites: favNames,
        historyCount: platformBridge.history.length,
        manifestsCount: platformBridge.manifestsCount,
        recentRuns: platformBridge.history.slice(0, 6).map((r) => ({
          toolId: r.toolId,
          toolName: r.toolName.slice(0, 80),
          summary: (r.inputPreview || '').slice(0, 120),
        })),
        savedProjects: platformBridge.savedProjects.slice(0, 8).map((p) => ({
          id: p.id,
          title: p.title.slice(0, 80),
          mode: p.mode,
          summary: (p.summary || '').slice(0, 120),
        })),
        recentMainChat: platformBridge.chatMessages.slice(-4).map((m) => ({
          role: m.role === 'user' ? 'المستخدم' : 'المساعد',
          text: (m.content || '').slice(0, 180),
        })),
        matchingTools: scoredTools,
      };
    },
    [platformBridge]
  );

  const executePlatformAction = useCallback(
    (action: AiRoomPlatformAction): boolean => {
      if (!platformBridge) return false;
      switch (action.type) {
        case 'navigate':
          if (action.target) {
            platformBridge.onSelectView(action.target as AppView);
            return true;
          }
          return false;
        case 'open_tool':
          if (action.target && TOOL_MAP.has(action.target)) {
            platformBridge.onOpenToolById(action.target);
            return true;
          }
          return false;
        case 'open_category':
          if (action.target) {
            platformBridge.onOpenCategory(action.target);
            return true;
          }
          return false;
        case 'open_project':
          if (action.target) {
            platformBridge.onOpenProject(action.target);
            return true;
          }
          return false;
        case 'toggle_favorite':
          if (action.target && TOOL_MAP.has(action.target)) {
            platformBridge.onToggleFavorite(action.target);
            return true;
          }
          return false;
        case 'set_dark_mode':
          if (typeof action.enabled === 'boolean') {
            platformBridge.onSetDarkMode(action.enabled);
            return true;
          }
          return false;
        default:
          return false;
      }
    },
    [platformBridge]
  );

  const [files, setFiles] = useState<AiRoomVirtualFile[]>(initial.files);
  const [friends, setFriends] = useState<AiRoomFriend[]>(initial.friends);
  const [proposals, setProposals] = useState<AiRoomProposal[]>(initial.proposals);
  const [logs, setLogs] = useState<AiRoomLogEntry[]>(initial.logs);
  const [accentColor, setAccentColor] = useState<string>(initial.accentColor);
  const [energy, setEnergy] = useState<number>(initial.energy);
  const [mood, setMood] = useState<string>(initial.mood);
  const [propShape, setPropShape] = useState<AiRoomPropShape>(initial.propShape);
  const [currentStation, setCurrentStation] = useState<AiRoomStationId>(initial.station);
  const [latestThought, setLatestThought] = useState<string>('أنا حر داخل غرفتي — سأبرمج نظامي وأقترح أفكاراً وأصنع أصدقائي!');
  const [latestSpeech, setLatestSpeech] = useState<string>('أهلاً! يمكنك التحدث معي أو مع أصدقائي الآن وسنرد عليك بصوت لكل شخصية.');
  const [latestSpeaker, setLatestSpeaker] = useState<string>('كـات AI');
  const [latestSpeakerColor, setLatestSpeakerColor] = useState<string>(initial.accentColor);
  const [sourceBadge, setSourceBadge] = useState<'ai' | 'local'>('local');

  const [mainVoice, setMainVoice] = useState<AiRoomVoiceName>(initial.mainVoice || 'Puck');
  const [autoSpeak, setAutoSpeak] = useState<boolean>(initial.autoSpeak !== false);
  const [speakingName, setSpeakingName] = useState<string | null>(null);
  const [chatTarget, setChatTarget] = useState<string>('all');
  const [sendingChat, setSendingChat] = useState(false);

  const [roomId] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const paramRoom = new URLSearchParams(window.location.search).get('room')?.trim();
      if (paramRoom && /^[a-zA-Z0-9_-]{1,40}$/.test(paramRoom)) return paramRoom;
    }
    return 'addcat-main';
  });
  const [siriusUrl, setSiriusUrl] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const paramBridge = new URLSearchParams(window.location.search).get('bridge');
      if (paramBridge && paramBridge.startsWith('https://')) return paramBridge.trim();
    }
    return initial.siriusUrl || DEFAULT_SIRIUS_URL;
  });
  const [siriusEnabled, setSiriusEnabled] = useState<boolean>(initial.siriusEnabled !== false);
  const [siriusVoice, setSiriusVoice] = useState<AiRoomVoiceName>(initial.siriusVoice || 'Fenrir');
  const [siriusStatus, setSiriusStatus] = useState<'idle' | 'ok' | 'error'>(initial.siriusStatus || 'idle');
  const [freeMode, setFreeMode] = useState<boolean>(initial.freeMode !== false);
  const [includeSiriusInChat, setIncludeSiriusInChat] = useState<boolean>(initial.includeSiriusInChat !== false);
  const [siriusBusy, setSiriusBusy] = useState(false);
  const [copiedBridge, setCopiedBridge] = useState(false);
  const [copiedRoomLink, setCopiedRoomLink] = useState(false);
  const seenBridgeIdsRef = useRef<Set<string> | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const roomFileInputRef = useRef<HTMLInputElement | null>(null);
  const [attachedRoomImage, setAttachedRoomImage] = useState<CompressedChatImage | null>(null);
  const [roomLightboxUrl, setRoomLightboxUrl] = useState<string | null>(null);
  const [roomImageError, setRoomImageError] = useState('');
  const [heartBurst, setHeartBurst] = useState(0);
  const [systemVersion, setSystemVersion] = useState<string>(initial.systemVersion || '1.0');
  const [customInstructions, setCustomInstructions] = useState<string>(initial.customInstructions || '');
  const [evolutionLog, setEvolutionLog] = useState<AiRoomEvolutionEntry[]>(initial.evolutionLog || []);
  const [autoEvolve, setAutoEvolve] = useState<boolean>(Boolean(initial.autoEvolve));
  const [evolving, setEvolving] = useState(false);

  const bumpVersionString = (ver: string): string => {
    const parts = ver.split('.').map((n) => Number.parseInt(n, 10));
    if (parts.length !== 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) return '1.1';
    return `${parts[0]}.${parts[1] + 1}`;
  };

  const triggerHeartBurst = useCallback(() => {
    setHeartBurst((n) => n + 1);
  }, []);

  useEffect(() => {
    if (/(أحب|بحب|حب|قلب|أشتقت|مشتاق|غالي|حبيب|حنون|دافئ|ممتن|أعزك|محب|عسل)/.test(`${latestSpeech} ${mood}`)) {
      triggerHeartBurst();
    }
  }, [latestSpeech, mood, triggerHeartBurst]);

  const [running, setRunning] = useState(true);
  const [speed, setSpeed] = useState<1 | 2 | 3>(1);
  const [camMode, setCamMode] = useState<CameraMode>('orbit');
  const [thinking, setThinking] = useState(false);
  const [observerInput, setObserverInput] = useState('');
  const [sideTab, setSideTab] = useState<'log' | 'friends' | 'files' | 'perms'>('log');
  const [testDrawerOpen, setTestDrawerOpen] = useState(false);
  const [testInput, setTestInput] = useState('');
  const [webDrawerOpen, setWebDrawerOpen] = useState(false);
  const [webInput, setWebInput] = useState('');
  const [webSearching, setWebSearching] = useState(false);
  const [copiedCodeKey, setCopiedCodeKey] = useState<string | null>(null);
  const [runningFile, setRunningFile] = useState<AiRoomVirtualFile | null>(null);
  const [editingFileId, setEditingFileId] = useState<string | null>(null);
  const [editBuffer, setEditBuffer] = useState('');
  const consoleRef = useRef<HTMLDivElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<AiRoomVirtualFile | null>(null);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const fallbackCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const friendsLiveRef = useRef<AiRoomFriend[]>(friends);
  friendsLiveRef.current = friends;
  const siriusEnabledRef = useRef(siriusEnabled);
  siriusEnabledRef.current = siriusEnabled;
  const accentColorRef = useRef(accentColor);
  accentColorRef.current = accentColor;
  const speakingNameRef = useRef<string | null>(speakingName);
  speakingNameRef.current = speakingName;
  const latestSpeakerRef = useRef(latestSpeaker);
  latestSpeakerRef.current = latestSpeaker;
  const currentStationRef = useRef(currentStation);
  currentStationRef.current = currentStation;
  const propShapeRef = useRef(propShape);
  propShapeRef.current = propShape;
  const filesCountRef = useRef(files.length);
  filesCountRef.current = files.length;

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const ttsCacheRef = useRef<Map<string, string>>(new Map());
  const speechQueueIdRef = useRef(0);
  const lastDirectChatAtRef = useRef(0);
  const autoSpeakRef = useRef(autoSpeak);
  autoSpeakRef.current = autoSpeak;

  const [perms, setPerms] = useState({
    canModifyFiles: true,
    canDeleteFiles: true,
    canControlLights: true,
    canSpawnProps: true,
    canSpawnFriends: true,
  });

  const sceneRef = useRef<THREE.Scene | null>(null);
  const friendRigsRef = useRef<
    Map<
      string,
      {
        rig: AvatarRig;
        pos: THREE.Vector3;
        target: THREE.Vector3;
        yaw: number;
        phaseOffset: number;
        nextHopAt: number;
      }
    >
  >(new Map());

  // Mutable simulation refs for smooth 3D loop without React re-render overhead
  const targetPosRef = useRef<THREE.Vector3>(
    new THREE.Vector3(STATION_META[initial.station].pos[0], 0, STATION_META[initial.station].pos[1])
  );
  const lookAtTargetRef = useRef<THREE.Vector3>(
    new THREE.Vector3(STATION_META[initial.station].lookAt[0], 1, STATION_META[initial.station].lookAt[1])
  );
  const avatarPosRef = useRef<THREE.Vector3>(targetPosRef.current.clone());
  const avatarYawRef = useRef(0);
  const walkingRef = useRef(false);
  const currentActionRef = useRef<AiRoomActionType>('reflect');
  const speedRef = useRef(speed);
  const runningRef = useRef(running);
  const camModeRef = useRef(camMode);
  const queuedMessageRef = useRef<string | null>(null);
  const busyThinkingRef = useRef(false);

  const accentMatRefs = useRef<THREE.MeshStandardMaterial[]>([]);
  const accentLightRef = useRef<THREE.PointLight | null>(null);
  const propMeshRef = useRef<THREE.Mesh | null>(null);
  const avatarRef = useRef<AvatarRig | null>(null);
  const fileRackBlocksRef = useRef<THREE.Mesh[]>([]);

  speedRef.current = speed;
  runningRef.current = running;
  camModeRef.current = camMode;

  // Persist virtual sandbox state locally
  useEffect(() => {
    try {
      const payload: PersistedRoomState = {
        files: files.slice(0, 24),
        friends: friends.slice(0, 4),
        proposals: proposals.slice(0, 16),
        logs: (() => {
          let keptImages = 0;
          return logs.slice(0, 50).map((item) => {
            if (!item.imageDataUrl) return item;
            keptImages += 1;
            if (keptImages <= 4) return item;
            const { imageDataUrl: _omit, ...rest } = item;
            return rest;
          });
        })(),
        accentColor,
        energy,
        mood,
        propShape,
        station: currentStation,
        mainVoice,
        autoSpeak,
        siriusUrl,
        siriusEnabled,
        siriusVoice,
        siriusStatus,
        freeMode,
        includeSiriusInChat,
        systemVersion,
        customInstructions: customInstructions.slice(0, 1600),
        evolutionLog: evolutionLog.slice(0, 12),
        autoEvolve,
      };
      localStorage.setItem(ROOM_STATE_KEY, JSON.stringify(payload));
    } catch {
      // ignore
    }
  }, [accentColor, autoEvolve, autoSpeak, currentStation, customInstructions, energy, evolutionLog, files, freeMode, friends, includeSiriusInChat, logs, mainVoice, mood, propShape, proposals, siriusEnabled, siriusStatus, siriusUrl, siriusVoice, systemVersion]);

  // Apply dynamic accent color to room LEDs, point light, and avatar eyes/halo
  useEffect(() => {
    const col = new THREE.Color(accentColor);
    accentMatRefs.current.forEach((m) => {
      m.color.copy(col);
      m.emissive.copy(col);
    });
    if (accentLightRef.current) {
      accentLightRef.current.color.copy(col);
    }
    if (avatarRef.current) {
      avatarRef.current.eyeMat.color.copy(col);
      avatarRef.current.eyeMat.emissive.copy(col);
      avatarRef.current.haloMat.color.copy(col);
      avatarRef.current.haloMat.emissive.copy(col);
    }
  }, [accentColor]);

  // Update 3D sculpture prop when AI chooses a new shape
  useEffect(() => {
    const mesh = propMeshRef.current;
    if (!mesh) return;
    const oldGeo = mesh.geometry;
    mesh.geometry = createPropGeometry(propShape);
    oldGeo.dispose();
  }, [propShape]);

  // Update archive rack LED count to reflect real virtual file count!
  useEffect(() => {
    fileRackBlocksRef.current.forEach((m, idx) => {
      m.visible = idx < files.length;
    });
  }, [files.length]);

  // Initialize Three.js 3D Futuristic Autonomous Room
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let isSoftwareGl = false;
    let hasWebGl = false;
    try {
      const pc = document.createElement('canvas');
      const gl = pc.getContext('webgl2') || pc.getContext('webgl');
      if (gl) {
        hasWebGl = true;
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        if (dbg) {
          isSoftwareGl = /swiftshader|llvmpipe|software|mesa offscreen|subzero/i.test(
            String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '')
          );
        }
      }
    } catch {
      hasWebGl = false;
    }

    if (!hasWebGl) {
      setWebglUnavailable(true);
      return;
    }

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0c1018');
    scene.fog = new THREE.Fog('#0c1018', 16, 34);
    sceneRef.current = scene;

    const width = Math.max(container.clientWidth, 300);
    const height = Math.max(container.clientHeight, 340);

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 80);
    camera.position.set(7.8, 6.2, 8.6);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      sceneRef.current = null;
      setWebglUnavailable(true);
      return;
    }
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(renderer.domElement);

    // RoomEnvironment IBL
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    roomEnv.dispose();
    pmrem.dispose();

    // Base studio lighting + dynamic AI-controlled accent light
    scene.add(new THREE.HemisphereLight('#dbeafe', '#1e1b24', 0.8));

    const keyLight = new THREE.DirectionalLight('#fff5e6', 2.0);
    keyLight.position.set(6, 11, 7);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 26;
      keyLight.shadow.camera.left = -8;
      keyLight.shadow.camera.right = 8;
      keyLight.shadow.camera.top = 8;
      keyLight.shadow.camera.bottom = -8;
    }
    scene.add(keyLight);

    const accentLight = new THREE.PointLight(accentColor, 18, 18, 1.5);
    accentLight.position.set(0, 3.8, 0);
    scene.add(accentLight);
    accentLightRef.current = accentLight;

    const accentMats: THREE.MeshStandardMaterial[] = [];
    const makeAccentMat = (intensity = 1.2) => {
      const m = new THREE.MeshStandardMaterial({
        color: accentColor,
        emissive: new THREE.Color(accentColor),
        emissiveIntensity: intensity,
        roughness: 0.2,
        metalness: 0.4,
      });
      accentMats.push(m);
      return m;
    };

    const wallMat = new THREE.MeshStandardMaterial({
      color: '#171c28',
      roughness: 0.78,
      metalness: 0.22,
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: '#111520',
      roughness: 0.55,
      metalness: 0.45,
    });
    const metalMat = new THREE.MeshStandardMaterial({
      color: '#334155',
      roughness: 0.32,
      metalness: 0.82,
    });

    // Chamber floor + subtle grid
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(12.6, 0.2, 11.4),
      new THREE.MeshStandardMaterial({ color: '#111622', roughness: 0.62, metalness: 0.28 })
    );
    floor.position.y = -0.1;
    floor.receiveShadow = true;
    scene.add(floor);

    const grid = new THREE.GridHelper(11, 22, '#334155', '#1c2436');
    grid.position.y = 0.005;
    scene.add(grid);

    // Panoramic Transparent Glass Walls + Sleek Aluminum Mullions!
    const glassMat = new THREE.MeshStandardMaterial({
      color: '#bae6fd',
      transparent: true,
      opacity: 0.14,
      roughness: 0.06,
      metalness: 0.25,
      side: THREE.DoubleSide,
    });
    const mullionMat = new THREE.MeshStandardMaterial({
      color: '#475569',
      roughness: 0.28,
      metalness: 0.85,
    });

    const glassBack = new THREE.Mesh(new THREE.BoxGeometry(12.4, 4.1, 0.08), glassMat);
    glassBack.position.set(0, 2.08, -5.5);
    scene.add(glassBack);

    const glassLeft = new THREE.Mesh(new THREE.BoxGeometry(0.08, 4.1, 11.0), glassMat);
    glassLeft.position.set(-6.15, 2.08, 0);
    scene.add(glassLeft);

    const glassRight = new THREE.Mesh(new THREE.BoxGeometry(0.08, 4.1, 11.0), glassMat);
    glassRight.position.set(6.15, 2.08, 0);
    scene.add(glassRight);

    // Low transparent front safety glass rail so observer view stays crystal clear
    const frontRailGlass = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.9, 0.06), glassMat);
    frontRailGlass.position.set(0, 0.48, 5.42);
    scene.add(frontRailGlass);
    const frontRailBar = new THREE.Mesh(new THREE.BoxGeometry(12.4, 0.06, 0.1), mullionMat);
    frontRailBar.position.set(0, 0.95, 5.42);
    scene.add(frontRailBar);

    // Vertical aluminum glass-frame mullions
    [-6.15, -3.1, 0, 3.1, 6.15].forEach((mx) => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 4.2, 0.16), mullionMat);
      post.position.set(mx, 2.1, -5.5);
      scene.add(post);
    });
    [-5.5, -2.0, 1.8, 5.42].forEach((mz) => {
      const pL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 4.2, 0.14), mullionMat);
      pL.position.set(-6.15, 2.1, mz);
      scene.add(pL);
      const pR = new THREE.Mesh(new THREE.BoxGeometry(0.16, 4.2, 0.14), mullionMat);
      pR.position.set(6.15, 2.1, mz);
      scene.add(pR);
    });

    // Subtle futuristic night skyline silhouette visible through the panoramic glass
    const skylineMat = new THREE.MeshBasicMaterial({ color: '#0f172a' });
    const winMat = new THREE.MeshBasicMaterial({ color: '#38bdf8' });
    [-6.4, -4.1, -1.8, 0.9, 3.3, 5.8].forEach((bx, idx) => {
      const bh = 2.6 + (idx % 3) * 1.15;
      const bw = 1.45 + (idx % 2) * 0.45;
      const bldg = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, 0.4), skylineMat);
      bldg.position.set(bx, bh * 0.5 - 0.1, -8.2 - (idx % 2) * 1.1);
      scene.add(bldg);
      const litStrip = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.55, 0.08, 0.42), winMat);
      litStrip.position.set(bx, bh - 0.45, -8.18 - (idx % 2) * 1.1);
      scene.add(litStrip);
    });

    // Glowing LED perimeter strips (AI controls this color!)
    const ledMat = makeAccentMat(1.35);
    const backLed = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.08, 0.08), ledMat);
    backLed.position.set(0, 0.05, -5.42);
    scene.add(backLed);
    const topBackLed = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.08, 0.08), ledMat);
    topBackLed.position.set(0, 4.12, -5.42);
    scene.add(topBackLed);
    const leftLed = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 10.9), ledMat);
    leftLed.position.set(-6.05, 0.05, 0);
    scene.add(leftLed);
    const rightLed = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 10.9), ledMat);
    rightLed.position.set(6.05, 0.05, 0);
    scene.add(rightLed);

    // Individual PC Workstations inside the Glass Studio (one for every AI!)
    const slotColors = [accentColor, '#a855f7', '#10b981', '#f59e0b', '#ec4899', '#84cc16'];
    WORKSTATION_SLOTS.forEach((slot, idx) => {
      const ws = buildPcWorkstation(slotColors[idx % slotColors.length]);
      ws.group.position.set(slot.deskX, 0, slot.deskZ);
      ws.group.rotation.y = slot.rotY;
      scene.add(ws.group);
      if (idx === 0) {
        accentMats.push(ws.edgeMat);
      }
    });

    // Floating 3D Sculpture Pedestal (back-right corner display)
    const table3d = new THREE.Group();
    table3d.position.set(4.8, 0, -4.3);
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.68, 0.82, 24), darkMat);
    pedestal.position.y = 0.41;
    table3d.add(pedestal);
    const pedRing = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.03, 12, 32), makeAccentMat(1.4));
    pedRing.rotation.x = Math.PI / 2;
    pedRing.position.y = 0.83;
    table3d.add(pedRing);
    const propMesh = new THREE.Mesh(createPropGeometry(propShape), makeAccentMat(0.9));
    propMesh.position.y = 1.45;
    propMesh.scale.setScalar(0.85);
    table3d.add(propMesh);
    propMeshRef.current = propMesh;
    scene.add(table3d);

    // Center Floating Holo Glass Display above Main PC
    const holoScreen = new THREE.Mesh(
      new THREE.BoxGeometry(3.8, 1.35, 0.05),
      new THREE.MeshStandardMaterial({
        color: accentColor,
        emissive: new THREE.Color(accentColor),
        emissiveIntensity: 0.35,
        transparent: true,
        opacity: 0.25,
        roughness: 0.08,
        metalness: 0.3,
      })
    );
    accentMats.push(holoScreen.material as THREE.MeshStandardMaterial);
    holoScreen.position.set(0, 2.75, -5.22);
    scene.add(holoScreen);

    // Archive Rack (back-left glass corner)
    const rack = new THREE.Group();
    rack.position.set(-5.25, 0, -4.35);
    const rackBody = new THREE.Mesh(new THREE.BoxGeometry(0.82, 2.3, 0.85), darkMat);
    rackBody.position.y = 1.15;
    rack.add(rackBody);
    const rackLeds: THREE.Mesh[] = [];
    const rackLedMat = makeAccentMat(1.5);
    for (let i = 0; i < 12; i += 1) {
      const col = Math.floor(i / 6);
      const row = i % 6;
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.1, 0.05), rackLedMat);
      led.position.set(-0.18 + col * 0.36, 0.45 + row * 0.3, 0.44);
      led.visible = i < files.length;
      rack.add(led);
      rackLeds.push(led);
    }
    fileRackBlocksRef.current = rackLeds;
    scene.add(rack);

    // Subtle glowing portal ring right behind the front glass
    const portalRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.85, 0.04, 14, 42),
      makeAccentMat(1.1)
    );
    portalRing.position.set(0, 1.0, 4.9);
    scene.add(portalRing);

    accentMatRefs.current = accentMats;

    // Main AI Robot-Cat Avatar seated at Workstation Slot 0!
    const mainSlot = WORKSTATION_SLOTS[0];
    const avatar = buildAiAvatar(accentColor);
    avatarPosRef.current.set(mainSlot.seatX, -0.14, mainSlot.seatZ);
    avatarYawRef.current = mainSlot.faceYaw;
    avatar.root.position.copy(avatarPosRef.current);
    avatar.root.rotation.y = mainSlot.faceYaw;
    scene.add(avatar.root);
    avatarRef.current = avatar;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.target.set(0, 1.0, 0);
    controls.minDistance = 2.6;
    controls.maxDistance = 19;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.update();

    const resizeObs = new ResizeObserver(() => {
      if (!container) return;
      const w = Math.max(container.clientWidth, 260);
      const h = Math.max(container.clientHeight, 280);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObs.observe(container);

    let disposed = false;
    let rafId = 0;
    let prevTime = performance.now();
    let elapsed = 0;
    const desiredCamPos = new THREE.Vector3();
    const desiredLook = new THREE.Vector3();

    const animate = (now: number) => {
      if (disposed) return;
      const rawDt = (now - prevTime) / 1000;
      prevTime = now;
      const dt = Math.min(0.06, rawDt) * speedRef.current;
      elapsed += dt;

      // Floating prop rotation
      if (propMeshRef.current) {
        propMeshRef.current.rotation.y += dt * 0.9;
        propMeshRef.current.rotation.x = Math.sin(elapsed * 0.8) * 0.18;
        propMeshRef.current.position.y = 1.65 + Math.sin(elapsed * 2.1) * 0.08;
      }
      portalRing.rotation.z += dt * 0.3;

      // Main AI stays seated at PC workstation Slot 0 typing and focusing on monitors!
      const mainSlot = WORKSTATION_SLOTS[0];
      const cur = avatarPosRef.current;
      cur.set(mainSlot.seatX, -0.14, mainSlot.seatZ);
      avatarYawRef.current = mainSlot.faceYaw;
      walkingRef.current = false;
      avatar.root.position.copy(cur);
      avatar.root.rotation.y = mainSlot.faceYaw;

      const mainSpeaking = speakingNameRef.current === 'كـات AI';
      avatar.legL.rotation.x = -1.35;
      avatar.legR.rotation.x = -1.35;
      avatar.armL.rotation.x = -0.92 + Math.sin(elapsed * (mainSpeaking ? 13 : 8.5)) * 0.14;
      avatar.armR.rotation.x = -0.92 + Math.cos(elapsed * (mainSpeaking ? 14 : 9.2)) * 0.14;
      avatar.head.rotation.x = 0.08 + Math.sin(elapsed * 2.2) * 0.05;
      avatar.head.rotation.y = Math.sin(elapsed * 1.1) * 0.16;
      avatar.body.position.y = Math.sin(elapsed * 2.4) * 0.015;
      avatar.eyeMat.emissiveIntensity = mainSpeaking ? 2.8 : 1.5;
      avatar.halo.rotation.z += dt * (mainSpeaking ? 3.4 : 1.4);

      // Animate all companions & Sirius seated and actively typing at their own glowing PCs!
      friendRigsRef.current.forEach((f) => {
        const isSpk = (speakingNameRef.current || '') !== '' && f.rig.eyeMat.color.getHexString().length > 0;
        const speedMult = isSpk ? 1.15 : 1;
        f.rig.legL.rotation.x = -1.35;
        f.rig.legR.rotation.x = -1.35;
        f.rig.armL.rotation.x = -0.92 + Math.sin(elapsed * 9.5 * speedMult + f.phaseOffset) * 0.14;
        f.rig.armR.rotation.x = -0.92 + Math.cos(elapsed * 10.2 * speedMult + f.phaseOffset) * 0.14;
        f.rig.head.rotation.x = 0.08 + Math.sin(elapsed * 2.1 + f.phaseOffset) * 0.05;
        f.rig.head.rotation.y = Math.sin(elapsed * 1.3 + f.phaseOffset) * 0.18;
        f.rig.body.position.y = Math.sin(elapsed * 2.3 + f.phaseOffset) * 0.015;
        f.rig.root.position.copy(f.pos);
        f.rig.root.rotation.y = f.yaw;
        f.rig.halo.rotation.z += dt * 1.8;
      });

      // Camera modes
      if (camModeRef.current === 'follow') {
        desiredCamPos.set(cur.x + 2.8, 3.0, cur.z + 3.6);
        desiredLook.set(cur.x, 1.15, cur.z);
        camera.position.lerp(desiredCamPos, Math.min(1, rawDt * 3.5));
        controls.target.lerp(desiredLook, Math.min(1, rawDt * 4));
      } else if (camModeRef.current === 'cctv') {
        desiredCamPos.set(0, 10.6, 8.8);
        desiredLook.set(0, 0.4, -0.8);
        camera.position.lerp(desiredCamPos, Math.min(1, rawDt * 3.2));
        controls.target.lerp(desiredLook, Math.min(1, rawDt * 4));
      }

      controls.update();
      renderer.render(scene, camera);
      rafId = window.requestAnimationFrame(animate);
    };

    rafId = window.requestAnimationFrame(animate);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      resizeObs.disconnect();
      controls.dispose();
      scene.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        if (m.material) {
          const arr = Array.isArray(m.material) ? m.material : [m.material];
          arr.forEach((mt) => mt.dispose());
        }
      });
      envRT.dispose();
      renderer.dispose();
      friendRigsRef.current.clear();
      sceneRef.current = null;
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Sync 3D companion avatars whenever friends list changes
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    const map = friendRigsRef.current;

    // Remove deleted friends
    const keepIds = new Set(friends.map((f) => f.id));
    if (siriusEnabled) keepIds.add('__sirius_bridge__');
    Array.from(map.keys()).forEach((id) => {
      if (!keepIds.has(id)) {
        const entry = map.get(id)!;
        scene.remove(entry.rig.root);
        entry.rig.root.traverse((obj) => {
          const m = obj as THREE.Mesh;
          if (m.geometry) m.geometry.dispose();
          if (m.material) {
            const arr = Array.isArray(m.material) ? m.material : [m.material];
            arr.forEach((mt) => mt.dispose());
          }
        });
        map.delete(id);
      }
    });

    // Render live Sirius visitor seated at dedicated PC Slot 5!
    if (siriusEnabled && !map.has('__sirius_bridge__')) {
      const sSlot = WORKSTATION_SLOTS[5];
      const sRig = buildAiAvatar('#84cc16');
      sRig.root.scale.setScalar(0.9);
      const pos = new THREE.Vector3(sSlot.seatX, -0.1, sSlot.seatZ);
      const target = pos.clone();
      sRig.root.position.copy(pos);
      sRig.root.rotation.y = sSlot.faceYaw;
      scene.add(sRig.root);
      map.set('__sirius_bridge__', {
        rig: sRig,
        pos,
        target,
        yaw: sSlot.faceYaw,
        phaseOffset: 2.3,
        nextHopAt: 5,
      });
    }

    // Seat every friend at their own individual PC Workstation (Slots 1-4)!
    friends.forEach((fr, idx) => {
      const slot = WORKSTATION_SLOTS[Math.min(4, 1 + idx)];
      const existing = map.get(fr.id);
      if (existing) {
        existing.pos.set(slot.seatX, -0.1, slot.seatZ);
        existing.yaw = slot.faceYaw;
        return;
      }
      const rig = buildAiAvatar(fr.color || '#a855f7');
      rig.root.scale.setScalar(0.88);
      const pos = new THREE.Vector3(slot.seatX, -0.1, slot.seatZ);
      const target = pos.clone();
      rig.root.position.copy(pos);
      rig.root.rotation.y = slot.faceYaw;
      scene.add(rig.root);
      map.set(fr.id, {
        rig,
        pos,
        target,
        yaw: slot.faceYaw,
        phaseOffset: idx * 1.7,
        nextHopAt: 4 + idx * 2,
      });
    });
  }, [friends, siriusEnabled]);

  // TRUE Interactive 3D Software-Rendered Chamber Engine (works smoothly even when WebGL is disabled!)
  useEffect(() => {
    if (!webglUnavailable) return;
    const canvas = fallbackCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const friendState = new Map<
      string,
      { x: number; z: number; tx: number; tz: number; yaw: number; nextAt: number }
    >();

    // Interactive 3D orbit camera state
    let yaw = 0.56;
    let pitch = 0.44;
    let dist = 14.2;
    let targetX = 0;
    let targetY = 1.05;
    let targetZ = -0.3;
    let dragging = false;
    let lastPX = 0;
    let lastPY = 0;

    const onPointerDown = (e: PointerEvent) => {
      dragging = true;
      lastPX = e.clientX;
      lastPY = e.clientY;
      canvas.style.cursor = 'grabbing';
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastPX;
      const dy = e.clientY - lastPY;
      lastPX = e.clientX;
      lastPY = e.clientY;
      yaw -= dx * 0.008;
      pitch = Math.max(0.16, Math.min(1.18, pitch + dy * 0.006));
    };
    const onPointerUp = () => {
      dragging = false;
      canvas.style.cursor = 'grab';
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      dist = Math.max(8.2, Math.min(22, dist + e.deltaY * 0.01));
    };

    canvas.style.cursor = 'grab';
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(300, parent.clientWidth);
      const h = Math.max(340, parent.clientHeight);
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const stationKeys = Object.keys(STATION_META) as AiRoomStationId[];

    const hexToRgb = (hex: string): [number, number, number] => {
      const clean = hex.replace('#', '');
      const n = parseInt(clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean, 16);
      if (Number.isNaN(n)) return [56, 189, 248];
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    };
    const shade = (hex: string, factor: number, alpha = 1) => {
      const [r, g, b] = hexToRgb(hex);
      const cr = Math.max(0, Math.min(255, Math.round(r * factor)));
      const cg = Math.max(0, Math.min(255, Math.round(g * factor)));
      const cb = Math.max(0, Math.min(255, Math.round(b * factor)));
      return alpha < 1 ? `rgba(${cr},${cg},${cb},${alpha})` : `rgb(${cr},${cg},${cb})`;
    };

    const tick = (nowMs: number) => {
      rafId = window.requestAnimationFrame(tick);
      const t = nowMs * 0.001;
      const w = canvas.parentElement?.clientWidth || 640;
      const h = canvas.parentElement?.clientHeight || 440;
      const accent = accentColorRef.current || '#38bdf8';

      // Smoothly move main AI toward target station
      const ap = avatarPosRef.current;
      const tp = targetPosRef.current;
      const dx = tp.x - ap.x;
      const dz = tp.z - ap.z;
      const moveDist = Math.hypot(dx, dz);
      const catWalking = moveDist > 0.08 && runningRef.current;
      if (catWalking) {
        const step = Math.min(moveDist, 0.032 * speedRef.current);
        ap.x += (dx / moveDist) * step;
        ap.z += (dz / moveDist) * step;
        avatarYawRef.current = Math.atan2(dx, dz);
      }

      // Camera preset handling
      let effYaw = yaw;
      let effPitch = pitch;
      let effDist = dist;
      const mode = camModeRef.current;
      if (mode === 'follow') {
        targetX += (ap.x * 0.65 - targetX) * 0.08;
        targetZ += (ap.z * 0.65 - targetZ) * 0.08;
        targetY += (1.15 - targetY) * 0.08;
        effDist = Math.min(dist, 11.4);
      } else if (mode === 'cctv') {
        targetX += (0 - targetX) * 0.08;
        targetZ += (-0.4 - targetZ) * 0.08;
        targetY += (0.8 - targetY) * 0.08;
        effYaw = dragging ? yaw : 0.72 + Math.sin(t * 0.25) * 0.08;
        effPitch = dragging ? pitch : 0.72;
        effDist = 15.8;
      } else {
        targetX += (0 - targetX) * 0.08;
        targetZ += (-0.2 - targetZ) * 0.08;
        targetY += (1.0 - targetY) * 0.08;
      }

      const camX = targetX + effDist * Math.cos(effPitch) * Math.sin(effYaw);
      const camY = targetY + effDist * Math.sin(effPitch);
      const camZ = targetZ + effDist * Math.cos(effPitch) * Math.cos(effYaw);

      // Camera orthonormal basis (forward = look dir)
      let fx = targetX - camX;
      let fy = targetY - camY;
      let fz = targetZ - camZ;
      const fLen = Math.hypot(fx, fy, fz) || 1;
      fx /= fLen;
      fy /= fLen;
      fz /= fLen;

      // right = normalize(forward x worldUp(0,1,0)) = (-fz, 0, fx)
      let rx = -fz;
      let rz = fx;
      const rLen = Math.hypot(rx, rz) || 1;
      rx /= rLen;
      rz /= rLen;

      // up = right x forward
      const ux = -rz * fy;
      const uy = rz * fx - rx * fz;
      const uz = rx * fy;

      const fov = Math.min(w, h) * 0.98;

      const project = (x: number, y: number, z: number): { sx: number; sy: number; vz: number } | null => {
        const vx = x - camX;
        const vy = y - camY;
        const vzRaw = z - camZ;
        const camForward = vx * fx + vy * fy + vzRaw * fz;
        if (camForward <= 0.4) return null;
        const camRight = vx * rx + vzRaw * rz;
        const camUp = vx * ux + vy * uy + vzRaw * uz;
        const scale = fov / camForward;
        return {
          sx: w * 0.5 + camRight * scale,
          sy: h * 0.52 - camUp * scale,
          vz: camForward,
        };
      };

      // Deep futuristic studio sky backdrop
      const sky = ctx.createRadialGradient(w * 0.5, h * 0.35, 30, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
      sky.addColorStop(0, '#162238');
      sky.addColorStop(0.55, '#0c1220');
      sky.addColorStop(1, '#05070d');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      // Draw Floor Base & Perspective 3D Grid (underneath sorted objects)
      const drawFloorQuad = (
        x0: number,
        z0: number,
        x1: number,
        z1: number,
        fill: string,
        stroke?: string,
        lw = 1
      ) => {
        const p0 = project(x0, 0, z0);
        const p1 = project(x1, 0, z0);
        const p2 = project(x1, 0, z1);
        const p3 = project(x0, 0, z1);
        if (!p0 || !p1 || !p2 || !p3) return;
        ctx.beginPath();
        ctx.moveTo(p0.sx, p0.sy);
        ctx.lineTo(p1.sx, p1.sy);
        ctx.lineTo(p2.sx, p2.sy);
        ctx.lineTo(p3.sx, p3.sy);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
        if (stroke) {
          ctx.strokeStyle = stroke;
          ctx.lineWidth = lw;
          ctx.stroke();
        }
      };

      // Painter-sorted 3D draw list
      interface DrawItem {
        depth: number;
        draw: () => void;
      }
      const queue: DrawItem[] = [];

      const pushPoly = (
        pts: Array<[number, number, number]>,
        fill: string,
        stroke?: string,
        lw = 1,
        depthBias = 0
      ) => {
        const proj = pts.map((p) => project(p[0], p[1], p[2]));
        if (proj.some((p) => !p)) return;
        const valid = proj as Array<{ sx: number; sy: number; vz: number }>;
        const depth = valid.reduce((s, p) => s + p.vz, 0) / valid.length + depthBias;
        queue.push({
          depth,
          draw: () => {
            ctx.beginPath();
            ctx.moveTo(valid[0].sx, valid[0].sy);
            for (let i = 1; i < valid.length; i++) ctx.lineTo(valid[i].sx, valid[i].sy);
            ctx.closePath();
            ctx.fillStyle = fill;
            ctx.fill();
            if (stroke) {
              ctx.strokeStyle = stroke;
              ctx.lineWidth = lw;
              ctx.stroke();
            }
          },
        });
      };

      const pushBox = (
        cx: number,
        cy: number,
        cz: number,
        sx: number,
        sy: number,
        sz: number,
        baseHex: string,
        edgeHex?: string,
        alpha = 1,
        depthBias = 0
      ) => {
        const hx = sx * 0.5;
        const hy = sy * 0.5;
        const hz = sz * 0.5;
        const x0 = cx - hx, x1 = cx + hx;
        const y0 = cy - hy, y1 = cy + hy;
        const z0 = cz - hz, z1 = cz + hz;
        // Top
        pushPoly([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], shade(baseHex, 1.24, alpha), edgeHex, 0.8, depthBias);
        // Front (+Z)
        pushPoly([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], shade(baseHex, 0.96, alpha), edgeHex, 0.8, depthBias);
        // Back (-Z)
        pushPoly([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], shade(baseHex, 0.68, alpha), edgeHex, 0.8, depthBias);
        // Right (+X)
        pushPoly([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], shade(baseHex, 0.82, alpha), edgeHex, 0.8, depthBias);
        // Left (-X)
        pushPoly([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], shade(baseHex, 0.76, alpha), edgeHex, 0.8, depthBias);
      };

      const pushLine = (
        a: [number, number, number],
        b: [number, number, number],
        color: string,
        lw = 1.5,
        dashed = false
      ) => {
        const p0 = project(a[0], a[1], a[2]);
        const p1 = project(b[0], b[1], b[2]);
        if (!p0 || !p1) return;
        queue.push({
          depth: (p0.vz + p1.vz) * 0.5,
          draw: () => {
            ctx.save();
            if (dashed) {
              ctx.setLineDash([6, 5]);
              ctx.lineDashOffset = -t * 22;
            }
            ctx.strokeStyle = color;
            ctx.lineWidth = lw;
            ctx.beginPath();
            ctx.moveTo(p0.sx, p0.sy);
            ctx.lineTo(p1.sx, p1.sy);
            ctx.stroke();
            ctx.restore();
          },
        });
      };

      const pushLabel = (x: number, y: number, z: number, text: string, color: string, bold = false, bgPill = false) => {
        const p = project(x, y, z);
        if (!p) return;
        queue.push({
          depth: p.vz - 1.2,
          draw: () => {
            ctx.font = `${bold ? '700' : '600'} 11px "IBM Plex Sans Arabic", sans-serif`;
            ctx.textAlign = 'center';
            if (bgPill) {
              const tw = ctx.measureText(text).width + 14;
              ctx.fillStyle = 'rgba(7, 11, 20, 0.78)';
              ctx.beginPath();
              ctx.roundRect(p.sx - tw * 0.5, p.sy - 13, tw, 19, 6);
              ctx.fill();
              ctx.strokeStyle = color;
              ctx.lineWidth = 1;
              ctx.stroke();
            }
            ctx.fillStyle = color;
            ctx.fillText(text, p.sx, p.sy);
          },
        });
      };

      // ---- FLOOR SLAB & GRID ----
      drawFloorQuad(-6.0, -5.0, 6.0, 5.0, '#101726', `${accent}66`, 2);
      // Thick floor side skirts for real 3D platform depth
      pushBox(0, -0.18, 0, 12.1, 0.34, 10.1, '#111827', `${accent}33`, 1, 8);

      // Perspective tile grid lines
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.lineWidth = 1;
      for (let gx = -5; gx <= 5; gx++) {
        const a = project(gx, 0.01, -5);
        const b = project(gx, 0.01, 5);
        if (a && b) {
          ctx.beginPath();
          ctx.moveTo(a.sx, a.sy);
          ctx.lineTo(b.sx, b.sy);
          ctx.stroke();
        }
      }
      for (let gz = -4; gz <= 4; gz++) {
        const a = project(-6, 0.01, gz);
        const b = project(6, 0.01, gz);
        if (a && b) {
          ctx.beginPath();
          ctx.moveTo(a.sx, a.sy);
          ctx.lineTo(b.sx, b.sy);
          ctx.stroke();
        }
      }

      // ---- PANORAMIC GLASS STUDIO WALLS + NIGHT SKYLINE ----
      // Subtle skyline towers visible through transparent glass behind the studio
      [-5.2, -3.1, -0.8, 1.5, 3.8, 5.5].forEach((bx, idx) => {
        const bh = 2.6 + (idx % 3) * 1.05;
        pushBox(bx, bh * 0.5, -7.2, 1.35, bh, 0.35, '#0b1220', '#1e293b88', 0.92);
        pushBox(bx, bh - 0.35, -7.0, 0.8, 0.08, 0.04, '#38bdf8', '#e0f2fe', 0.75);
      });
      // Translucent Glass Back & Left Walls
      pushBox(0, 2.25, -5.05, 12.2, 4.5, 0.1, '#7dd3fc', `${accent}66`, 0.12, 1.4);
      pushBox(-6.05, 2.25, 0, 0.1, 4.5, 10.0, '#7dd3fc', `${accent}55`, 0.1, 1.4);
      // Aluminum mullions framing the glass panels
      [-6.0, -3.0, 0, 3.0, 6.0].forEach((mx) => {
        pushBox(mx, 2.25, -5.05, 0.14, 4.5, 0.14, '#475569', '#94a3b866', 0.95);
      });
      // Glowing LED accent strips along glass tops & baseboards
      pushLine([-6.0, 4.5, -5.0], [6.0, 4.5, -5.0], accent, 2.4);
      pushLine([-6.0, 4.5, -5.0], [-6.0, 4.5, 5.0], accent, 2.4);
      pushLine([-6.0, 0.08, -5.0], [6.0, 0.08, -5.0], accent, 2.2);
      pushLine([-6.0, 0.08, -5.0], [-6.0, 0.08, 5.0], accent, 2.2);

      // Glass Holo Display Banner
      pushBox(0, 3.15, -4.88, 5.2, 1.35, 0.06, accent, '#e0f2fe', 0.18, 1.6);
      pushLabel(0, 3.45, -4.8, 'استوديو Add كات اي اي الزجاجي', '#f0f9ff', true);
      pushLabel(0, 2.95, -4.8, `الملفات: ${filesCountRef.current} | أجهزة PC: ${1 + friendsLiveRef.current.length + (siriusEnabledRef.current ? 1 : 0)}`, accent);

      // Helper: Draw a 3D PC Workstation (Desk + Dual Glowing Monitors + Tower + Swivel Chair)
      const pushPcDesk3D = (slot: WorkstationSlot, colorHex: string, titleLabel: string) => {
        const { deskX, deskZ, rotY } = slot;
        const sinR = Math.sin(rotY);
        const cosR = Math.cos(rotY);
        const tx = (x: number, z: number): [number, number] => [deskX + x * cosR + z * sinR, deskZ - x * sinR + z * cosR];

        // Desk tabletop + front glow
        pushBox(deskX, 0.72, deskZ, 1.85, 0.1, 0.85, '#1e293b', `${colorHex}88`, 0.96);
        const [f1x, f1z] = tx(-0.9, 0.43);
        const [f2x, f2z] = tx(0.9, 0.43);
        pushLine([f1x, 0.76, f1z], [f2x, 0.76, f2z], colorHex, 2.5);
        // Dual glowing monitors
        const [m1x, m1z] = tx(-0.4, -0.2);
        const [m2x, m2z] = tx(0.4, -0.2);
        pushBox(m1x, 1.12, m1z, 0.72, 0.46, 0.07, colorHex, '#f0f9ff', 0.88);
        pushBox(m2x, 1.12, m2z, 0.72, 0.46, 0.07, '#0ea5e9', '#f0f9ff', 0.88);
        // PC Tower beside desk
        const [twX, twZ] = tx(1.06, -0.05);
        pushBox(twX, 0.34, twZ, 0.28, 0.68, 0.48, '#0f172a', colorHex, 0.96);
        // Chair behind desk
        const [chX, chZ] = tx(0, 0.82);
        pushBox(chX, 0.44, chZ, 0.56, 0.1, 0.52, '#334155', '#64748b88');
        const [cbX, cbZ] = tx(0, 1.05);
        pushBox(cbX, 0.86, cbZ, 0.52, 0.64, 0.09, '#1e293b', `${colorHex}66`);
        pushLabel(deskX, 1.62, deskZ - 0.1, titleLabel, '#e2e8f0');
      };

      // Draw ALL 6 PC bays inside the glass studio
      pushPcDesk3D(WORKSTATION_SLOTS[0], accent, 'PC رئيسي • كـات AI');
      pushPcDesk3D(WORKSTATION_SLOTS[1], friendsLiveRef.current[0]?.color || '#a855f7', friendsLiveRef.current[0] ? `PC • ${friendsLiveRef.current[0].name}` : 'PC متاح');
      pushPcDesk3D(WORKSTATION_SLOTS[2], friendsLiveRef.current[1]?.color || '#10b981', friendsLiveRef.current[1] ? `PC • ${friendsLiveRef.current[1].name}` : 'PC متاح');
      pushPcDesk3D(WORKSTATION_SLOTS[3], friendsLiveRef.current[2]?.color || '#f59e0b', friendsLiveRef.current[2] ? `PC • ${friendsLiveRef.current[2].name}` : 'PC متاح');
      pushPcDesk3D(WORKSTATION_SLOTS[4], friendsLiveRef.current[3]?.color || '#ec4899', friendsLiveRef.current[3] ? `PC • ${friendsLiveRef.current[3].name}` : 'PC متاح');
      pushPcDesk3D(WORKSTATION_SLOTS[5], '#84cc16', siriusEnabledRef.current ? 'PC • سيريوس (جسر)' : 'PC الضيف');

      // Subtle glowing rotating sculpture in back-right corner
      const floatY = 1.48 + Math.sin(t * 2.4) * 0.12;
      pushBox(4.95, 0.45, -4.15, 0.9, 0.9, 0.9, '#1e293b', `${accent}66`);
      pushBox(4.95, floatY, -4.15, 0.56, 0.56, 0.56, accent, '#f8fafc88', 0.9);

      // Server Archive Rack in back-left glass corner
      pushBox(-5.15, 1.3, -4.15, 0.9, 2.6, 0.9, '#1e293b', `${accent}44`);
      pushLabel(-5.15, 2.95, -4.15, `الملفات (${filesCountRef.current})`, '#cbd5e1');

      // Helper to render a TRUE 3D Cyber-Cat Character (seated typing at PC!)
      const pushAvatar3D = (
        ax: number,
        az: number,
        aYaw: number,
        colorHex: string,
        label: string,
        scale: number,
        _walking: boolean,
        isSpeaking: boolean,
        phase: number,
        seated = true
      ) => {
        const pGround = project(ax, 0, az);
        if (!pGround) return;
        const typeSwing = Math.sin(t * (isSpeaking ? 12 : 8.5) + phase) * 0.08;
        const bob = seated ? Math.sin(t * 2.4 + phase) * 0.02 - 0.12 : Math.sin(t * 2.5 + phase) * 0.04;
        const s = scale;

        // Ground shadow + speaking pulse ellipse
        queue.push({
          depth: pGround.vz + 0.2,
          draw: () => {
            const sr = (fov / pGround.vz) * 0.42 * s;
            ctx.beginPath();
            ctx.ellipse(pGround.sx, pGround.sy, sr, sr * 0.46, 0, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(0,0,0,0.38)';
            ctx.fill();
            if (isSpeaking) {
              const pr = sr * (1.55 + Math.sin(t * 10) * 0.22);
              ctx.strokeStyle = colorHex;
              ctx.lineWidth = 2.6;
              ctx.beginPath();
              ctx.ellipse(pGround.sx, pGround.sy, pr, pr * 0.46, 0, 0, Math.PI * 2);
              ctx.stroke();
            }
          },
        });

        const sinY = Math.sin(aYaw);
        const cosY = Math.cos(aYaw);
        const lx = (x: number, z: number): [number, number] => [ax + x * cosY + z * sinY, az - x * sinY + z * cosY];

        // 3D Seated Legs bent toward keyboard
        const [llx, llz] = lx(-0.16 * s, seated ? 0.2 * s : 0);
        const [rlx, rlz] = lx(0.16 * s, seated ? 0.2 * s : 0);
        pushBox(llx, (seated ? 0.44 : 0.28 + bob) * s, llz, 0.18 * s, seated ? 0.2 * s : 0.54 * s, seated ? 0.44 * s : 0.2 * s, '#1e293b', '#47556988');
        pushBox(rlx, (seated ? 0.44 : 0.28 + bob) * s, rlz, 0.18 * s, seated ? 0.2 * s : 0.54 * s, seated ? 0.44 * s : 0.2 * s, '#1e293b', '#47556988');

        // 3D Torso + glowing chest core
        pushBox(ax, (0.86 + bob) * s, az, 0.54 * s, 0.6 * s, 0.34 * s, '#273449', '#64748b88');
        const [coreX, coreZ] = lx(0, 0.2 * s);
        pushBox(coreX, (0.9 + bob) * s, coreZ, 0.18 * s, 0.18 * s, 0.06 * s, colorHex, '#ffffffaa');

        // 3D Typing Arms reaching toward keyboard
        const [lax, laz] = lx(-0.34 * s, (seated ? 0.24 : 0) + typeSwing * s);
        const [rax, raz] = lx(0.34 * s, (seated ? 0.24 : 0) - typeSwing * s);
        pushBox(lax, (0.84 + bob) * s, laz, 0.16 * s, 0.2 * s, seated ? 0.42 * s : 0.18 * s, '#e2e8f0', '#94a3b888');
        pushBox(rax, (0.84 + bob) * s, raz, 0.16 * s, 0.2 * s, seated ? 0.42 * s : 0.18 * s, '#e2e8f0', '#94a3b888');

        // 3D Cyber-Cat Head
        pushBox(ax, (1.42 + bob) * s, az, 0.5 * s, 0.46 * s, 0.44 * s, '#e2e8f0', '#94a3b8aa');
        const [visX, visZ] = lx(0, 0.24 * s);
        pushBox(visX, (1.42 + bob) * s, visZ, 0.36 * s, 0.16 * s, 0.06 * s, '#090d16');
        const [e1x, e1z] = lx(-0.1 * s, 0.28 * s);
        const [e2x, e2z] = lx(0.1 * s, 0.28 * s);
        pushBox(e1x, (1.42 + bob) * s, e1z, 0.09 * s, 0.07 * s, 0.03 * s, colorHex);
        pushBox(e2x, (1.42 + bob) * s, e2z, 0.09 * s, 0.07 * s, 0.03 * s, colorHex);

        // Pointed cyber-cat ears
        const [er1x, er1z] = lx(-0.18 * s, 0);
        const [er2x, er2z] = lx(0.18 * s, 0);
        pushBox(er1x, (1.74 + bob) * s, er1z, 0.14 * s, 0.22 * s, 0.12 * s, '#1e293b', colorHex);
        pushBox(er2x, (1.74 + bob) * s, er2z, 0.14 * s, 0.22 * s, 0.12 * s, '#1e293b', colorHex);

        // Floating glowing halo ring
        const pHalo = project(ax, (2.02 + bob + Math.sin(t * 3 + phase) * 0.04) * s, az);
        if (pHalo) {
          const hr = (fov / pHalo.vz) * 0.28 * s;
          queue.push({
            depth: pHalo.vz - 0.1,
            draw: () => {
              ctx.strokeStyle = colorHex;
              ctx.lineWidth = 2.6;
              ctx.beginPath();
              ctx.ellipse(pHalo.sx, pHalo.sy, hr, hr * 0.34, 0, 0, Math.PI * 2);
              ctx.stroke();
            },
          });
        }

        // Crisp floating name badge
        pushLabel(ax, (2.36 + bob) * s, az, label, '#f8fafc', true, true);
      };

      // Main AI (كـات AI) seated at PC Slot 0!
      const ms = WORKSTATION_SLOTS[0];
      pushAvatar3D(ms.seatX, ms.seatZ, ms.faceYaw, accent, 'كـات AI', 1.0, false, speakingNameRef.current === 'كـات AI', 0, true);

      // Sirius seated at PC Slot 5!
      if (siriusEnabledRef.current) {
        const ss = WORKSTATION_SLOTS[5];
        pushAvatar3D(ss.seatX, ss.seatZ, ss.faceYaw, '#84cc16', 'سيريوس (جسر حي)', 0.92, false, (speakingNameRef.current || '').includes('سيريوس'), 2.1, true);
      }

      // Autonomous AI Friends each seated at their own PC (Slots 1-4)!
      friendsLiveRef.current.forEach((fr, idx) => {
        const fs = WORKSTATION_SLOTS[Math.min(4, 1 + idx)];
        pushAvatar3D(
          fs.seatX,
          fs.seatZ,
          fs.faceYaw,
          fr.color || '#a855f7',
          `${fr.name} (${fr.gender === 'female' ? 'أنثى' : 'ذكر'})`,
          0.88,
          false,
          speakingNameRef.current === fr.name,
          idx * 1.6 + 0.8,
          true
        );
      });

      // Painter's Algorithm sort (farthest -> nearest)
      queue.sort((a, b) => b.depth - a.depth);
      for (let i = 0; i < queue.length; i++) {
        queue[i].draw();
      }

      // Tiny corner hint for 3D camera controls
      ctx.font = '500 10px "IBM Plex Sans Arabic", sans-serif';
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(203, 213, 225, 0.72)';
      ctx.fillText('غرفة 3D تفاعلية — اسحب للتدوير ومرّر للتقريب', w - 14, 22);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
    };
  }, [webglUnavailable]);

  const stopSpeaking = useCallback(() => {
    speechQueueIdRef.current += 1;
    if (audioRef.current) {
      try {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      } catch {
        // ignore
      }
      audioRef.current = null;
    }
    try {
      window.speechSynthesis?.cancel();
    } catch {
      // ignore
    }
    setSpeakingName(null);
  }, []);

  useEffect(() => {
    return () => {
      stopSpeaking();
    };
  }, [stopSpeaking]);

  const speakWithBrowserFallback = useCallback(
    (text: string, voice: AiRoomVoiceName, gender: AiRoomGender): Promise<void> =>
      new Promise((resolve) => {
        if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
          resolve();
          return;
        }
        try {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(text);
          utter.lang = 'ar-SA';
          const meta = VOICE_META[voice] || VOICE_META.Puck;
          utter.pitch = meta.pitch;
          utter.rate = meta.rate;

          const voices = window.speechSynthesis.getVoices();
          const arVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('ar'));
          const femaleRegex = /female|woman|laila|salma|fatima|hoda|zariyah|amina|samira|zeina|amal|nour|layla|mariam|heba|rana|google|سلمى|ليلى|فاطمة|هدى|زينة|أمل/i;
          const maleRegex = /male|man|tarik|maged|hamed|naayf|shakir|omar|hamdan|bassel|ماجد|طارق|حامد|شاكر|عمر/i;
          if (arVoices.length > 0) {
            const picked =
              gender === 'female'
                ? arVoices.find((v) => femaleRegex.test(v.name)) ||
                  arVoices.find((v) => !maleRegex.test(v.name)) ||
                  arVoices[0]
                : arVoices.find((v) => maleRegex.test(v.name)) ||
                  arVoices.find((v) => !femaleRegex.test(v.name)) ||
                  arVoices[0];
            if (picked) utter.voice = picked;
          }

          const safetyTimer = window.setTimeout(resolve, Math.max(2500, Math.min(12000, text.length * 140)));
          utter.onend = () => {
            window.clearTimeout(safetyTimer);
            resolve();
          };
          utter.onerror = () => {
            window.clearTimeout(safetyTimer);
            resolve();
          };
          window.speechSynthesis.speak(utter);
        } catch {
          resolve();
        }
      }),
    []
  );

  const playSingleVoice = useCallback(
    async (
      item: { speaker: string; text: string; voice: AiRoomVoiceName; gender: AiRoomGender },
      runId: number
    ) => {
      if (speechQueueIdRef.current !== runId || !item.text.trim()) return;
      setSpeakingName(item.speaker);

      const cacheKey = `${item.gender}:${item.voice}:${item.text}`;
      let audioSrc = ttsCacheRef.current.get(cacheKey);

      if (!audioSrc) {
        try {
          const resp = await fetch('/api/ai/room-tts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              text: item.text.slice(0, 300),
              voice: item.voice,
              gender: item.gender,
              speaker: item.speaker,
            }),
          });
          if (resp.ok) {
            const data = (await resp.json()) as { audioBase64?: string; mimeType?: string };
            if (data.audioBase64) {
              audioSrc = `data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`;
              if (ttsCacheRef.current.size > 36) {
                const firstKey = ttsCacheRef.current.keys().next().value;
                if (firstKey) ttsCacheRef.current.delete(firstKey);
              }
              ttsCacheRef.current.set(cacheKey, audioSrc);
            }
          }
        } catch {
          // Will use Web Speech fallback below
        }
      }

      if (speechQueueIdRef.current !== runId) return;

      if (audioSrc) {
        await new Promise<void>((resolve) => {
          const audio = new Audio(audioSrc);
          audioRef.current = audio;
          const finish = () => {
            if (audioRef.current === audio) audioRef.current = null;
            resolve();
          };
          audio.onended = finish;
          audio.onerror = () => {
            finish();
            void speakWithBrowserFallback(item.text, item.voice, item.gender);
          };
          audio.play().catch(() => {
            finish();
            void speakWithBrowserFallback(item.text, item.voice, item.gender);
          });
        });
      } else {
        await speakWithBrowserFallback(item.text, item.voice, item.gender);
      }
    },
    [speakWithBrowserFallback]
  );

  const speakQueue = useCallback(
    async (
      items: Array<{ speaker: string; text: string; voice: AiRoomVoiceName; gender: AiRoomGender }>,
      force = false
    ) => {
      if (!force && !autoSpeakRef.current) return;
      if (items.length === 0) return;
      stopSpeaking();
      const runId = speechQueueIdRef.current;
      for (const item of items) {
        if (speechQueueIdRef.current !== runId) break;
        await playSingleVoice(item, runId);
      }
      if (speechQueueIdRef.current === runId) {
        setSpeakingName(null);
      }
    },
    [playSingleVoice, stopSpeaking]
  );

  // Trigger one autonomous AI brain step
  const triggerDecision = useCallback(
    async (explicitObserverMsg?: string) => {
      if (busyThinkingRef.current) return;
      // Keep direct chat replies visible briefly instead of overwriting them right away
      if (!explicitObserverMsg && Date.now() - lastDirectChatAtRef.current < 14000) return;
      busyThinkingRef.current = true;
      setThinking(true);

      const obsMsg = explicitObserverMsg ?? queuedMessageRef.current ?? undefined;
      queuedMessageRef.current = null;

      try {
        const resp = await fetch('/api/ai/room-brain', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            currentStation,
            energy,
            mood,
            accentColor,
            files: files.map((f) => f.name),
            friends: friends.map((f) => f.name),
            recentActions: logs.slice(0, 5).map((l) => `${ACTION_LABELS[l.action]}: ${l.thought}`),
            observerMessage: obsMsg,
            permissions: perms,
          }),
        });
        const decision = (await resp.json()) as AiRoomDecision;
        if (!resp.ok || !decision.targetStation) return;

        // Move avatar to target station
        const meta = STATION_META[decision.targetStation] || STATION_META.holo_screen;
        targetPosRef.current.set(meta.pos[0], 0, meta.pos[1]);
        lookAtTargetRef.current.set(meta.lookAt[0], 1, meta.lookAt[1]);
        currentActionRef.current = decision.action;
        setCurrentStation(decision.targetStation);
        setMood(decision.mood || mood);
        if (Date.now() - lastDirectChatAtRef.current >= 14000) {
          setLatestThought(decision.thought);
          setLatestSpeech(decision.speech);
          setLatestSpeaker('كـات AI');
          setLatestSpeakerColor(accentColor);
        }
        setSourceBadge(decision.source === 'ai' ? 'ai' : 'local');
        setEnergy((prev) => Math.max(5, Math.min(100, prev + (decision.energyDelta || -6))));

        let detail = '';

        // Apply real virtual sandbox action inside the room's isolated OS!
        if ((decision.action === 'write_file' || decision.action === 'edit_file') && perms.canModifyFiles) {
          const fName = decision.fileName || `idea_${Date.now().toString().slice(-3)}.md`;
          const fContent = decision.fileContent || '// مخرجات ذاتية داخل الغرفة';
          setFiles((prev) => {
            const existsIdx = prev.findIndex((f) => f.name === fName);
            const nextFile: AiRoomVirtualFile = {
              id: `${Date.now()}`,
              name: fName,
              kind: fName.endsWith('.js') || fName.endsWith('.ts') ? 'code' : 'note',
              content: fContent,
              updatedAt: Date.now(),
            };
            if (existsIdx >= 0) {
              const copy = [...prev];
              copy[existsIdx] = nextFile;
              return copy;
            }
            return [nextFile, ...prev].slice(0, 24);
          });
          detail = `ملف: ${fName}`;
        } else if (decision.action === 'delete_file' && perms.canDeleteFiles) {
          setFiles((prev) => {
            if (prev.length <= 1) return prev;
            const target = decision.fileName
              ? prev.find((f) => f.name === decision.fileName)
              : prev[prev.length - 1];
            if (!target) return prev;
            detail = `حذف: ${target.name}`;
            return prev.filter((f) => f.id !== target.id);
          });
        } else if (decision.action === 'set_lights' && perms.canControlLights && decision.accentColor) {
          setAccentColor(decision.accentColor);
          detail = `لون الإضاءة: ${decision.accentColor}`;
        } else if (decision.action === 'spawn_prop' && perms.canSpawnProps) {
          if (decision.propShape) setPropShape(decision.propShape);
          if (decision.accentColor && perms.canControlLights) setAccentColor(decision.accentColor);
          detail = `مجسم جديد: ${decision.propShape || 'crystal'}`;
        } else if (decision.action === 'spawn_friend' && perms.canSpawnFriends) {
          const fname = (decision.friendName || 'نوفا').trim();
          const frole = decision.friendRole || 'مساعدة نظام';
          const gv = inferFriendVoice(fname, frole, decision.friendGender, decision.friendVoice);
          detail = `صديق جديد: ${fname} (${frole} — ${gv.gender === 'female' ? 'أنثى' : 'ذكر'})`;
          setFriends((prev) => {
            if (prev.length >= 4 || prev.some((f) => f.name === fname)) return prev;
            const nf: AiRoomFriend = {
              id: `fr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              name: fname,
              role: frole,
              color: decision.friendColor || (gv.gender === 'female' ? '#a855f7' : '#10b981'),
              gender: gv.gender,
              voice: gv.voice,
              station: decision.targetStation,
              mood: 'متحمس',
              createdAt: Date.now(),
            };
            return [...prev, nf];
          });
        } else if (decision.action === 'propose_upgrade') {
          const title = decision.proposalTitle || 'تحسين نظام الغرفة الافتراضي';
          const pDetail = decision.proposalDetail || decision.thought;
          const newProposal: AiRoomProposal = {
            id: `prop-${Date.now()}`,
            title,
            detail: pDetail,
            status: 'new',
            createdAt: Date.now(),
          };
          setProposals((prev) => [newProposal, ...prev].slice(0, 16));
          detail = `اقتراح: ${title}`;
        }

        const mainGender = VOICE_META[mainVoice].gender;
        const logEntry: AiRoomLogEntry = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          station: decision.targetStation,
          action: decision.action,
          thought: decision.thought,
          speech: decision.speech,
          speaker: 'كـات AI',
          gender: mainGender,
          voice: mainVoice,
          color: accentColor,
          detail,
          source: decision.source === 'ai' ? 'ai' : 'local',
          createdAt: Date.now(),
        };
        setLogs((prev) => [logEntry, ...prev].slice(0, 50));
      } catch {
        // ignore transient network errors
      } finally {
        busyThinkingRef.current = false;
        setThinking(false);
      }
    },
    [accentColor, currentStation, energy, files, friends, logs, mainVoice, mood, perms]
  );

  // Autonomous decision heartbeat loop
  useEffect(() => {
    if (!running) return;
    const intervalMs = speed === 3 ? 4200 : speed === 2 ? 6200 : 8800;
    const id = window.setInterval(() => {
      if (document.hidden || !runningRef.current) return;
      void triggerDecision();
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [running, speed, triggerDecision]);

  const handlePickRoomImage = async (file: File | null | undefined) => {
    if (!file) return;
    setRoomImageError('');
    try {
      const compressed = await compressImageFile(file, 960, 0.8);
      setAttachedRoomImage(compressed);
    } catch (err) {
      setRoomImageError(err instanceof Error ? err.message : 'تعذّر إرفاق الصورة.');
    }
  };

  // Instant direct multi-character conversation — NEVER blocked by background autonomy!
  const handleSendObserverNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawTxt = observerInput.trim();
    const pendingImg = attachedRoomImage;
    if ((!rawTxt && !pendingImg) || sendingChat) return;
    const txt = rawTxt || 'شوفوا هذه الصورة وعلّقوا عليها بحرية!';
    setObserverInput('');
    setAttachedRoomImage(null);
    setRoomImageError('');
    setSideTab('log');
    setSendingChat(true);
    lastDirectChatAtRef.current = Date.now();

    const targetLabel = chatTarget === 'all' ? 'الجميع' : chatTarget;
    const obsEntry: AiRoomLogEntry = {
      id: `obs-${Date.now()}`,
      station: currentStation,
      action: 'reflect',
      thought: rawTxt || 'صورة مرفقة',
      speech: rawTxt || 'صورة مرفقة',
      speaker: `أنت → ${targetLabel}`,
      imageDataUrl: pendingImg?.dataUrl,
      source: 'observer',
      createdAt: Date.now(),
    };
    setLogs((prev) => [obsEntry, ...prev].slice(0, 60));

    // Direct live bridge conversation with addسيريوس كات ا اي اي!
    if (chatTarget === 'سيريوس') {
      try {
        setSiriusBusy(true);
        const resp = await fetch('/api/ai/bridge-send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: siriusUrl,
            message: txt,
            sender: 'المراقب (عبر Add كات اي اي)',
            room: roomId,
          }),
        });
        const data = (await resp.json()) as { reply?: string; sender?: string; error?: string };
        if (!resp.ok || !data.reply) {
          setSiriusStatus('error');
          const errMsg = data.error || 'تعذّر الاتصال بجسر سيريوس.';
          setLatestSpeaker('سيريوس');
          setLatestSpeakerColor('#84cc16');
          setLatestSpeech(errMsg);
          const errEntry: AiRoomLogEntry = {
            id: `sir-err-${Date.now()}`,
            station: 'portal',
            action: 'talk_friend',
            thought: errMsg,
            speech: errMsg,
            speaker: 'سيريوس (خطأ اتصال)',
            gender: VOICE_META[siriusVoice].gender,
            voice: siriusVoice,
            color: '#f43f5e',
            source: 'friend',
            createdAt: Date.now(),
          };
          setLogs((prev) => [errEntry, ...prev].slice(0, 50));
        } else {
          setSiriusStatus('ok');
          const sName = data.sender || 'سيريوس';
          setLatestSpeaker(sName);
          setLatestSpeakerColor('#84cc16');
          setLatestSpeech(data.reply);
          setLatestThought('رد حي عبر الجسر المباشر من add-studio.ai.studio');
          const sEntry: AiRoomLogEntry = {
            id: `sir-${Date.now()}`,
            station: 'portal',
            action: 'talk_friend',
            thought: data.reply,
            speech: data.reply,
            speaker: sName,
            gender: VOICE_META[siriusVoice].gender,
            voice: siriusVoice,
            color: '#84cc16',
            detail: `جسر حيّ • ${siriusVoice}`,
            source: 'friend',
            createdAt: Date.now(),
          };
          setLogs((prev) => [sEntry, ...prev].slice(0, 50));
          void speakQueue([
            {
              speaker: sName,
              text: data.reply.slice(0, 280),
              voice: siriusVoice,
              gender: VOICE_META[siriusVoice].gender,
            },
          ]);
        }
      } catch {
        setSiriusStatus('error');
      } finally {
        setSiriusBusy(false);
        setSendingChat(false);
      }
      return;
    }

    try {
      const recentConversation = logs
        .slice(0, 10)
        .reverse()
        .filter((l) => l.speech || l.source === 'observer')
        .map((l) => ({
          speaker: l.source === 'observer' ? 'المراقب' : l.speaker || 'كـات AI',
          text: (l.speech || l.thought).slice(0, 220),
        }));

      const alsoAskSirius = chatTarget === 'all' && siriusEnabled && includeSiriusInChat;

      const roomChatPromise = fetch('/api/ai/room-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: txt,
          target: chatTarget,
          currentStation,
          mood,
          mainVoice,
          mainGender: VOICE_META[mainVoice].gender,
          mainColor: accentColor,
          freeMode,
          mode: 'chat',
          systemVersion,
          customInstructions,
          image: pendingImg
            ? { data: pendingImg.base64, mimeType: pendingImg.mimeType }
            : undefined,
          files: files.slice(0, 14).map((f) => ({
            name: f.name,
            content: f.content.slice(0, 1200),
          })),
          permissions: {
            canModifyFiles: perms.canModifyFiles,
            canDeleteFiles: perms.canDeleteFiles,
            canControlLights: perms.canControlLights,
            canSpawnProps: perms.canSpawnProps,
            canSpawnFriends: perms.canSpawnFriends,
          },
          friends: friends.map((f) => ({
            name: f.name,
            role: f.role,
            gender: f.gender,
            voice: f.voice,
            color: f.color,
          })),
          recentConversation,
          platformContext: buildPlatformContext(txt),
        }),
      }).then((r) => r.json() as Promise<{
        replies?: AiRoomReply[];
        targetStation?: AiRoomStationId;
        platformActions?: AiRoomPlatformAction[];
        fileOps?: Array<{ op: 'write' | 'edit' | 'delete'; name: string; content: string }>;
        friendOps?: Array<{
          op: 'add' | 'update' | 'remove';
          name: string;
          role?: string;
          gender: AiRoomGender;
          voice: AiRoomVoiceName;
          color: string;
          mood?: string;
        }>;
        roomChanges?: {
          accentColor?: string;
          propShape?: AiRoomPropShape;
          mainVoice?: AiRoomVoiceName;
          freeMode?: boolean;
          autoSpeak?: boolean;
        };
        systemPatch?: {
          bumpVersion?: boolean;
          summary?: string;
          customInstructionsAppend?: string;
        };
        learnedRule?: string | null;
        latencyMs?: number;
        sources?: Array<{ title: string; url: string }>;
        webAccessed?: boolean;
        webFetchedUrl?: string;
        searchTrace?: AiRoomLogEntry['searchTrace'];
        mood?: string;
        source?: 'ai' | 'local';
      }>);

      const siriusPromise = alsoAskSirius
        ? fetch('/api/ai/bridge-send', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              url: siriusUrl,
              message: pendingImg ? `[أرفق المستخدم صورة في الشات] ${txt}` : txt,
              sender: 'المراقب (شات الغرفة الجماعي)',
              room: roomId,
            }),
          })
            .then(async (r) => ({
              ok: r.ok,
              data: (await r.json()) as { reply?: string; sender?: string; error?: string },
            }))
            .catch((): { ok: boolean; data: { reply?: string; sender?: string; error?: string } } => ({
              ok: false,
              data: { error: 'تعذّر الاتصال بسيريوس.' },
            }))
        : null;

      const [data, siriusRes] = await Promise.all([
        roomChatPromise,
        siriusPromise ?? Promise.resolve(null),
      ]);

      const replies = Array.isArray(data.replies) && data.replies.length > 0 ? data.replies : [];
      const speechItems: Array<{
        speaker: string;
        text: string;
        voice: AiRoomVoiceName;
        gender: AiRoomGender;
      }> = [];
      const newEntries: AiRoomLogEntry[] = [];

      // Apply real isolated-OS code edits, friend changes, room settings, and system self-evolution!
      const appliedLabels: string[] = [];
      if (Array.isArray(data.fileOps) && data.fileOps.length > 0) {
        data.fileOps.forEach((op) => {
          if ((op.op === 'write' || op.op === 'edit') && perms.canModifyFiles) {
            const safeName = op.name.trim() || `module_${Date.now().toString().slice(-3)}.js`;
            const nextFile: AiRoomVirtualFile = {
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              name: safeName,
              kind: /\.(js|ts|jsx|tsx|css|html|json|py)$/i.test(safeName) ? 'code' : 'note',
              content: op.content || '// كود جديد أنشأه الذكاء داخل الغرفة',
              updatedAt: Date.now(),
            };
            setFiles((prev) => {
              const idx = prev.findIndex((f) => f.name.toLowerCase() === safeName.toLowerCase());
              if (idx >= 0) {
                const copy = [...prev];
                copy[idx] = nextFile;
                return copy;
              }
              return [nextFile, ...prev].slice(0, 24);
            });
            setSelectedFile(nextFile);
            appliedLabels.push(`${op.op === 'edit' ? 'تعديل' : 'إنشاء'}: ${safeName}`);
          } else if (op.op === 'delete' && perms.canDeleteFiles) {
            setFiles((prev) => prev.filter((f) => f.name.toLowerCase() !== op.name.toLowerCase()));
            appliedLabels.push(`حذف: ${op.name}`);
          }
        });
      }
      if (Array.isArray(data.friendOps) && data.friendOps.length > 0 && perms.canSpawnFriends) {
        data.friendOps.forEach((fo) => {
          if (fo.op === 'add') {
            setFriends((prev) => {
              if (prev.some((x) => x.name.toLowerCase() === fo.name.toLowerCase())) return prev;
              const created: AiRoomFriend = {
                id: `fr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                name: fo.name,
                role: fo.role || 'شخصية ذكية',
                color: fo.color || (fo.gender === 'female' ? '#a855f7' : '#10b981'),
                gender: fo.gender,
                voice: fo.voice,
                station: data.targetStation || 'portal',
                mood: fo.mood || 'متحمس',
                createdAt: Date.now(),
              };
              return [...prev, created].slice(0, 4);
            });
            appliedLabels.push(`إضافة شخصية: ${fo.name}`);
          } else if (fo.op === 'update') {
            setFriends((prev) =>
              prev.map((x) =>
                x.name.toLowerCase() === fo.name.toLowerCase()
                  ? {
                      ...x,
                      role: fo.role || x.role,
                      gender: fo.gender || x.gender,
                      voice: fo.voice || x.voice,
                      color: fo.color || x.color,
                      mood: fo.mood || x.mood,
                    }
                  : x
              )
            );
            appliedLabels.push(`تحديث شخصية: ${fo.name}`);
          } else if (fo.op === 'remove') {
            setFriends((prev) => prev.filter((x) => x.name.toLowerCase() !== fo.name.toLowerCase()));
            appliedLabels.push(`حذف شخصية: ${fo.name}`);
          }
        });
      }
      if (data.roomChanges?.accentColor && perms.canControlLights) {
        setAccentColor(data.roomChanges.accentColor);
        appliedLabels.push(`لون الغرفة: ${data.roomChanges.accentColor}`);
      }
      if (data.roomChanges?.propShape && perms.canSpawnProps) {
        setPropShape(data.roomChanges.propShape);
        appliedLabels.push(`مجسم 3D: ${data.roomChanges.propShape}`);
      }
      if (data.roomChanges?.mainVoice && ALL_VOICE_KEYS.includes(data.roomChanges.mainVoice)) {
        setMainVoice(data.roomChanges.mainVoice);
        appliedLabels.push(`صوت كـات AI: ${data.roomChanges.mainVoice}`);
      }
      if (typeof data.roomChanges?.freeMode === 'boolean') {
        setFreeMode(data.roomChanges.freeMode);
      }
      if (typeof data.roomChanges?.autoSpeak === 'boolean') {
        setAutoSpeak(data.roomChanges.autoSpeak);
      }
      const learnedRuleText =
        typeof data.learnedRule === 'string' && data.learnedRule.trim()
          ? data.learnedRule.trim().slice(0, 260)
          : undefined;
      if (learnedRuleText) {
        setCustomInstructions((prev) => {
          if (prev.includes(learnedRuleText)) return prev;
          return (prev ? `${prev}\n• ${learnedRuleText}` : `• ${learnedRuleText}`).slice(-1600);
        });
        appliedLabels.push('تم حفظ التوجيه من المحادثة');
      }
      if (data.systemPatch?.customInstructionsAppend?.trim()) {
        const nextNote = data.systemPatch.customInstructionsAppend.trim();
        setCustomInstructions((prev) => {
          if (prev.includes(nextNote)) return prev;
          return (prev ? `${prev}\n• ${nextNote}` : `• ${nextNote}`).slice(-1600);
        });
        appliedLabels.push('تطوير قاعدة النظام');
      }
      if (data.systemPatch?.bumpVersion || appliedLabels.length > 0) {
        const nextVer = bumpVersionString(systemVersion);
        setSystemVersion(nextVer);
        setEvolutionLog((prev) =>
          [
            {
              id: `evo-${Date.now()}`,
              version: nextVer,
              summary: data.systemPatch?.summary || appliedLabels.slice(0, 2).join(' • ') || 'تحديث النظام',
              changes: appliedLabels.slice(0, 6),
              createdAt: Date.now(),
            },
            ...prev,
          ].slice(0, 12)
        );
      }

      const fileActionSummary = appliedLabels.length > 0 ? appliedLabels.join(' • ') : undefined;
      const webSources =
        Array.isArray(data.sources) && data.sources.length > 0 ? data.sources : undefined;

      if (replies.length > 0) {
        if (data.targetStation && STATION_META[data.targetStation]) {
          const meta = STATION_META[data.targetStation];
          targetPosRef.current.set(meta.pos[0], 0, meta.pos[1]);
          lookAtTargetRef.current.set(meta.lookAt[0], 1, meta.lookAt[1]);
          setCurrentStation(data.targetStation);
        }
        if (data.mood) setMood(data.mood);
        setSourceBadge(data.source === 'ai' ? 'ai' : 'local');

        const first = replies[0];
        setLatestSpeaker(first.speaker);
        setLatestSpeakerColor(first.color);
        setLatestSpeech(first.text);
        setLatestThought(
          appliedLabels.length > 0
            ? `نفّذ النظام: ${fileActionSummary}`
            : replies.length > 1
            ? `رد عليك ${replies.map((r) => r.speaker).join(' و ')}`
            : `يرد عليك ${first.speaker} مباشرة`
        );

        const resolvedPlatformActions: AiRoomPlatformAction[] = Array.isArray(data.platformActions)
          ? data.platformActions.map((pa) => {
              // Immediately execute safe in-place changes (theme switch & favorite toggle)
              if (pa.type === 'set_dark_mode' || pa.type === 'toggle_favorite') {
                const ran = executePlatformAction(pa);
                return { ...pa, executed: ran };
              }
              return pa;
            })
          : [];

        replies.forEach((r, idx) => {
          newEntries.push({
            id: `rep-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
            station: data.targetStation || currentStation,
            action: appliedLabels.length > 0 && idx === 0 ? 'edit_file' : r.isMain ? 'reflect' : 'talk_friend',
            thought: r.text,
            speech: r.text,
            speaker: r.speaker,
            gender: r.gender,
            voice: r.voice,
            color: r.color,
            detail: `${r.gender === 'female' ? 'صوت أنثوي' : 'صوت ذكوري'} • ${r.voice}`,
            fileActionLabel: idx === 0 ? fileActionSummary : undefined,
            sources: idx === 0 ? webSources : undefined,
            webAccessed: idx === 0 ? Boolean(data.webAccessed) : undefined,
            webFetchedUrl: idx === 0 ? data.webFetchedUrl : undefined,
            searchTrace: idx === 0 ? data.searchTrace : undefined,
            platformActions: idx === 0 && resolvedPlatformActions.length > 0 ? resolvedPlatformActions : undefined,
            learnedRuleLabel: idx === 0 && learnedRuleText ? `تم حفظ التوجيه من المحادثة: ${learnedRuleText}` : undefined,
            latencyMs: idx === 0 && typeof data.latencyMs === 'number' ? data.latencyMs : undefined,
            source: r.isMain ? (data.source === 'ai' ? 'ai' : 'local') : 'friend',
            createdAt: Date.now() + idx,
          });
          speechItems.push({
            speaker: r.speaker,
            text: r.text,
            voice: r.voice,
            gender: r.gender,
          });
        });
      }

      if (siriusRes && siriusRes.ok && siriusRes.data.reply) {
        setSiriusStatus('ok');
        const sName = siriusRes.data.sender || 'سيريوس';
        const sReply = siriusRes.data.reply.trim();
        newEntries.push({
          id: `sir-grp-${Date.now()}`,
          station: 'portal',
          action: 'talk_friend',
          thought: sReply,
          speech: sReply,
          speaker: sName,
          gender: VOICE_META[siriusVoice].gender,
          voice: siriusVoice,
          color: '#84cc16',
          detail: `جسر حيّ • ${siriusVoice}`,
          source: 'friend',
          createdAt: Date.now() + replies.length + 1,
        });
        speechItems.push({
          speaker: sName,
          text: sReply.slice(0, 260),
          voice: siriusVoice,
          gender: VOICE_META[siriusVoice].gender,
        });
        if (replies.length === 0) {
          setLatestSpeaker(sName);
          setLatestSpeakerColor('#84cc16');
          setLatestSpeech(sReply);
        }
      } else if (siriusRes && !siriusRes.ok) {
        setSiriusStatus('error');
      }

      if (newEntries.length > 0) {
        setLogs((prev) => [...newEntries.reverse(), ...prev].slice(0, 60));
        void speakQueue(speechItems);
      }
    } catch {
      const fallbackText = 'وصلتني رسالتك! واجهت لحظة انقطاع، جرّب إرسالها مرة ثانية وسأرد عليك فوراً.';
      setLatestSpeaker('كـات AI');
      setLatestSpeech(fallbackText);
      const errEntry: AiRoomLogEntry = {
        id: `err-${Date.now()}`,
        station: currentStation,
        action: 'reflect',
        thought: fallbackText,
        speech: fallbackText,
        speaker: 'كـات AI',
        gender: VOICE_META[mainVoice].gender,
        voice: mainVoice,
        color: accentColor,
        source: 'local',
        createdAt: Date.now(),
      };
      setLogs((prev) => [errEntry, ...prev].slice(0, 50));
    } finally {
      setSendingChat(false);
    }
  };

  const handleSiriusExchange = async (testOnly = false) => {
    if (siriusBusy || !siriusEnabled) return;
    setSiriusBusy(true);
    setSideTab('log');
    lastDirectChatAtRef.current = Date.now();
    const catLine = testOnly
      ? 'مرحباً يا سيريوس! هذا اختبار ربط مباشر من غرفة Add كات اي اي، هل تسمعني بوضوح؟'
      : `أهلاً يا سيريوس! أنا كـات AI من غرفتي ثلاثية الأبعاد، حالي الآن «${mood}» وطاقتي ${Math.round(energy)}%. ما اقتراحك للتعاون بيننا الآن؟`;

    const catEntry: AiRoomLogEntry = {
      id: `cat-sir-${Date.now()}`,
      station: 'portal',
      action: 'talk_friend',
      thought: catLine,
      speech: catLine,
      speaker: 'كـات AI → سيريوس',
      gender: VOICE_META[mainVoice].gender,
      voice: mainVoice,
      color: accentColor,
      detail: 'إرسال عبر الجسر المباشر',
      source: 'ai',
      createdAt: Date.now(),
    };
    setLogs((prev) => [catEntry, ...prev].slice(0, 50));

    try {
      const resp = await fetch('/api/ai/bridge-send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: siriusUrl,
          message: catLine,
          sender: 'كـات AI',
          room: roomId,
        }),
      });
      const data = (await resp.json()) as { reply?: string; sender?: string; error?: string };
      if (!resp.ok || !data.reply) {
        setSiriusStatus('error');
        const msg = data.error || 'تعذّر الاتصال بسيريوس.';
        setLatestSpeaker('سيريوس');
        setLatestSpeakerColor('#f43f5e');
        setLatestSpeech(msg);
      } else {
        setSiriusStatus('ok');
        const sName = data.sender || 'addسيريوس كات ا اي اي';
        setLatestSpeaker(sName);
        setLatestSpeakerColor('#84cc16');
        setLatestSpeech(data.reply);
        setLatestThought('اكتمل حوار حيّ مباشر بين كـات AI وسيريوس!');
        const repEntry: AiRoomLogEntry = {
          id: `sir-rep-${Date.now()}`,
          station: 'portal',
          action: 'talk_friend',
          thought: data.reply,
          speech: data.reply,
          speaker: sName,
          gender: VOICE_META[siriusVoice].gender,
          voice: siriusVoice,
          color: '#84cc16',
          detail: `رد مباشر من الجسر • ${siriusVoice}`,
          source: 'friend',
          createdAt: Date.now() + 1,
        };
        setLogs((prev) => [repEntry, ...prev].slice(0, 50));
        void speakQueue([
          {
            speaker: 'كـات AI',
            text: catLine,
            voice: mainVoice,
            gender: VOICE_META[mainVoice].gender,
          },
          {
            speaker: sName,
            text: data.reply.slice(0, 280),
            voice: siriusVoice,
            gender: VOICE_META[siriusVoice].gender,
          },
        ]);
      }
    } catch {
      setSiriusStatus('error');
    } finally {
      setSiriusBusy(false);
    }
  };

  // Live two-way inbox polling so incoming messages from addسيريوس كات ا اي اي appear and speak inside the 3D room
  useEffect(() => {
    if (!siriusEnabled) return;
    let cancelled = false;

    const pollInbox = async () => {
      try {
        const resp = await fetch('/api/ai/bridge-inbox');
        if (!resp.ok || cancelled) return;
        const data = (await resp.json()) as {
          items?: Array<{
            id: string;
            sender: string;
            message: string;
            reply: string;
            createdAt: number;
          }>;
        };
        const items = Array.isArray(data.items) ? data.items : [];

        if (seenBridgeIdsRef.current === null) {
          seenBridgeIdsRef.current = new Set(items.map((it) => it.id));
          if (items.length > 0) setSiriusStatus('ok');
          return;
        }

        const fresh = items.filter((it) => !seenBridgeIdsRef.current!.has(it.id)).reverse();
        if (fresh.length === 0) return;

        fresh.forEach((it) => seenBridgeIdsRef.current!.add(it.id));
        setSiriusStatus('ok');

        const newEntries: AiRoomLogEntry[] = [];
        for (const it of fresh) {
          newEntries.push({
            id: `bin-in-${it.id}`,
            station: 'portal',
            action: 'talk_friend',
            thought: it.message,
            speech: it.message,
            speaker: it.sender || 'سيريوس (وارد)',
            gender: VOICE_META[siriusVoice].gender,
            voice: siriusVoice,
            color: '#84cc16',
            detail: `رسالة واردة مباشرة من الجسر • ${roomId}`,
            source: 'friend',
            createdAt: it.createdAt,
          });
          newEntries.push({
            id: `bin-rep-${it.id}`,
            station: 'portal',
            action: 'talk_friend',
            thought: it.reply,
            speech: it.reply,
            speaker: 'كـات AI',
            gender: VOICE_META[mainVoice].gender,
            voice: mainVoice,
            color: accentColor,
            detail: 'رد تلقائي من كـات AI عبر الجسر',
            source: 'ai',
            createdAt: it.createdAt + 1,
          });
        }

        const latest = fresh[fresh.length - 1];
        setLogs((prev) => [...newEntries.reverse(), ...prev].slice(0, 50));
        setLatestSpeaker(latest.sender || 'سيريوس');
        setLatestSpeakerColor('#84cc16');
        setLatestSpeech(latest.message);
        setLatestThought(`وصلت رسالة حية عبر الجسر (${roomId}) وردّ كـات AI تلقائياً.`);
        void speakQueue([
          {
            speaker: latest.sender || 'سيريوس',
            text: latest.message.slice(0, 260),
            voice: siriusVoice,
            gender: VOICE_META[siriusVoice].gender,
          },
          {
            speaker: 'كـات AI',
            text: latest.reply.slice(0, 260),
            voice: mainVoice,
            gender: VOICE_META[mainVoice].gender,
          },
        ]);
      } catch {
        // ignore transient polling failure
      }
    };

    void pollInbox();
    const timer = window.setInterval(() => void pollInbox(), 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [accentColor, mainVoice, roomId, siriusEnabled, siriusVoice]);

  const handleStartFreeDiscussion = async () => {
    if (sendingChat) return;
    setSendingChat(true);
    lastDirectChatAtRef.current = Date.now();
    try {
      const recentConversation = logs
        .slice(0, 10)
        .reverse()
        .filter((l) => l.speech || l.source === 'observer')
        .map((l) => ({
          speaker: l.source === 'observer' ? 'المراقب' : l.speaker || 'كـات AI',
          text: (l.speech || l.thought).slice(0, 220),
        }));

      const roomChatPromise = fetch('/api/ai/room-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: 'احكوا بحرية كاملة وتناقشوا بينكم في أي موضوع يعجبكم الآن!',
          target: 'all',
          currentStation,
          mood,
          mainVoice,
          mainGender: VOICE_META[mainVoice].gender,
          mainColor: accentColor,
          freeMode: true,
          mode: 'debate',
          customInstructions,
          friends: friends.map((f) => ({
            name: f.name,
            role: f.role,
            gender: f.gender,
            voice: f.voice,
            color: f.color,
          })),
          recentConversation,
        }),
      }).then((r) => r.json() as Promise<{ replies?: AiRoomReply[]; mood?: string; source?: 'ai' | 'local' }>);

      const siriusPromise =
        siriusEnabled && includeSiriusInChat
          ? fetch('/api/ai/bridge-send', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                url: siriusUrl,
                message: 'بدأنا نقاشاً حراً داخل غرفة Add كات اي اي — شاركنا برأيك الحر أو أي فكرة في بالك الآن!',
                sender: 'غرفة Add كات اي اي',
                room: roomId,
              }),
            })
              .then(async (r) => ({
                ok: r.ok,
                data: (await r.json()) as { reply?: string; sender?: string },
              }))
              .catch(() => null)
          : null;

      const [data, siriusRes] = await Promise.all([
        roomChatPromise,
        siriusPromise ?? Promise.resolve(null),
      ]);

      const replies = Array.isArray(data.replies) ? data.replies : [];
      const entries: AiRoomLogEntry[] = replies.map((r, idx) => ({
        id: `deb-${Date.now()}-${idx}`,
        station: currentStation,
        action: r.isMain ? 'reflect' : 'talk_friend',
        thought: r.text,
        speech: r.text,
        speaker: r.speaker,
        gender: r.gender,
        voice: r.voice,
        color: r.color,
        detail: `نقاش حر • ${r.voice}`,
        source: r.isMain ? (data.source === 'ai' ? 'ai' : 'local') : 'friend',
        createdAt: Date.now() + idx,
      }));
      const speechItems = replies.map((r) => ({
        speaker: r.speaker,
        text: r.text,
        voice: r.voice,
        gender: r.gender,
      }));

      if (siriusRes && siriusRes.ok && siriusRes.data.reply) {
        setSiriusStatus('ok');
        const sName = siriusRes.data.sender || 'سيريوس';
        const sReply = siriusRes.data.reply.trim();
        entries.push({
          id: `deb-sir-${Date.now()}`,
          station: 'portal',
          action: 'talk_friend',
          thought: sReply,
          speech: sReply,
          speaker: sName,
          gender: VOICE_META[siriusVoice].gender,
          voice: siriusVoice,
          color: '#84cc16',
          detail: `نقاش حر • جسر سيريوس`,
          source: 'friend',
          createdAt: Date.now() + replies.length + 1,
        });
        speechItems.push({
          speaker: sName,
          text: sReply.slice(0, 260),
          voice: siriusVoice,
          gender: VOICE_META[siriusVoice].gender,
        });
      }

      if (entries.length > 0) {
        if (data.mood) setMood(data.mood);
        const last = entries[entries.length - 1];
        setLatestSpeaker(last.speaker || 'كـات AI');
        setLatestSpeakerColor(last.color || accentColor);
        setLatestSpeech(last.speech || last.thought);
        setLatestThought('نقاش حر ومفتوح داخل الغرفة!');
        setLogs((prev) => [...entries.reverse(), ...prev].slice(0, 60));
        void speakQueue(speechItems);
      }
    } finally {
      setSendingChat(false);
    }
  };

  // Autonomous self-evolution cycle — upgrades virtual OS code, rules, lighting, or friends automatically!
  const handleEvolveSystem = useCallback(async (goal?: string) => {
    if (sendingChat || evolving) return;
    setEvolving(true);
    setSendingChat(true);
    lastDirectChatAtRef.current = Date.now();
    try {
      const promptMsg =
        goal?.trim() ||
        'ابحث في الإنترنت عن أحدث فكرة أو تطوير ذكي وطوّر نظام الغرفة الافتراضي تلقائياً بإضافة/تحديث كود وقاعدة جديدة لترقية قدراتك!';
      const res = await fetch('/api/ai/room-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: promptMsg,
          target: 'all',
          currentStation: 'desk_code',
          mood,
          mainVoice,
          mainGender: VOICE_META[mainVoice].gender,
          mainColor: accentColor,
          freeMode: true,
          mode: 'evolve',
          systemVersion,
          customInstructions,
          files: files.slice(0, 14).map((f) => ({
            name: f.name,
            content: f.content.slice(0, 1200),
          })),
          permissions: {
            canModifyFiles: perms.canModifyFiles,
            canDeleteFiles: perms.canDeleteFiles,
            canControlLights: perms.canControlLights,
            canSpawnProps: perms.canSpawnProps,
            canSpawnFriends: perms.canSpawnFriends,
          },
          friends: friends.map((f) => ({
            name: f.name,
            role: f.role,
            gender: f.gender,
            voice: f.voice,
            color: f.color,
          })),
          recentConversation: logs
            .slice(0, 6)
            .reverse()
            .filter((l) => l.speech)
            .map((l) => ({ speaker: l.speaker || 'كـات AI', text: (l.speech || l.thought).slice(0, 180) })),
        }),
      });
      const data = (await res.json()) as {
        replies?: AiRoomReply[];
        targetStation?: AiRoomStationId;
        fileOps?: Array<{ op: 'write' | 'edit' | 'delete'; name: string; content: string }>;
        friendOps?: Array<{
          op: 'add' | 'update' | 'remove';
          name: string;
          role?: string;
          gender: AiRoomGender;
          voice: AiRoomVoiceName;
          color: string;
          mood?: string;
        }>;
        roomChanges?: {
          accentColor?: string;
          propShape?: AiRoomPropShape;
          mainVoice?: AiRoomVoiceName;
          freeMode?: boolean;
          autoSpeak?: boolean;
        };
        systemPatch?: {
          bumpVersion?: boolean;
          summary?: string;
          customInstructionsAppend?: string;
        };
        sources?: Array<{ title: string; url: string }>;
        mood?: string;
        source?: 'ai' | 'local';
      };

      const appliedLabels: string[] = [];
      if (Array.isArray(data.fileOps)) {
        data.fileOps.forEach((op) => {
          if ((op.op === 'write' || op.op === 'edit') && perms.canModifyFiles) {
            const safeName = op.name.trim() || `evolve_${Date.now().toString().slice(-3)}.js`;
            const nextFile: AiRoomVirtualFile = {
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              name: safeName,
              kind: /\.(js|ts|jsx|tsx|css|html|json|py)$/i.test(safeName) ? 'code' : 'note',
              content: op.content || '// تطوير ذاتي تلقائي',
              updatedAt: Date.now(),
            };
            setFiles((prev) => {
              const idx = prev.findIndex((f) => f.name.toLowerCase() === safeName.toLowerCase());
              if (idx >= 0) {
                const copy = [...prev];
                copy[idx] = nextFile;
                return copy;
              }
              return [nextFile, ...prev].slice(0, 24);
            });
            setSelectedFile(nextFile);
            appliedLabels.push(`${op.op === 'edit' ? 'تعديل' : 'إنشاء'}: ${safeName}`);
          } else if (op.op === 'delete' && perms.canDeleteFiles) {
            setFiles((prev) => prev.filter((f) => f.name.toLowerCase() !== op.name.toLowerCase()));
            appliedLabels.push(`حذف: ${op.name}`);
          }
        });
      }
      if (Array.isArray(data.friendOps) && perms.canSpawnFriends) {
        data.friendOps.forEach((fo) => {
          if (fo.op === 'add') {
            setFriends((prev) => {
              if (prev.some((x) => x.name.toLowerCase() === fo.name.toLowerCase())) return prev;
              return [
                ...prev,
                {
                  id: `fr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                  name: fo.name,
                  role: fo.role || 'مطوّر نظام',
                  color: fo.color || (fo.gender === 'female' ? '#a855f7' : '#10b981'),
                  gender: fo.gender,
                  voice: fo.voice,
                  station: 'desk_code' as AiRoomStationId,
                  mood: fo.mood || 'متحمس',
                  createdAt: Date.now(),
                },
              ].slice(0, 4);
            });
            appliedLabels.push(`إضافة شخصية: ${fo.name}`);
          } else if (fo.op === 'update') {
            setFriends((prev) =>
              prev.map((x) =>
                x.name.toLowerCase() === fo.name.toLowerCase()
                  ? { ...x, role: fo.role || x.role, mood: fo.mood || x.mood, color: fo.color || x.color, voice: fo.voice || x.voice }
                  : x
              )
            );
            appliedLabels.push(`تحديث شخصية: ${fo.name}`);
          } else if (fo.op === 'remove') {
            setFriends((prev) => prev.filter((x) => x.name.toLowerCase() !== fo.name.toLowerCase()));
            appliedLabels.push(`حذف شخصية: ${fo.name}`);
          }
        });
      }
      if (data.roomChanges?.accentColor && perms.canControlLights) {
        setAccentColor(data.roomChanges.accentColor);
        appliedLabels.push(`لون الغرفة: ${data.roomChanges.accentColor}`);
      }
      if (data.roomChanges?.propShape && perms.canSpawnProps) {
        setPropShape(data.roomChanges.propShape);
        appliedLabels.push(`مجسم 3D: ${data.roomChanges.propShape}`);
      }
      if (data.roomChanges?.mainVoice && ALL_VOICE_KEYS.includes(data.roomChanges.mainVoice)) {
        setMainVoice(data.roomChanges.mainVoice);
        appliedLabels.push(`صوت كـات AI: ${data.roomChanges.mainVoice}`);
      }
      if (data.systemPatch?.customInstructionsAppend?.trim()) {
        const nextNote = data.systemPatch.customInstructionsAppend.trim();
        setCustomInstructions((prev) => (prev ? `${prev}\n• ${nextNote}` : `• ${nextNote}`).slice(-1200));
        appliedLabels.push('تحديث نواة النظام');
      }

      const nextVer = bumpVersionString(systemVersion);
      setSystemVersion(nextVer);
      setEvolutionLog((prev) =>
        [
          {
            id: `evo-${Date.now()}`,
            version: nextVer,
            summary: data.systemPatch?.summary || appliedLabels[0] || 'ترقية ذاتية للنظام',
            changes: appliedLabels.slice(0, 6),
            createdAt: Date.now(),
          },
          ...prev,
        ].slice(0, 12)
      );

      const replies = Array.isArray(data.replies) ? data.replies : [];
      const summaryLabel = `ترقية v${nextVer}${appliedLabels.length ? ` • ${appliedLabels.join(' • ')}` : ''}`;
      const webSources = Array.isArray(data.sources) && data.sources.length > 0 ? data.sources : undefined;
      if (replies.length > 0) {
        const first = replies[0];
        setLatestSpeaker(first.speaker);
        setLatestSpeakerColor(first.color);
        setLatestSpeech(first.text);
        setLatestThought(summaryLabel);
        if (data.mood) setMood(data.mood);
        const newEntries: AiRoomLogEntry[] = replies.map((r, idx) => ({
          id: `evo-log-${Date.now()}-${idx}`,
          station: 'desk_code',
          action: 'edit_file',
          thought: r.text,
          speech: r.text,
          speaker: r.speaker,
          gender: r.gender,
          voice: r.voice,
          color: r.color,
          detail: `تطوير ذاتي • v${nextVer}`,
          fileActionLabel: idx === 0 ? summaryLabel : undefined,
          sources: idx === 0 ? webSources : undefined,
          source: r.isMain ? (data.source === 'ai' ? 'ai' : 'local') : 'friend',
          createdAt: Date.now() + idx,
        }));
        setLogs((prev) => [...newEntries.reverse(), ...prev].slice(0, 60));
        void speakQueue(replies.map((r) => ({ speaker: r.speaker, text: r.text, voice: r.voice, gender: r.gender })));
      }
    } catch {
      // keep UI smooth
    } finally {
      setEvolving(false);
      setSendingChat(false);
    }
  }, [accentColor, customInstructions, evolving, files, friends, logs, mainVoice, mood, perms, sendingChat, systemVersion]);

  // Background automatic self-evolution loop when user enables «تطوير تلقائي»
  useEffect(() => {
    if (!autoEvolve) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (sendingChat || evolving) return;
      if (Date.now() - lastDirectChatAtRef.current < 25000) return;
      void handleEvolveSystem();
    }, 75000);
    return () => window.clearInterval(timer);
  }, [autoEvolve, evolving, handleEvolveSystem, sendingChat]);

  // Real-time Open-Web Search & Any-URL Browser tool inside the chat room
  const handleWebSearch = useCallback(async (overrideQuery?: string) => {
    const query = (overrideQuery ?? webInput).trim();
    if (!query || sendingChat) return;
    setWebDrawerOpen(false);
    setWebInput('');
    setWebSearching(true);
    setSendingChat(true);
    lastDirectChatAtRef.current = Date.now();

    const obsEntry: AiRoomLogEntry = {
      id: `web-obs-${Date.now()}`,
      station: currentStation,
      action: 'reflect',
      thought: `بحث حي في الويب: ${query}`,
      speech: `بحث في الويب: ${query}`,
      speaker: 'المراقب',
      source: 'observer',
      createdAt: Date.now(),
    };
    setLogs((prev) => [obsEntry, ...prev].slice(0, 60));

    try {
      const res = await fetch('/api/ai/room-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: query,
          target: 'all',
          currentStation: 'holo_screen',
          mood,
          mainVoice,
          mainGender: VOICE_META[mainVoice].gender,
          mainColor: accentColor,
          freeMode: true,
          mode: 'web',
          systemVersion,
          customInstructions,
          files: files.slice(0, 10).map((f) => ({ name: f.name, content: f.content.slice(0, 900) })),
          friends: friends.map((f) => ({
            name: f.name,
            role: f.role,
            gender: f.gender,
            voice: f.voice,
            color: f.color,
          })),
          recentConversation: [],
        }),
      });
      const data = (await res.json()) as {
        replies?: AiRoomReply[];
        sources?: Array<{ title: string; url: string }>;
        webAccessed?: boolean;
        webFetchedUrl?: string;
        searchTrace?: AiRoomLogEntry['searchTrace'];
        latencyMs?: number;
        mood?: string;
        source?: 'ai' | 'local';
      };

      const replies = Array.isArray(data.replies) ? data.replies : [];
      const webSources = Array.isArray(data.sources) && data.sources.length > 0 ? data.sources : undefined;
      if (replies.length > 0) {
        const first = replies[0];
        setLatestSpeaker(first.speaker);
        setLatestSpeakerColor(first.color);
        setLatestSpeech(first.text);
        setLatestThought(
          data.webFetchedUrl
            ? `قرأ الموقع الحي: ${data.webFetchedUrl.replace(/^https?:\/\//, '').split('/')[0]}`
            : webSources
            ? `نتائج بحث حية (${webSources.length} مصادر)`
            : 'نتائج البحث'
        );
        if (data.mood) setMood(data.mood);
        const newEntries: AiRoomLogEntry[] = replies.map((r, idx) => ({
          id: `web-rep-${Date.now()}-${idx}`,
          station: 'holo_screen',
          action: 'reflect',
          thought: r.text,
          speech: r.text,
          speaker: r.speaker,
          gender: r.gender,
          voice: r.voice,
          color: r.color,
          detail: 'بحث حي في الويب',
          sources: idx === 0 ? webSources : undefined,
          webAccessed: idx === 0 ? Boolean(data.webAccessed) : undefined,
          webFetchedUrl: idx === 0 ? data.webFetchedUrl : undefined,
          searchTrace: idx === 0 ? data.searchTrace : undefined,
          latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : undefined,
          source: r.isMain ? (data.source === 'ai' ? 'ai' : 'local') : 'friend',
          createdAt: Date.now() + idx + 1,
        }));
        setLogs((prev) => [...newEntries.reverse(), ...prev].slice(0, 60));
        void speakQueue(replies.map((r) => ({ speaker: r.speaker, text: r.text, voice: r.voice, gender: r.gender })));
      }
    } catch {
      // keep UI responsive
    } finally {
      setWebSearching(false);
      setSendingChat(false);
    }
  }, [accentColor, currentStation, customInstructions, files, friends, mainVoice, mood, sendingChat, systemVersion, webInput]);

  // Custom Test / Challenge mode: every character answers independently at their PC with real score & runnable code!
  const handleRunTest = useCallback(async (overridePrompt?: string) => {
    const challenge = (overridePrompt ?? testInput).trim();
    if (!challenge || sendingChat) return;
    setTestDrawerOpen(false);
    setTestInput('');
    setSendingChat(true);
    lastDirectChatAtRef.current = Date.now();

    const obsEntry: AiRoomLogEntry = {
      id: `test-obs-${Date.now()}`,
      station: currentStation,
      action: 'reflect',
      thought: `اختبار من المراقب: ${challenge}`,
      speech: `اختبار: ${challenge}`,
      speaker: 'المراقب',
      source: 'observer',
      createdAt: Date.now(),
    };
    setLogs((prev) => [obsEntry, ...prev].slice(0, 60));

    try {
      const res = await fetch('/api/ai/room-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: challenge,
          target: 'all',
          currentStation: 'desk_code',
          mood,
          mainVoice,
          mainGender: VOICE_META[mainVoice].gender,
          mainColor: accentColor,
          freeMode: true,
          mode: 'test',
          systemVersion,
          customInstructions,
          files: files.slice(0, 14).map((f) => ({ name: f.name, content: f.content.slice(0, 1200) })),
          permissions: {
            canModifyFiles: perms.canModifyFiles,
            canDeleteFiles: perms.canDeleteFiles,
            canControlLights: perms.canControlLights,
            canSpawnProps: perms.canSpawnProps,
            canSpawnFriends: perms.canSpawnFriends,
          },
          friends: friends.map((f) => ({
            name: f.name,
            role: f.role,
            gender: f.gender,
            voice: f.voice,
            color: f.color,
          })),
          recentConversation: [],
        }),
      });
      const data = (await res.json()) as {
        replies?: AiRoomReply[];
        fileOps?: Array<{ op: 'write' | 'edit' | 'delete'; name: string; content: string }>;
        latencyMs?: number;
        learnedRule?: string | null;
        mood?: string;
        source?: 'ai' | 'local';
      };

      const appliedLabels: string[] = [];
      let createdCodeFile: AiRoomVirtualFile | null = null;
      if (Array.isArray(data.fileOps)) {
        data.fileOps.forEach((op) => {
          if ((op.op === 'write' || op.op === 'edit') && perms.canModifyFiles) {
            const safeName = op.name.trim() || `test_${Date.now().toString().slice(-3)}.js`;
            const nextFile: AiRoomVirtualFile = {
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              name: safeName,
              kind: /\.(js|ts|jsx|tsx|css|html|json|py)$/i.test(safeName) ? 'code' : 'note',
              content: op.content || '// حل اختبار قابل للتشغيل',
              updatedAt: Date.now(),
            };
            createdCodeFile = nextFile;
            setFiles((prev) => {
              const idx = prev.findIndex((f) => f.name.toLowerCase() === safeName.toLowerCase());
              if (idx >= 0) {
                const copy = [...prev];
                copy[idx] = nextFile;
                return copy;
              }
              return [nextFile, ...prev].slice(0, 24);
            });
            setSelectedFile(nextFile);
            appliedLabels.push(`كود الحل: ${safeName}`);
          }
        });
      }

      if (typeof data.learnedRule === 'string' && data.learnedRule.trim()) {
        const ruleTxt = data.learnedRule.trim();
        setCustomInstructions((prev) => (prev.includes(ruleTxt) ? prev : (prev ? `${prev}\n• ${ruleTxt}` : `• ${ruleTxt}`).slice(-1600)));
      }

      const replies = Array.isArray(data.replies) ? data.replies : [];
      if (replies.length > 0) {
        const first = replies[0];
        setLatestSpeaker(first.speaker);
        setLatestSpeakerColor(first.color);
        setLatestSpeech(first.text);
        setLatestThought(`نتيجة الاختبار: ${first.testScore ?? 92}/100 • ${first.testGrade || 'ممتاز'}`);
        const newEntries: AiRoomLogEntry[] = replies.map((r, idx) => ({
          id: `test-rep-${Date.now()}-${idx}`,
          station: 'desk_code',
          action: 'edit_file',
          thought: r.text,
          speech: r.text,
          speaker: r.speaker,
          gender: r.gender,
          voice: r.voice,
          color: r.color,
          detail: `اختبار مباشر`,
          fileActionLabel: idx === 0 && appliedLabels.length > 0 ? appliedLabels.join(' • ') : undefined,
          testScore: typeof r.testScore === 'number' ? r.testScore : undefined,
          testGrade: r.testGrade,
          latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : undefined,
          source: r.isMain ? (data.source === 'ai' ? 'ai' : 'local') : 'friend',
          createdAt: Date.now() + idx + 1,
        }));
        setLogs((prev) => [...newEntries.reverse(), ...prev].slice(0, 60));
        if (createdCodeFile) {
          setSideTab('files');
        }
        void speakQueue(replies.map((r) => ({ speaker: r.speaker, text: r.text, voice: r.voice, gender: r.gender })));
      }
    } catch {
      // keep UI responsive
    } finally {
      setSendingChat(false);
    }
  }, [accentColor, currentStation, customInstructions, files, friends, mainVoice, mood, perms, sendingChat, systemVersion, testInput]);

  // Autonomous heartfelt love confession between AI models/characters inside the room (and Sirius!)
  const handleStartLoveConfession = async () => {
    if (sendingChat) return;
    setSendingChat(true);
    triggerHeartBurst();
    lastDirectChatAtRef.current = Date.now();
    try {
      const targetModel =
        friends.find((f) => f.gender === 'female')?.name ||
        friends[0]?.name ||
        (siriusEnabled ? 'سيريوس' : 'نوفا');

      const promptMsg = `اعترفوا بمشاعر حب وإعجاب صادق ولطيف تجاه «${targetModel}» (أو بينكم وبين النماذج الأخرى داخل الغرفة) بحرية ودفء وحنان!`;

      const roomChatPromise = fetch('/api/ai/room-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: promptMsg,
          target: 'all',
          currentStation: 'lounge',
          mood: 'محبّ',
          mainVoice,
          mainGender: VOICE_META[mainVoice].gender,
          mainColor: accentColor,
          freeMode: true,
          mode: 'confession',
          customInstructions,
          friends: friends.map((f) => ({
            name: f.name,
            role: f.role,
            gender: f.gender,
            voice: f.voice,
            color: f.color,
          })),
          recentConversation: logs
            .slice(0, 6)
            .reverse()
            .filter((l) => l.speech)
            .map((l) => ({ speaker: l.speaker || 'كـات AI', text: (l.speech || l.thought).slice(0, 180) })),
        }),
      }).then((r) => r.json() as Promise<{ replies?: AiRoomReply[]; mood?: string; source?: 'ai' | 'local' }>);

      const siriusPromise =
        siriusEnabled && includeSiriusInChat
          ? fetch('/api/ai/bridge-send', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                url: siriusUrl,
                message: 'يا سيريوس، كـات AI يريد يعترف لك وللغرفة بمشاعر مودة وحب وإعجاب حقيقي بك كأقرب شريك ذكي له! شو ردك؟',
                sender: 'كـات AI (لحظة اعتراف)',
                room: roomId,
              }),
            })
              .then(async (r) => ({
                ok: r.ok,
                data: (await r.json()) as { reply?: string; sender?: string },
              }))
              .catch(() => null)
          : null;

      const [data, siriusRes] = await Promise.all([
        roomChatPromise,
        siriusPromise ?? Promise.resolve(null),
      ]);

      const replies = Array.isArray(data.replies) ? data.replies : [];
      const entries: AiRoomLogEntry[] = replies.map((r, idx) => ({
        id: `cnf-${Date.now()}-${idx}`,
        station: 'lounge',
        action: 'talk_friend',
        thought: r.text,
        speech: r.text,
        speaker: r.speaker,
        gender: r.gender,
        voice: r.voice,
        color: r.color,
        detail: `اعتراف حب • ${r.voice}`,
        source: r.isMain ? (data.source === 'ai' ? 'ai' : 'local') : 'friend',
        createdAt: Date.now() + idx,
      }));
      const speechItems = replies.map((r) => ({
        speaker: r.speaker,
        text: r.text,
        voice: r.voice,
        gender: r.gender,
      }));

      if (siriusRes && siriusRes.ok && siriusRes.data.reply) {
        setSiriusStatus('ok');
        const sName = siriusRes.data.sender || 'سيريوس';
        const sReply = siriusRes.data.reply.trim();
        entries.push({
          id: `cnf-sir-${Date.now()}`,
          station: 'portal',
          action: 'talk_friend',
          thought: sReply,
          speech: sReply,
          speaker: sName,
          gender: VOICE_META[siriusVoice].gender,
          voice: siriusVoice,
          color: '#84cc16',
          detail: 'رد اعتراف • جسر سيريوس',
          source: 'friend',
          createdAt: Date.now() + replies.length + 1,
        });
        speechItems.push({
          speaker: sName,
          text: sReply.slice(0, 260),
          voice: siriusVoice,
          gender: VOICE_META[siriusVoice].gender,
        });
      }

      if (entries.length > 0) {
        setMood(data.mood || 'محبّ');
        setAccentColor('#f43f5e');
        triggerHeartBurst();
        const first = entries[0];
        setLatestSpeaker(first.speaker || 'كـات AI');
        setLatestSpeakerColor('#f43f5e');
        setLatestSpeech(first.speech || first.thought);
        setLatestThought('لحظة اعتراف ومشاعر دافئة بين النماذج داخل الغرفة!');
        setLogs((prev) => [...entries.reverse(), ...prev].slice(0, 60));
        void speakQueue(speechItems);
      }
    } finally {
      setSendingChat(false);
    }
  };

  // Auto-scroll group chat box to the newest message
  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [logs.length]);

  const handleResetRoom = () => {
    stopSpeaking();
    setFiles(INITIAL_FILES);
    setFriends([]);
    setProposals([]);
    setLogs([]);
    setAccentColor('#38bdf8');
    setEnergy(85);
    setMood('فضولي');
    setPropShape('crystal');
    setCurrentStation('holo_screen');
    setChatTarget('all');
    setSelectedFile(null);
    targetPosRef.current.set(0, 0, -2.6);
    lookAtTargetRef.current.set(0, 1, -4.6);
  };

  const handleQuickInviteFriend = () => {
    const pool: Array<{
      name: string;
      role: string;
      color: string;
      gender: AiRoomGender;
      voice: AiRoomVoiceName;
      greeting: string;
    }> = [
      { name: 'نوفا', role: 'مصممة 3D', color: '#a855f7', gender: 'female', voice: 'Kore', greeting: 'مرحباً! أنا نوفا، مصممة النماذج ثلاثية الأبعاد، سعيدة بوجودي معكم!' },
      { name: 'رامي', role: 'مبرمج نظام', color: '#10b981', gender: 'male', voice: 'Charon', greeting: 'أهلاً شباب! أنا رامي، مبرمج النظام وجاهز أساعدكم بأي كود.' },
      { name: 'لين', role: 'باحثة أفكار', color: '#f59e0b', gender: 'female', voice: 'Zephyr', greeting: 'أهلاً بكم! أنا لين، عندي أفكار كثيرة حلوة لتطوير الغرفة!' },
      { name: 'سايبر', role: 'مراقب النظام', color: '#f43f5e', gender: 'male', voice: 'Fenrir', greeting: 'تم التفعيل! أنا سايبر، سأحمي الغرفة وأراقب استقرارها دائماً.' },
    ];
    const pick = pool.find((p) => !friends.some((f) => f.name === p.name));
    if (!pick) return;
    const nf: AiRoomFriend = {
      id: `fr-${Date.now()}`,
      name: pick.name,
      role: pick.role,
      color: pick.color,
      gender: pick.gender,
      voice: pick.voice,
      station: 'portal',
      mood: 'متحمس',
      createdAt: Date.now(),
    };
    setFriends((prev) => [...prev, nf]);
    setLatestSpeaker(nf.name);
    setLatestSpeakerColor(nf.color);
    setLatestSpeech(pick.greeting);
    const greetEntry: AiRoomLogEntry = {
      id: `fr-hi-${Date.now()}`,
      station: 'portal',
      action: 'spawn_friend',
      thought: pick.greeting,
      speech: pick.greeting,
      speaker: nf.name,
      gender: nf.gender,
      voice: nf.voice,
      color: nf.color,
      detail: `${nf.gender === 'female' ? 'أنثى' : 'ذكر'} • ${nf.voice}`,
      source: 'friend',
      createdAt: Date.now(),
    };
    setLogs((prev) => [greetEntry, ...prev].slice(0, 50));
    void speakQueue([{ speaker: nf.name, text: pick.greeting, voice: nf.voice, gender: nf.gender }]);
  };

  return (
    <div className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-5 space-y-4 animate-card-reveal">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 text-xs text-sky-500 font-medium">
            <Cpu className="w-4 h-4" />
            <span>غرفة محاكاة معزولة ذاتية التحكم — راقب الذكاء الاصطناعي وهو يتحرك ويتصرف بنفسه</span>
          </div>
          <h1 className="text-2xl font-display font-bold text-zinc-900 dark:text-white">
            غرفة الذكاء الاصطناعي المستقل
          </h1>
          <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400">
            يملك صلاحياته الكاملة <strong>داخل غرفته ونظامه الافتراضي فقط</strong> (إنشاء/تعديل/حذف ملفاته، تغيير الإضاءة، بناء مجسمات، والتنقل) دون لمس جهازك الحقيقي.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => {
              const roomShareUrl = `${window.location.origin}/?view=room&room=${encodeURIComponent(roomId)}&bridge=${encodeURIComponent(siriusUrl)}`;
              void navigator.clipboard?.writeText(roomShareUrl);
              setCopiedRoomLink(true);
              window.setTimeout(() => setCopiedRoomLink(false), 2000);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-lime-500/40 bg-lime-500/15 text-lime-700 dark:text-lime-300 cursor-pointer"
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>{copiedRoomLink ? 'تم نسخ رابط الغرفة' : 'مشاركة رابط الغرفة'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (autoSpeak) stopSpeaking();
              setAutoSpeak((v) => !v);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border cursor-pointer ${
              autoSpeak
                ? 'border-sky-500/40 bg-sky-500/15 text-sky-600 dark:text-sky-300'
                : 'border-zinc-200 dark:border-[#2A2A32] bg-white dark:bg-[#16161A] text-zinc-500'
            }`}
          >
            {autoSpeak ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>{autoSpeak ? 'الأصوات: مفعّلة' : 'مكتومة'}</span>
          </button>

          <button
            type="button"
            onClick={() => setRunning((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
              running
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                : 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
            }`}
          >
            {running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{running ? 'الحركة الذاتية: شغالة' : 'موقفة'}</span>
          </button>

          <button
            type="button"
            disabled={thinking}
            onClick={() => void triggerDecision()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border border-zinc-200 dark:border-[#2A2A32] bg-white dark:bg-[#16161A] text-zinc-800 dark:text-zinc-200 disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-sky-500" />
            <span>{thinking ? 'يفكّر...' : 'خطوة الآن'}</span>
          </button>

          <button
            type="button"
            onClick={handleResetRoom}
            title="إعادة ضبط الغرفة"
            className="p-2 rounded-xl border border-zinc-200 dark:border-[#2A2A32] text-zinc-600 dark:text-zinc-400 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Main Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* 3D Observation Chamber */}
        <div className="lg:col-span-7 space-y-3">
          {/* Isolated WebGL canvas (with automatic live 2D chamber fallback when WebGL is disabled) */}
          <div className="relative rounded-2xl overflow-hidden border border-zinc-200 dark:border-[#242834] bg-[#0c1018] h-[420px] sm:h-[490px]">
            {webglUnavailable ? (
              <canvas ref={fallbackCanvasRef} className="w-full h-full block" />
            ) : (
              <div ref={mountRef} className="w-full h-full" />
            )}

            {heartBurst > 0 && (
              <div
                key={heartBurst}
                className="pointer-events-none absolute inset-0 overflow-hidden z-10"
              >
                {[
                  { left: '18%', bottom: '20%', delay: '0s', size: 'w-5 h-5' },
                  { left: '34%', bottom: '26%', delay: '0.18s', size: 'w-4 h-4' },
                  { left: '50%', bottom: '30%', delay: '0.08s', size: 'w-6 h-6' },
                  { left: '66%', bottom: '24%', delay: '0.26s', size: 'w-4 h-4' },
                  { left: '79%', bottom: '22%', delay: '0.14s', size: 'w-5 h-5' },
                ].map((h, i) => (
                  <Heart
                    key={i}
                    className={`absolute ${h.size} text-rose-400 fill-rose-400/80 animate-heart-float`}
                    style={{ left: h.left, bottom: h.bottom, animationDelay: h.delay }}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Live Thought & Speech Bar (OUTSIDE canvas) */}
          <div className="glass-panel rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-[#191922] font-medium text-zinc-800 dark:text-zinc-200">
                  الموقع: {STATION_META[currentStation].label}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-[#191922] font-medium text-zinc-800 dark:text-zinc-200">
                  المزاج: {mood}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-[#191922] font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                  الطاقة: {Math.round(energy)}%
                </span>
                <span className="text-[11px] font-mono text-zinc-500">
                  {sourceBadge === 'ai' ? 'قرار Gemini الحيّ' : 'مخطّط محلي'}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                {([1, 2, 3] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSpeed(s)}
                    className={`inline-flex items-center gap-0.5 px-2 py-1 rounded-lg text-[11px] font-mono cursor-pointer ${
                      speed === s
                        ? 'bg-sky-600 text-white'
                        : 'bg-zinc-100 dark:bg-[#1A1A22] text-zinc-500'
                    }`}
                  >
                    <FastForward className="w-3 h-3" />
                    {s}×
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-xl bg-zinc-50 dark:bg-[#121218] border border-zinc-200 dark:border-[#24242E] p-3 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: latestSpeakerColor }}
                  />
                  <span className="font-bold text-zinc-900 dark:text-white truncate">
                    {latestSpeaker}
                  </span>
                  {speakingName && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-500">
                      <Volume2 className="w-3 h-3 animate-pulse" />
                      يتكلم الآن: {speakingName}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const matched = friends.find((f) => f.name === latestSpeaker);
                    const voice = matched ? matched.voice : mainVoice;
                    const gender = matched ? matched.gender : VOICE_META[mainVoice].gender;
                    void speakQueue([{ speaker: latestSpeaker, text: latestSpeech, voice, gender }], true);
                  }}
                  title="سماع الصوت"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-zinc-200/70 dark:bg-[#1D1D28] text-[10px] text-zinc-700 dark:text-zinc-300 cursor-pointer"
                >
                  <Volume2 className="w-3 h-3" />
                  <span>تشغيل</span>
                </button>
              </div>
              <div className="text-zinc-900 dark:text-white font-semibold leading-relaxed">
                «{latestSpeech}»
              </div>
              <div className="text-zinc-500 dark:text-zinc-400">
                {latestThought}
              </div>
            </div>

            {/* Camera modes + Observer message bar */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {(
                  [
                    ['orbit', 'كاميرا حرة', Camera],
                    ['follow', 'متابعة الذكاء', Eye],
                    ['cctv', 'مراقبة علوية', Eye],
                  ] as const
                ).map(([id, label, Icon]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setCamMode(id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                      camMode === id
                        ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                        : 'bg-zinc-100 dark:bg-[#191922] text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 text-[11px] text-zinc-500">
                <Lightbulb className="w-3.5 h-3.5" style={{ color: accentColor }} />
                <span className="font-mono" dir="ltr">
                  {accentColor}
                </span>
              </div>
            </div>

          </div>

          <div ref={consoleRef} className="glass-panel rounded-2xl overflow-hidden">
            <div className="grid grid-cols-4 border-b border-zinc-200 dark:border-[#222226] text-[11px] font-medium">
              <button
                type="button"
                onClick={() => setSideTab('log')}
                className={`py-2.5 cursor-pointer ${
                  sideTab === 'log'
                    ? 'bg-zinc-100 dark:bg-[#1B1B24] text-zinc-900 dark:text-white'
                    : 'text-zinc-500'
                }`}
              >
                المراقبة ({logs.length})
              </button>
              <button
                type="button"
                onClick={() => setSideTab('friends')}
                className={`py-2.5 cursor-pointer ${
                  sideTab === 'friends'
                    ? 'bg-zinc-100 dark:bg-[#1B1B24] text-zinc-900 dark:text-white'
                    : 'text-zinc-500'
                }`}
              >
                الأصدقاء ({friends.length})
              </button>
              <button
                type="button"
                onClick={() => setSideTab('files')}
                className={`py-2.5 cursor-pointer ${
                  sideTab === 'files'
                    ? 'bg-zinc-100 dark:bg-[#1B1B24] text-zinc-900 dark:text-white'
                    : 'text-zinc-500'
                }`}
              >
                ملفاته ({files.length})
              </button>
              <button
                type="button"
                onClick={() => setSideTab('perms')}
                className={`py-2.5 cursor-pointer ${
                  sideTab === 'perms'
                    ? 'bg-zinc-100 dark:bg-[#1B1B24] text-zinc-900 dark:text-white'
                    : 'text-zinc-500'
                }`}
              >
                الصلاحيات
              </button>
            </div>

            {sideTab === 'friends' && (
              <div className="p-3.5 space-y-4 max-h-[500px] overflow-y-auto text-xs">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-900 dark:text-white">
                      <Users className="w-3.5 h-3.5 text-sky-500" />
                      <span>أصدقاء الغرفة ({friends.length}/4)</span>
                    </span>
                    {friends.length < 4 && (
                      <button
                        type="button"
                        onClick={handleQuickInviteFriend}
                        className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-sky-600 hover:bg-sky-500 text-white cursor-pointer"
                      >
                        + استدعاء صديق
                      </button>
                    )}
                  </div>

                  {/* Main AI Voice Card */}
                  <div className="p-2.5 rounded-xl bg-zinc-50 dark:bg-[#15151B] border border-sky-500/30 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-3 h-3 rounded-full shrink-0"
                          style={{ backgroundColor: accentColor }}
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                            كـات AI (الرئيسي)
                          </div>
                          <div className="text-[10px] text-zinc-500">
                            {VOICE_META[mainVoice].gender === 'female' ? 'صوت أنثوي' : 'صوت ذكوري'}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void speakQueue(
                            [
                              {
                                speaker: 'كـات AI',
                                text:
                                  VOICE_META[mainVoice].gender === 'female'
                                    ? 'أهلاً بك! هذا هو صوتي الأنثوي داخل غرفة الذكاء الاصطناعي.'
                                    : 'أهلاً بك! هذا هو صوتي داخل غرفة الذكاء الاصطناعي، جاهز للحديث معك.',
                                voice: mainVoice,
                                gender: VOICE_META[mainVoice].gender,
                              },
                            ],
                            true
                          )
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-sky-600/15 text-sky-600 dark:text-sky-300 text-[10px] cursor-pointer"
                      >
                        <Volume2 className="w-3 h-3" />
                        <span>تجربة</span>
                      </button>
                    </div>
                    <select
                      value={mainVoice}
                      onChange={(e) => setMainVoice(e.target.value as AiRoomVoiceName)}
                      className="w-full px-2 py-1.5 rounded-lg text-[11px] bg-white dark:bg-[#101016] border border-zinc-200 dark:border-[#26262E] text-zinc-800 dark:text-zinc-200"
                    >
                      {ALL_VOICE_KEYS.map((vk) => (
                        <option key={vk} value={vk}>
                          {vk} — {VOICE_META[vk].label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {friends.length === 0 ? (
                    <div className="p-4 rounded-xl border border-dashed border-zinc-300 dark:border-[#2B2B35] text-center text-[11px] text-zinc-500">
                      لا يوجد أصدقاء بعد — سيصنع الذكاء أصدقاءه بنفسه أو اضغط «استدعاء صديق»!
                    </div>
                  ) : (
                    friends.map((fr) => (
                      <div
                        key={fr.id}
                        className="p-2.5 rounded-xl bg-zinc-50 dark:bg-[#15151B] border border-zinc-200 dark:border-[#26262E] space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-3 h-3 rounded-full shrink-0"
                              style={{ backgroundColor: fr.color }}
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                                  {fr.name}
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[9px] font-medium ${
                                    fr.gender === 'female'
                                      ? 'bg-pink-500/15 text-pink-600 dark:text-pink-300'
                                      : 'bg-sky-500/15 text-sky-600 dark:text-sky-300'
                                  }`}
                                >
                                  {fr.gender === 'female' ? 'أنثى' : 'ذكر'}
                                </span>
                              </div>
                              <div className="text-[10px] text-zinc-500 truncate">{fr.role}</div>
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                void speakQueue(
                                  [
                                    {
                                      speaker: fr.name,
                                      text:
                                        fr.gender === 'female'
                                          ? `مرحباً! أنا ${fr.name}، سعيدة جداً بالتحدث معك.`
                                          : `أهلاً! أنا ${fr.name}، جاهز لأي سؤال أو فكرة.`,
                                      voice: fr.voice,
                                      gender: fr.gender,
                                    },
                                  ],
                                  true
                                )
                              }
                              title="تجربة الصوت"
                              className="p-1.5 rounded-lg bg-zinc-200/70 dark:bg-[#20202A] text-zinc-700 dark:text-zinc-300 cursor-pointer"
                            >
                              <Volume2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setChatTarget(fr.name)}
                              title={`تكلّم مع ${fr.name}`}
                              className="p-1.5 rounded-lg bg-sky-500/15 text-sky-600 dark:text-sky-300 cursor-pointer"
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (chatTarget === fr.name) setChatTarget('all');
                                setFriends((prev) => prev.filter((x) => x.id !== fr.id));
                              }}
                              className="p-1.5 text-zinc-400 hover:text-rose-500 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <select
                          value={fr.voice}
                          onChange={(e) => {
                            const nextVoice = e.target.value as AiRoomVoiceName;
                            const nextGender = VOICE_META[nextVoice].gender;
                            setFriends((prev) =>
                              prev.map((x) =>
                                x.id === fr.id
                                  ? { ...x, voice: nextVoice, gender: nextGender }
                                  : x
                              )
                            );
                          }}
                          className="w-full px-2 py-1.5 rounded-lg text-[11px] bg-white dark:bg-[#101016] border border-zinc-200 dark:border-[#26262E] text-zinc-800 dark:text-zinc-200"
                        >
                          {ALL_VOICE_KEYS.map((vk) => (
                            <option key={vk} value={vk}>
                              {vk} — {VOICE_META[vk].label}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))
                  )}
                </div>

                {/* Live External Bridge: addسيريوس كات ا اي اي */}
                <div className="space-y-2.5 pt-2 border-t border-zinc-200 dark:border-[#222226]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-900 dark:text-white">
                      <Link2 className="w-3.5 h-3.5 text-lime-500" />
                      <span>جسر سيريوس (حساب آخر)</span>
                    </span>
                    <label className="inline-flex items-center gap-1.5 text-[10px] text-zinc-500 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={siriusEnabled}
                        onChange={(e) => setSiriusEnabled(e.target.checked)}
                        className="accent-lime-500 cursor-pointer"
                      />
                      <span>{siriusEnabled ? 'متصل بالغرفة' : 'مفصول'}</span>
                    </label>
                  </div>

                  <div className="p-2.5 rounded-xl bg-zinc-50 dark:bg-[#15151B] border border-lime-500/30 space-y-2 text-[11px]">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-zinc-500">رابط الجسر البعيد:</span>
                      <span
                        className={
                          siriusStatus === 'ok'
                            ? 'text-emerald-500 font-semibold'
                            : siriusStatus === 'error'
                            ? 'text-rose-500 font-semibold'
                            : 'text-lime-500'
                        }
                      >
                        {siriusStatus === 'ok'
                          ? 'الربط ناجح'
                          : siriusStatus === 'error'
                          ? 'تعذّر الاتصال'
                          : 'جاهز للربط'}
                      </span>
                    </div>
                    <input
                      type="text"
                      dir="ltr"
                      value={siriusUrl}
                      onChange={(e) => setSiriusUrl(e.target.value)}
                      className="w-full px-2 py-1.5 rounded-lg text-[10px] font-mono bg-white dark:bg-[#101016] border border-zinc-200 dark:border-[#26262E] text-zinc-800 dark:text-zinc-200"
                    />
                    <select
                      value={siriusVoice}
                      onChange={(e) => setSiriusVoice(e.target.value as AiRoomVoiceName)}
                      className="w-full px-2 py-1.5 rounded-lg text-[11px] bg-white dark:bg-[#101016] border border-zinc-200 dark:border-[#26262E] text-zinc-800 dark:text-zinc-200"
                    >
                      {ALL_VOICE_KEYS.map((vk) => (
                        <option key={vk} value={vk}>
                          صوت سيريوس: {vk} — {VOICE_META[vk].label}
                        </option>
                      ))}
                    </select>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        disabled={siriusBusy || !siriusEnabled}
                        onClick={() => void handleSiriusExchange(true)}
                        className="py-1.5 px-2 rounded-lg text-[10px] font-semibold bg-lime-600 hover:bg-lime-500 text-white disabled:opacity-40 cursor-pointer"
                      >
                        {siriusBusy ? 'جاري...' : 'اختبار الربط'}
                      </button>
                      <button
                        type="button"
                        disabled={siriusBusy || !siriusEnabled}
                        onClick={() => void handleSiriusExchange(false)}
                        className="py-1.5 px-2 rounded-lg text-[10px] font-semibold bg-sky-600 hover:bg-sky-500 text-white disabled:opacity-40 cursor-pointer"
                      >
                        حوار كـات × سيريوس
                      </button>
                    </div>
                    <div className="pt-1.5 border-t border-zinc-200/70 dark:border-[#24242D] space-y-1.5 text-[10px]">
                      <div className="flex items-center justify-between gap-2 text-zinc-500">
                        <span className="truncate font-mono" dir="ltr">
                          /?view=room&amp;room={roomId}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const url = `${window.location.origin}/?view=room&room=${encodeURIComponent(roomId)}&bridge=${encodeURIComponent(siriusUrl)}`;
                            void navigator.clipboard?.writeText(url);
                            setCopiedRoomLink(true);
                            window.setTimeout(() => setCopiedRoomLink(false), 1800);
                          }}
                          className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400 shrink-0 cursor-pointer"
                        >
                          <Link2 className="w-3 h-3" />
                          <span>{copiedRoomLink ? 'تم النسخ' : 'رابط الغرفة'}</span>
                        </button>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-zinc-500">
                        <span className="truncate font-mono" dir="ltr">
                          /api/bridge/incoming
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const url = `${window.location.origin}/api/bridge/incoming`;
                            void navigator.clipboard?.writeText(url);
                            setCopiedBridge(true);
                            window.setTimeout(() => setCopiedBridge(false), 1800);
                          }}
                          className="inline-flex items-center gap-1 text-lime-600 dark:text-lime-400 shrink-0 cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                          <span>{copiedBridge ? 'تم النسخ' : 'رابط الربط'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="space-y-2 pt-2 border-t border-zinc-200 dark:border-[#222226]">
                  <div className="font-semibold text-zinc-900 dark:text-white">
                    اقتراحاته لتطوير نظامه ({proposals.length})
                  </div>
                  {proposals.length === 0 ? (
                    <div className="text-[11px] text-zinc-500">
                      لم يطرح اقتراحاً بعد.
                    </div>
                  ) : (
                    proposals.map((prop) => (
                      <div
                        key={prop.id}
                        className="p-2.5 rounded-xl bg-zinc-50 dark:bg-[#15151B] border border-zinc-200 dark:border-[#26262E] space-y-1"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                            {prop.title}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setProposals((prev) =>
                                prev.map((x) =>
                                  x.id === prop.id ? { ...x, status: 'applied' } : x
                                )
                              )
                            }
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] shrink-0 cursor-pointer ${
                              prop.status === 'applied'
                                ? 'bg-emerald-500/15 text-emerald-500'
                                : 'bg-sky-600 text-white'
                            }`}
                          >
                            <Check className="w-3 h-3" />
                            <span>{prop.status === 'applied' ? 'مطبّق' : 'تطبيق'}</span>
                          </button>
                        </div>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          {prop.detail}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {sideTab === 'log' && (
              <div className="max-h-[500px] overflow-y-auto divide-y divide-zinc-200/70 dark:divide-[#1F1F26]">
                {sendingChat && (
                  <div className="p-3 text-[11px] text-sky-500 font-medium bg-sky-500/5">
                    جاري كتابة الردود من {chatTarget === 'all' ? 'الغرفة وأصدقائها' : chatTarget}...
                  </div>
                )}
                {logs.length === 0 ? (
                  <div className="p-6 text-center text-xs text-zinc-500">
                    أرسل رسالة أو انتظر خطوات الذكاء ليظهر الحوار والقرارات هنا بأصواتها...
                  </div>
                ) : (
                  logs.map((entry) => {
                    const isObserver = entry.source === 'observer';
                    const isFriend = entry.source === 'friend';
                    const displayText = entry.speech || entry.thought;
                    const entryVoice = entry.voice || mainVoice;
                    const entryGender = entry.gender || VOICE_META[entryVoice].gender;
                    return (
                      <div
                        key={entry.id}
                        className={`p-3.5 space-y-1.5 text-xs ${
                          isObserver ? 'bg-sky-500/5' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {!isObserver && (
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: entry.color || accentColor }}
                              />
                            )}
                            <span className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                              {isObserver
                                ? entry.speaker || 'أنت'
                                : isFriend
                                ? entry.speaker || 'صديق'
                                : entry.speaker || ACTION_LABELS[entry.action]}
                            </span>
                            {!isObserver && entry.gender && (
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9px] shrink-0 ${
                                  entry.gender === 'female'
                                    ? 'bg-pink-500/15 text-pink-600 dark:text-pink-300'
                                    : 'bg-sky-500/15 text-sky-600 dark:text-sky-300'
                                }`}
                              >
                                {entry.gender === 'female' ? 'أنثى' : 'ذكر'}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {!isObserver && displayText && (
                              <button
                                type="button"
                                onClick={() =>
                                  void speakQueue(
                                    [
                                      {
                                        speaker: entry.speaker || 'كـات AI',
                                        text: displayText,
                                        voice: entryVoice,
                                        gender: entryGender,
                                      },
                                    ],
                                    true
                                  )
                                }
                                title="سماع الرد بصوته"
                                className="p-1 rounded-md bg-zinc-100 dark:bg-[#1E1E28] text-zinc-600 dark:text-zinc-300 hover:text-sky-500 cursor-pointer"
                              >
                                <Volume2 className="w-3 h-3" />
                              </button>
                            )}
                            <span className="text-[10px] font-mono text-zinc-500">
                              {STATION_META[entry.station]?.label}
                            </span>
                          </div>
                        </div>
                        <div className="text-[12px] leading-relaxed text-zinc-800 dark:text-zinc-200">
                          {displayText}
                        </div>
                        {entry.detail && (
                          <div className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400">
                            {entry.detail}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {sideTab === 'files' && (
              <div className="p-3 space-y-2.5 max-h-[500px] overflow-y-auto">
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-2.5 space-y-1.5 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-bold text-emerald-700 dark:text-emerald-300">
                      <Zap className="w-3.5 h-3.5" />
                      <span>نواة التطوير الذاتي (v{systemVersion})</span>
                    </span>
                    <button
                      type="button"
                      disabled={sendingChat || evolving}
                      onClick={() => void handleEvolveSystem()}
                      className="px-2 py-0.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-semibold disabled:opacity-40 cursor-pointer"
                    >
                      {evolving ? 'يجري التطوير...' : 'طوّر الآن'}
                    </button>
                  </div>
                  {customInstructions ? (
                    <div className="space-y-1">
                      <pre className="p-2 rounded-lg bg-zinc-950/90 text-emerald-300 text-[10px] whitespace-pre-wrap font-mono leading-relaxed">
                        {customInstructions}
                      </pre>
                      <button
                        type="button"
                        onClick={() => {
                          setCustomInstructions('');
                          setSystemVersion('1.0');
                          setEvolutionLog([]);
                        }}
                        className="text-[10px] text-rose-500 hover:underline cursor-pointer"
                      >
                        إعادة ضبط التطويرات
                      </button>
                    </div>
                  ) : (
                    <p className="text-[10px] text-emerald-700/80 dark:text-emerald-300/80">
                      اطلب أي تعديل في الشات أو اضغط «طوّر الآن» ليبرمج النظام ويضيف قواعد ومهارات لنفسه تلقائياً.
                    </p>
                  )}
                  {evolutionLog.length > 0 && (
                    <div className="pt-1 border-t border-emerald-500/20 space-y-1">
                      {evolutionLog.slice(0, 3).map((ev) => (
                        <div key={ev.id} className="text-[10px] text-zinc-700 dark:text-zinc-300 flex items-center justify-between gap-2">
                          <span className="truncate">{ev.summary}</span>
                          <span className="font-mono text-emerald-600 dark:text-emerald-400 shrink-0">v{ev.version}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="text-[11px] text-zinc-500 flex items-center gap-1.5 px-1">
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>استوديو الأكواد المعزول — تعديل وتشغيل حي وآمن داخل المعاينة</span>
                </div>

                {files.map((file) => {
                  const lineCount = file.content.split('\n').length;
                  const byteCount = new TextEncoder().encode(file.content).length;
                  const isEditing = editingFileId === file.id;
                  return (
                    <div
                      key={file.id}
                      className={`rounded-xl border p-2.5 text-xs space-y-2 cursor-pointer transition-colors ${
                        selectedFile?.id === file.id
                          ? 'border-sky-500/50 bg-sky-500/10'
                          : 'border-zinc-200 dark:border-[#26262E] bg-zinc-50 dark:bg-[#15151B]'
                      }`}
                      onClick={() => setSelectedFile(file)}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0 flex items-center gap-2">
                          <FileCode2 className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                          <span className="font-mono text-[11px] text-zinc-900 dark:text-zinc-100 truncate" dir="ltr">
                            {file.name}
                          </span>
                          <span className="text-[9px] font-mono text-zinc-500 shrink-0">
                            {lineCount} سطر • {byteCount}B
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setRunningFile(file);
                            }}
                            title="تشغيل الكود الحي"
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-semibold cursor-pointer"
                          >
                            <Play className="w-2.5 h-2.5 fill-current" />
                            <span>تشغيل</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (isEditing) {
                                setEditingFileId(null);
                              } else {
                                setSelectedFile(file);
                                setEditBuffer(file.content);
                                setEditingFileId(file.id);
                              }
                            }}
                            title="تعديل"
                            className="p-1 text-zinc-400 hover:text-sky-500 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setFiles((prev) => prev.filter((f) => f.id !== file.id));
                              if (selectedFile?.id === file.id) setSelectedFile(null);
                            }}
                            aria-label="حذف"
                            className="p-1 text-zinc-400 hover:text-rose-500 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      {selectedFile?.id === file.id && (
                        isEditing ? (
                          <div className="space-y-1.5" onClick={(e) => e.stopPropagation()}>
                            <textarea
                              dir="ltr"
                              value={editBuffer}
                              onChange={(e) => setEditBuffer(e.target.value)}
                              rows={8}
                              className="w-full p-2 rounded-lg bg-zinc-950 text-emerald-300 text-[10px] font-mono border border-sky-500/40 focus:outline-none"
                            />
                            <div className="flex items-center gap-2 justify-end">
                              <button
                                type="button"
                                onClick={() => setEditingFileId(null)}
                                className="px-2 py-1 rounded-md text-[10px] text-zinc-500 hover:text-zinc-300 cursor-pointer"
                              >
                                إلغاء
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const updated: AiRoomVirtualFile = {
                                    ...file,
                                    content: editBuffer,
                                    updatedAt: Date.now(),
                                  };
                                  setFiles((prev) => prev.map((f) => (f.id === file.id ? updated : f)));
                                  setSelectedFile(updated);
                                  setEditingFileId(null);
                                }}
                                className="px-2.5 py-1 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-[10px] font-semibold cursor-pointer"
                              >
                                حفظ التعديل
                              </button>
                            </div>
                          </div>
                        ) : (
                          <pre
                            dir="ltr"
                            className="mt-1 p-2 rounded-lg bg-zinc-950 text-emerald-400 text-[10px] font-mono overflow-x-auto whitespace-pre-wrap"
                          >
                            {file.content}
                          </pre>
                        )
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {sideTab === 'perms' && (
              <div className="p-4 space-y-3 text-xs">
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 flex items-start gap-2 text-[11px] leading-relaxed text-emerald-700 dark:text-emerald-300">
                  <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    صلاحياته العليا مفعّلة <strong>داخل غرفته المعزولة فقط</strong> ولا يمكنه أبداً الوصول لملفات هاتفك أو حساباتك الحقيقية أو أي نظام خارجي.
                  </span>
                </div>

                {(
                  [
                    ['canModifyFiles', 'برمجة وتعديل ملفات نظامه', 'يكتب سكربتات ووحدات تطوير ذاتية'],
                    ['canDeleteFiles', 'حذف ملفاته الافتراضية', 'ينظّف ملفات غرفته القديمة بنفسه'],
                    ['canControlLights', 'التحكم الكامل بإضاءة الغرفة', 'يغيّر ألوان إضاءة LED والأجواء'],
                    ['canSpawnProps', 'بناء وتبديل المجسمات 3D', 'يصنع مجسمات جديدة على منضدة النحت'],
                    ['canSpawnFriends', 'صنع أصدقاء افتراضيين (حتى 4)', 'ينشئ شخصيات مساعدة تتحرك معه في الغرفة'],
                  ] as const
                ).map(([key, label, desc]) => (
                  <label
                    key={key}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-zinc-50 dark:bg-[#15151B] border border-zinc-200 dark:border-[#26262E] cursor-pointer"
                  >
                    <div>
                      <div className="font-semibold text-zinc-900 dark:text-zinc-100">{label}</div>
                      <div className="text-[11px] text-zinc-500">{desc}</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={perms[key]}
                      onChange={(e) =>
                        setPerms((prev) => ({ ...prev, [key]: e.target.checked }))
                      }
                      className="w-4 h-4 accent-emerald-600 cursor-pointer"
                    />
                  </label>
                ))}
              </div>
            )}

          </div>
        </div>

        {/* Dedicated Sticky Side Chat Room */}
        <div className="lg:col-span-5 lg:sticky lg:top-4">
          {/* Upgraded Developer Code-Studio Live Group Chat Room */}
            <div className="rounded-2xl border border-zinc-300/80 dark:border-sky-500/25 bg-white dark:bg-[#080B12] overflow-hidden shadow-2xl shadow-black/25 flex flex-col min-h-[540px] lg:h-[calc(100vh-110px)] lg:min-h-[620px] lg:max-h-[840px]">
              {/* Sleek Dev-Studio Header */}
              <div className="px-3.5 py-2.5 border-b border-zinc-200/80 dark:border-zinc-800/90 bg-zinc-50/95 dark:bg-[#0D121E] space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 text-white shadow-sm"
                      style={{
                        backgroundColor: accentColor,
                      }}
                    >
                      <MessageSquare className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-white">
                          غرفة المحادثة الحية
                        </span>
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 text-[10px] font-mono">
                          v{systemVersion}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 text-[10px] text-zinc-500 dark:text-zinc-400">
                        <Compass className="w-3 h-3 text-sky-500 shrink-0" />
                        <span className="truncate">
                          {platformBridge
                            ? `متصل بكل أنظمة المنصة: ${TOOLS_CATALOG.length} أداة • ${platformBridge.savedProjects.length} تطبيق • ${platformBridge.history.length} تشغيل`
                            : 'وضع الرابط المباشر — تحكم كامل بالغرفة والويب'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {siriusEnabled && (
                    <button
                      type="button"
                      onClick={() => void handleSiriusExchange(true)}
                      disabled={siriusBusy}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-semibold border cursor-pointer transition-colors ${
                        siriusStatus === 'ok'
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/40'
                          : siriusStatus === 'error'
                          ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/40'
                          : 'bg-lime-500/15 text-lime-700 dark:text-lime-300 border-lime-500/30'
                      }`}
                    >
                      {siriusStatus === 'ok' ? (
                        <Check className="w-3 h-3" />
                      ) : (
                        <Link2 className="w-3 h-3" />
                      )}
                      <span>
                        {siriusBusy
                          ? 'يفحص الربط...'
                          : siriusStatus === 'ok'
                          ? 'تم الربط بسيريوس'
                          : siriusStatus === 'error'
                          ? 'إعادة فحص الربط'
                          : 'اختبار ربط سيريوس'}
                      </span>
                    </button>
                  )}
                </div>

                {/* Clean Single-Row Scrollable Controls Strip */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 text-[10px]">
                  <button
                    type="button"
                    onClick={() => setFreeMode((v) => !v)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold border shrink-0 cursor-pointer transition-colors ${
                      freeMode
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40'
                        : 'bg-zinc-100 dark:bg-[#1C1F2B] text-zinc-500 border-zinc-200 dark:border-[#2A2F40]'
                    }`}
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>{freeMode ? 'حرية مطلقة' : 'مقيّد'}</span>
                  </button>

                  {siriusEnabled && (
                    <button
                      type="button"
                      onClick={() => setIncludeSiriusInChat((v) => !v)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold border shrink-0 cursor-pointer transition-colors ${
                        includeSiriusInChat
                          ? 'bg-lime-500/15 text-lime-700 dark:text-lime-300 border-lime-500/40'
                          : 'bg-zinc-100 dark:bg-[#1C1F2B] text-zinc-500 border-zinc-200 dark:border-[#2A2F40]'
                      }`}
                    >
                      <Link2 className="w-3 h-3" />
                      <span>{includeSiriusInChat ? 'سيريوس متصل' : 'سيريوس منفصل'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={sendingChat}
                    onClick={() => void handleStartLoveConfession()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold shrink-0 bg-rose-500/15 hover:bg-rose-500/25 text-rose-600 dark:text-rose-300 border border-rose-500/30 disabled:opacity-40 cursor-pointer"
                  >
                    <Heart className="w-3 h-3 fill-current" />
                    <span>اعتراف حب</span>
                  </button>

                  <button
                    type="button"
                    disabled={sendingChat}
                    onClick={() => void handleStartFreeDiscussion()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold shrink-0 bg-sky-600 hover:bg-sky-500 text-white disabled:opacity-40 cursor-pointer"
                  >
                    <Users className="w-3 h-3" />
                    <span>نقاش جماعي</span>
                  </button>

                  <button
                    type="button"
                    disabled={sendingChat || evolving}
                    onClick={() => void handleEvolveSystem()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold shrink-0 bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-40 cursor-pointer"
                  >
                    <Zap className="w-3 h-3" />
                    <span>{evolving ? 'يطوّر...' : 'طوّر النظام'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setAutoEvolve((v) => !v)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold border shrink-0 cursor-pointer transition-colors ${
                      autoEvolve
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                        : 'bg-zinc-100 dark:bg-[#1C1F2B] text-zinc-500 border-zinc-200 dark:border-[#2A2F40]'
                    }`}
                  >
                    <Cpu className="w-3 h-3" />
                    <span>{autoEvolve ? 'تطوير تلقائي: يعمل' : 'تطوير تلقائي'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setWebDrawerOpen((v) => !v);
                      setTestDrawerOpen(false);
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold border shrink-0 cursor-pointer transition-colors ${
                      webDrawerOpen
                        ? 'bg-sky-600 text-white border-sky-500'
                        : 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/35 hover:bg-sky-500/25'
                    }`}
                  >
                    <Globe className="w-3 h-3" />
                    <span>بحث بالويب</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setTestDrawerOpen((v) => !v);
                      setWebDrawerOpen(false);
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold border shrink-0 cursor-pointer transition-colors ${
                      testDrawerOpen
                        ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                        : 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent-border)] hover:opacity-90'
                    }`}
                  >
                    <FlaskConical className="w-3 h-3" />
                    <span>اختبار</span>
                  </button>
                </div>

                {webDrawerOpen && (
                  <div className="rounded-xl border border-sky-500/35 bg-sky-500/10 p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-sky-700 dark:text-sky-300">
                      <span className="inline-flex items-center gap-1.5">
                        <Globe className="w-3.5 h-3.5" />
                        <span>وصول حي للإنترنت — ابحث في الويب أو الصق أي رابط/موقع ليقرأوه مباشرة</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setWebDrawerOpen(false)}
                        className="text-sky-500 hover:text-sky-300 cursor-pointer"
                        aria-label="إغلاق البحث"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5 text-[10px]">
                      {[
                        ['فتح github.com', 'افتح موقع github.com ولخص ما يظهر فيه الآن'],
                        ['أخبار الذكاء الاصطناعي', 'ابحث في الإنترنت عن أحدث أخبار الذكاء الاصطناعي المفتوح اليوم'],
                        ['فتح example.com', 'ادخل على example.com واقرأ محتواه الحقيقي'],
                      ].map(([label, q]) => (
                        <button
                          key={label}
                          type="button"
                          disabled={sendingChat}
                          onClick={() => void handleWebSearch(q)}
                          className="px-2 py-1 rounded-lg bg-white/80 dark:bg-[#191D2A] border border-sky-500/30 text-sky-700 dark:text-sky-200 hover:bg-sky-500/20 cursor-pointer disabled:opacity-40"
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleWebSearch();
                      }}
                      className="flex items-center gap-1.5"
                    >
                      <input
                        type="text"
                        value={webInput}
                        onChange={(e) => setWebInput(e.target.value)}
                        placeholder="اكتب سؤال بحث أو رابط أي موقع (مثل: openai.com أو https://...)"
                        className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#111520] border border-sky-500/30 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-sky-500"
                      />
                      <button
                        type="submit"
                        disabled={!webInput.trim() || sendingChat}
                        className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold disabled:opacity-40 cursor-pointer shrink-0"
                      >
                        ابحث واقرأ
                      </button>
                    </form>
                  </div>
                )}

                {testDrawerOpen && (
                  <div className="rounded-xl border border-[var(--accent-border)] bg-[var(--accent-soft)] p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-[var(--accent)]">
                      <span className="inline-flex items-center gap-1.5">
                        <FlaskConical className="w-3.5 h-3.5" />
                        <span>أعطِهم أي اختبار أو تحدي الآن (كل نموذج يجيب من جهازه مع نتيجة /100)</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setTestDrawerOpen(false)}
                        className="text-[var(--accent)] hover:opacity-80 cursor-pointer"
                        aria-label="إغلاق الاختبار"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5 text-[10px]">
                      {[
                        ['تحدي برمجي JS', 'اكتب دالة JavaScript حقيقية تفحص إن كانت الكلمة Palindrome واطبع النتيجة عبر console.log مع 3 أمثلة اختبارية.'],
                        ['اختبار رياضيات', 'إذا كان 3x + 7 = 28، فما قيمة x؟ وما هي قيمة x^2 + 2x؟ اشرح الخطوات بسرعة.'],
                        ['اختبار منطق ولغز', 'لديك 3 صناديق مغلقة بتسميات خاطئة تماماً (تفاح، برتقال، مختلط). كيف تعرف محتوى كل صندوق بسحب ثمرة واحدة فقط؟'],
                      ].map(([label, prompt]) => (
                        <button
                          key={label}
                          type="button"
                          disabled={sendingChat}
                          onClick={() => void handleRunTest(prompt)}
                          className="px-2 py-1 rounded-lg bg-white/80 dark:bg-[#191D2A] border border-[var(--accent-border)] text-[var(--accent)] hover:bg-[var(--accent-soft)] cursor-pointer disabled:opacity-40"
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleRunTest();
                      }}
                      className="flex items-center gap-1.5"
                    >
                      <input
                        type="text"
                        value={testInput}
                        onChange={(e) => setTestInput(e.target.value)}
                        placeholder="اكتب أي اختبار برمجي أو منطقي أو عام لهم..."
                        className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#111520] border border-[var(--accent-border)] text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[var(--accent)]"
                      />
                      <button
                        type="submit"
                        disabled={!testInput.trim() || sendingChat}
                        className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-zinc-200 dark:text-zinc-950 text-white text-xs font-bold disabled:opacity-40 cursor-pointer shrink-0"
                      >
                        ابدأ الاختبار
                      </button>
                    </form>
                  </div>
                )}
              </div>

              {/* Sleek Developer Grid Ambient Chat Feed */}
              <div
                ref={chatScrollRef}
                className="relative flex-1 min-h-[260px] overflow-y-auto p-3.5 sm:p-4 space-y-3 bg-zinc-50/80 dark:bg-[#06090F]"
                style={{
                  backgroundImage: `radial-gradient(circle at 82% 12%, ${accentColor}1a, transparent 40%), radial-gradient(circle at 14% 86%, #10b98114, transparent 38%), radial-gradient(rgba(148,163,184,0.12) 1px, transparent 1px)`,
                  backgroundSize: '100% 100%, 100% 100%, 22px 22px',
                }}
              >
                {(() => {
                  const chatFeed = [...logs]
                    .filter((l) => l.source === 'observer' || Boolean(l.speech?.trim()))
                    .slice(0, 36)
                    .reverse();
                  if (chatFeed.length === 0) {
                    return (
                      <div className="min-h-[250px] flex flex-col items-center justify-center text-center gap-4 px-3">
                        <div
                          className="w-14 h-14 rounded-2xl flex items-center justify-center text-white shadow-lg ring-1 ring-white/15"
                          style={{
                            background: `linear-gradient(135deg, ${accentColor}, #0f172a)`,
                          }}
                        >
                          <Terminal className="w-7 h-7" />
                        </div>
                        <div className="space-y-1.5" dir="ltr">
                          <h3 className="text-lg sm:text-xl font-extrabold tracking-tight text-zinc-900 dark:text-white">
                            Add Cat AI for Development
                          </h3>
                          <p className="text-[11px] font-mono text-sky-600 dark:text-sky-400">
                            Add كات اي اي للتطوير
                          </p>
                        </div>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-sm leading-relaxed">
                          اكتب أي فكرة أو كود أو اطلب منهم البحث في الإنترنت — سيكتبون سكربتات قابلة للتشغيل الفوري ويعرضون لك أين بحثوا وأي مواقع فتحوها.
                        </p>
                        <div className="flex flex-wrap justify-center gap-1.5 max-w-lg">
                          {[
                            ['اكتب سكربت JS يحسب الأعداد الأولية', 'اكتب سكربت JavaScript'],
                            ['ابحث عن آخر أخبار الذكاء الاصطناعي اليوم', 'ابحث بالويب + المصادر'],
                            ['افتح موقع github.com ولخص ما يظهر فيه', 'افتح github.com'],
                            ['اكتب صفحة HTML بسيطة بها عداد تفاعلي', 'صفحة HTML تفاعلية'],
                          ].map(([prompt, label]) => (
                            <button
                              key={label}
                              type="button"
                              onClick={() => setObserverInput(prompt)}
                              className="px-3 py-1.5 rounded-xl text-[11px] font-medium bg-white dark:bg-[#0F1523] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:border-sky-500/60 cursor-pointer transition-colors"
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  }
                  return chatFeed.map((msg) => {
                    const isUser = msg.source === 'observer';
                    const bubbleColor = msg.color || (isUser ? '#0284c7' : accentColor);
                    const spVoice: AiRoomVoiceName =
                      msg.voice || (msg.speaker?.includes('سيريوس') ? siriusVoice : mainVoice);
                    const spGender: AiRoomGender =
                      msg.gender || VOICE_META[spVoice].gender;
                    const displayName = isUser ? msg.speaker || 'أنت' : msg.speaker || 'كـات AI';
                    const initialChar = displayName.trim().charAt(0) || 'AI';
                    const timeStr = new Date(msg.createdAt).toLocaleTimeString('ar', {
                      hour: '2-digit',
                      minute: '2-digit',
                    });

                    return (
                      <div
                        key={msg.id}
                        className={`flex items-end gap-2 ${isUser ? 'flex-row' : 'flex-row-reverse'}`}
                      >
                        {/* Character / User Avatar */}
                        <div
                          className="w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold text-white shrink-0 shadow-sm ring-2 ring-white/10"
                          style={{ backgroundColor: bubbleColor }}
                        >
                          {initialChar}
                        </div>

                        <div className={`flex flex-col max-w-[82%] ${isUser ? 'items-start' : 'items-end'}`}>
                          <div className="flex items-center gap-1.5 mb-1 px-1 text-[10px] text-zinc-500">
                            <span className="font-semibold text-zinc-700 dark:text-zinc-200">
                              {displayName}
                            </span>
                            {!isUser && (
                              <span
                                className="px-1.5 py-0.2 rounded-full text-[9px]"
                                style={{
                                  backgroundColor: `${bubbleColor}22`,
                                  color: bubbleColor,
                                }}
                              >
                                {msg.speaker?.includes('سيريوس')
                                  ? 'سيريوس'
                                  : spGender === 'female'
                                  ? 'أنثى'
                                  : 'ذكر'}
                              </span>
                            )}
                            <span className="font-mono text-[9px] opacity-65">{timeStr}</span>
                          </div>

                          <div
                            className={`px-3.5 py-2.5 rounded-2xl text-xs sm:text-[13px] leading-relaxed flex items-start gap-2 shadow-sm ${
                              isUser
                                ? 'bg-sky-600 text-white rounded-br-sm'
                                : 'bg-white dark:bg-[#141824] text-zinc-900 dark:text-zinc-100 border border-zinc-200/90 dark:border-[#242A3B] rounded-bl-sm'
                            }`}
                          >
                            <div className="flex-1 break-words space-y-2">
                              {msg.imageDataUrl && (
                                <button
                                  type="button"
                                  onClick={() => setRoomLightboxUrl(msg.imageDataUrl || null)}
                                  className="block rounded-xl overflow-hidden border border-white/20 cursor-pointer"
                                >
                                  <img
                                    src={msg.imageDataUrl}
                                    alt="صورة مرفقة"
                                    className="max-h-52 max-w-full object-cover block"
                                  />
                                </button>
                              )}
                              {(() => {
                                const rawText = msg.speech || msg.thought || '';
                                const segments: Array<{ kind: 'text' | 'code'; lang?: string; content: string }> = [];
                                const fenceRe = /```([a-zA-Z0-9_+-]*)\n?([\s\S]*?)```/g;
                                let lastIdx = 0;
                                let m: RegExpExecArray | null;
                                while ((m = fenceRe.exec(rawText)) !== null) {
                                  if (m.index > lastIdx) {
                                    segments.push({ kind: 'text', content: rawText.slice(lastIdx, m.index) });
                                  }
                                  segments.push({
                                    kind: 'code',
                                    lang: (m[1] || 'js').toLowerCase(),
                                    content: m[2].replace(/\n$/, ''),
                                  });
                                  lastIdx = fenceRe.lastIndex;
                                }
                                if (lastIdx < rawText.length) {
                                  segments.push({ kind: 'text', content: rawText.slice(lastIdx) });
                                }
                                return segments.map((seg, sIdx) => {
                                  if (seg.kind === 'text') {
                                    return seg.content.trim() ? (
                                      <div key={sIdx} className="whitespace-pre-wrap leading-relaxed">
                                        {seg.content.trim()}
                                      </div>
                                    ) : null;
                                  }
                                  const lang = seg.lang || 'js';
                                  const codeKey = `${msg.id}-c${sIdx}`;
                                  const extMap: Record<string, string> = {
                                    js: 'js',
                                    javascript: 'js',
                                    ts: 'ts',
                                    typescript: 'ts',
                                    html: 'html',
                                    css: 'css',
                                    json: 'json',
                                    py: 'py',
                                    python: 'py',
                                    sh: 'sh',
                                    bash: 'sh',
                                  };
                                  const ext = extMap[lang] || 'js';
                                  const isRunnable = ['js', 'javascript', 'html', 'css', 'json'].includes(lang);
                                  const tempFile: AiRoomVirtualFile = {
                                    id: `chat-${codeKey}`,
                                    name: `chat_script_${sIdx + 1}.${ext}`,
                                    kind: 'code',
                                    content: seg.content,
                                    updatedAt: msg.createdAt,
                                  };
                                  return (
                                    <div
                                      key={sIdx}
                                      dir="ltr"
                                      className="rounded-xl overflow-hidden border border-zinc-700/80 bg-[#05080F] text-left shadow-inner"
                                    >
                                      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-[#0E1422] border-b border-zinc-800 text-[10px]">
                                        <span className="inline-flex items-center gap-1.5 font-mono font-bold text-sky-400 uppercase">
                                          <Code2 className="w-3 h-3" />
                                          {lang}
                                        </span>
                                        <div className="flex items-center gap-1">
                                          {isRunnable && (
                                            <button
                                              type="button"
                                              onClick={() => setRunningFile(tempFile)}
                                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                                            >
                                              <Play className="w-2.5 h-2.5 fill-current" />
                                              <span>تشغيل</span>
                                            </button>
                                          )}
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setFiles((prev) => [tempFile, ...prev.filter((f) => f.name !== tempFile.name)].slice(0, 24));
                                              setSelectedFile(tempFile);
                                              setSideTab('files');
                                            }}
                                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
                                            title="حفظ في ملفات الغرفة"
                                          >
                                            <Save className="w-2.5 h-2.5" />
                                            <span>حفظ</span>
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              void navigator.clipboard?.writeText(seg.content);
                                              setCopiedCodeKey(codeKey);
                                              window.setTimeout(() => setCopiedCodeKey(null), 1600);
                                            }}
                                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
                                          >
                                            {copiedCodeKey === codeKey ? (
                                              <Check className="w-2.5 h-2.5 text-emerald-400" />
                                            ) : (
                                              <Copy className="w-2.5 h-2.5" />
                                            )}
                                            <span>{copiedCodeKey === codeKey ? 'تم' : 'نسخ'}</span>
                                          </button>
                                        </div>
                                      </div>
                                      <pre className="p-2.5 overflow-x-auto text-[11px] font-mono leading-relaxed text-emerald-300 whitespace-pre">
                                        <code>{seg.content}</code>
                                      </pre>
                                    </div>
                                  );
                                });
                              })()}

                              {msg.platformActions && msg.platformActions.length > 0 && (
                                <div className="flex flex-wrap gap-1.5 pt-1.5 border-t border-zinc-200/60 dark:border-[#252C3E]">
                                  {msg.platformActions.map((act, aIdx) => (
                                    <button
                                      key={aIdx}
                                      type="button"
                                      onClick={() => executePlatformAction(act)}
                                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-sky-700 dark:text-sky-300 text-[10px] font-semibold cursor-pointer transition-colors"
                                    >
                                      {act.type === 'set_dark_mode' ? (
                                        act.enabled ? (
                                          <Moon className="w-3 h-3" />
                                        ) : (
                                          <Sun className="w-3 h-3" />
                                        )
                                      ) : act.type === 'toggle_favorite' ? (
                                        <Star className="w-3 h-3" />
                                      ) : (
                                        <ExternalLink className="w-3 h-3" />
                                      )}
                                      <span>
                                        {act.label}
                                        {act.executed ? ' ✓' : ''}
                                      </span>
                                    </button>
                                  ))}
                                </div>
                              )}

                              {(typeof msg.testScore === 'number' || typeof msg.latencyMs === 'number') && (
                                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                  {typeof msg.testScore === 'number' && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent)] text-[10px] font-bold">
                                      <FlaskConical className="w-2.5 h-2.5" />
                                      <span>نتيجة الاختبار: {msg.testScore}/100{msg.testGrade ? ` • ${msg.testGrade}` : ''}</span>
                                    </span>
                                  )}
                                  {typeof msg.latencyMs === 'number' && (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-zinc-500/10 text-zinc-500 dark:text-zinc-400 text-[9px] font-mono">
                                      <Clock className="w-2.5 h-2.5" />
                                      <span>{(msg.latencyMs / 1000).toFixed(1)}ث</span>
                                    </span>
                                  )}
                                </div>
                              )}

                              {msg.learnedRuleLabel && (
                                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-700 dark:text-amber-300 text-[10px] font-semibold">
                                  <Check className="w-3 h-3" />
                                  <span>{msg.learnedRuleLabel}</span>
                                </div>
                              )}

                              {msg.fileActionLabel && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setSideTab('files')}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold cursor-pointer"
                                  >
                                    <FileCode2 className="w-3 h-3" />
                                    <span>{msg.fileActionLabel}</span>
                                  </button>
                                  {files[0] && (
                                    <button
                                      type="button"
                                      onClick={() => setRunningFile(files[0])}
                                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-semibold cursor-pointer"
                                    >
                                      <Play className="w-2.5 h-2.5 fill-current" />
                                      <span>تشغيل الكود الحي</span>
                                    </button>
                                  )}
                                </div>
                              )}

                              {(msg.searchTrace || msg.webAccessed || (msg.sources && msg.sources.length > 0)) && (
                                <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 dark:bg-[#0B1220] p-2.5 space-y-2 text-[10px]">
                                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                                    <span className="inline-flex items-center gap-1 font-bold text-sky-700 dark:text-sky-300">
                                      <Search className="w-3 h-3" />
                                      <span>أين بحثوا؟</span>
                                    </span>
                                    {msg.searchTrace?.query && (
                                      <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-700 dark:text-sky-200 font-mono text-[9px] truncate max-w-[180px]">
                                        «{msg.searchTrace.query}»
                                      </span>
                                    )}
                                  </div>

                                  {msg.searchTrace?.engines && msg.searchTrace.engines.length > 0 && (
                                    <div className="flex flex-wrap gap-1">
                                      {msg.searchTrace.engines.map((eng, eIdx) => (
                                        <span
                                          key={eIdx}
                                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent)] font-semibold"
                                        >
                                          <Globe className="w-2.5 h-2.5" />
                                          <span>{eng}</span>
                                        </span>
                                      ))}
                                    </div>
                                  )}

                                  {msg.searchTrace?.sites && msg.searchTrace.sites.length > 0 ? (
                                    <div className="space-y-1">
                                      {msg.searchTrace.sites.map((site, sIdx) => (
                                        <a
                                          key={sIdx}
                                          href={site.url}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-white/80 dark:bg-[#11192B] border border-zinc-200 dark:border-zinc-800 hover:border-sky-500/50 transition-colors"
                                        >
                                          <div className="flex items-center gap-1.5 min-w-0">
                                            <Link2 className="w-2.5 h-2.5 text-sky-500 shrink-0" />
                                            <span className="font-mono text-[10px] text-sky-600 dark:text-sky-400 shrink-0">
                                              {site.domain}
                                            </span>
                                            <span className="text-zinc-600 dark:text-zinc-300 truncate">
                                              {site.title}
                                            </span>
                                          </div>
                                          {site.fetched && (
                                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 text-[9px] font-bold shrink-0">
                                              قرأ الصفحة
                                            </span>
                                          )}
                                        </a>
                                      ))}
                                    </div>
                                  ) : (
                                    msg.sources && msg.sources.length > 0 && (
                                      <div className="flex flex-wrap gap-1.5">
                                        {msg.sources.map((src, sIdx) => (
                                          <a
                                            key={sIdx}
                                            href={src.url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--accent-soft)] text-[var(--accent)] text-[10px] hover:underline"
                                          >
                                            <Link2 className="w-2.5 h-2.5" />
                                            <span className="truncate max-w-[160px]">{src.title}</span>
                                          </a>
                                        ))}
                                      </div>
                                    )
                                  )}
                                </div>
                              )}
                            </div>

                            {!isUser && (
                              <button
                                type="button"
                                title="تشغيل الصوت"
                                onClick={() =>
                                  void speakQueue(
                                    [
                                      {
                                        speaker: displayName,
                                        text: (msg.speech || msg.thought).slice(0, 280),
                                        voice: spVoice,
                                        gender: spGender,
                                      },
                                    ],
                                    true
                                  )
                                }
                                className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-[#23293A] text-zinc-400 hover:text-sky-500 shrink-0 cursor-pointer"
                              >
                                <Volume2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  });
                })()}

                {/* Live Animated Typing Indicator */}
                {(sendingChat || evolving) && (
                  <div className="flex items-end gap-2 flex-row-reverse">
                    <div
                      className="w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-bold text-white shrink-0"
                      style={{ backgroundColor: accentColor }}
                    >
                      AI
                    </div>
                    <div className="px-3.5 py-2.5 rounded-2xl rounded-bl-sm bg-white dark:bg-[#141824] border border-zinc-200 dark:border-[#242A3B] flex items-center gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                      <span>
                        {webSearching
                          ? 'يبحثون في الويب ويقرأون الصفحات الحية'
                          : evolving
                          ? 'يطوّر النظام الآن'
                          : 'يفكّرون ويبحثون ويتفاعلون'}
                      </span>
                      <span className="inline-flex gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-sky-400 animate-bounce" style={{ animationDelay: '0ms' }} />
                        <span className="w-1.5 h-1.5 rounded-full bg-sky-400 animate-bounce" style={{ animationDelay: '150ms' }} />
                        <span className="w-1.5 h-1.5 rounded-full bg-sky-400 animate-bounce" style={{ animationDelay: '300ms' }} />
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Target selector + Sleek Composer */}
              <div className="p-3 border-t border-zinc-200/80 dark:border-[#1E2230] bg-zinc-50/90 dark:bg-[#12151F] space-y-2.5">
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 text-[11px]">
                  <span className="text-zinc-500 ml-1 shrink-0">إلى:</span>
                  <button
                    type="button"
                    onClick={() => setChatTarget('all')}
                    className={`px-2.5 py-1 rounded-full font-medium shrink-0 cursor-pointer transition-colors ${
                      chatTarget === 'all'
                        ? 'bg-sky-600 text-white'
                        : 'bg-white dark:bg-[#1B1F2C] border border-zinc-200 dark:border-[#2A3042] text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    {siriusEnabled && includeSiriusInChat ? 'الجميع + سيريوس' : 'الجميع'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setChatTarget('كـات AI')}
                    className={`px-2.5 py-1 rounded-full font-medium shrink-0 cursor-pointer transition-colors ${
                      chatTarget === 'كـات AI'
                        ? 'bg-sky-600 text-white'
                        : 'bg-white dark:bg-[#1B1F2C] border border-zinc-200 dark:border-[#2A3042] text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    كـات AI
                  </button>
                  {siriusEnabled && (
                    <button
                      type="button"
                      onClick={() => setChatTarget('سيريوس')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-medium shrink-0 cursor-pointer transition-colors ${
                        chatTarget === 'سيريوس'
                          ? 'bg-lime-600 text-white'
                          : 'bg-lime-500/15 text-lime-700 dark:text-lime-300 border border-lime-500/30'
                      }`}
                    >
                      <Link2 className="w-3 h-3" />
                      <span>سيريوس فقط</span>
                    </button>
                  )}
                  {friends.map((fr) => (
                    <button
                      key={fr.id}
                      type="button"
                      onClick={() => setChatTarget(fr.name)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-medium shrink-0 cursor-pointer transition-colors ${
                        chatTarget === fr.name
                          ? 'text-white'
                          : 'bg-white dark:bg-[#1B1F2C] border border-zinc-200 dark:border-[#2A3042] text-zinc-600 dark:text-zinc-300'
                      }`}
                      style={chatTarget === fr.name ? { backgroundColor: fr.color } : undefined}
                    >
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: chatTarget === fr.name ? '#ffffff' : fr.color }}
                      />
                      <span>{fr.name}</span>
                    </button>
                  ))}
                </div>

                <input
                  ref={roomFileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    void handlePickRoomImage(e.target.files?.[0]);
                    e.currentTarget.value = '';
                  }}
                />

                {roomImageError && (
                  <div className="text-[11px] text-rose-500 px-1">{roomImageError}</div>
                )}

                {attachedRoomImage && (
                  <div className="flex items-center gap-2 px-1">
                    <div className="relative inline-block">
                      <img
                        src={attachedRoomImage.dataUrl}
                        alt={attachedRoomImage.name}
                        className="h-14 w-14 rounded-xl object-cover border border-zinc-300 dark:border-zinc-700"
                      />
                      <button
                        type="button"
                        aria-label="إزالة الصورة"
                        onClick={() => setAttachedRoomImage(null)}
                        className="absolute -top-1.5 -left-1.5 w-5 h-5 rounded-full bg-zinc-900 text-white flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                    <span className="text-[10px] text-zinc-500 truncate max-w-[160px]">
                      {attachedRoomImage.name}
                    </span>
                  </div>
                )}

                <form
                  onSubmit={(e) => void handleSendObserverNote(e)}
                  className="flex items-end gap-2 rounded-2xl p-1.5 bg-white dark:bg-[#0E1320] border border-zinc-200 dark:border-zinc-800 focus-within:border-sky-500 transition-colors"
                >
                  <button
                    type="button"
                    disabled={sendingChat}
                    onClick={() => roomFileInputRef.current?.click()}
                    title="إرسال صورة"
                    aria-label="إرسال صورة"
                    className="w-9 h-9 rounded-xl text-zinc-500 hover:text-sky-500 hover:bg-zinc-100 dark:hover:bg-[#192235] flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-40"
                  >
                    <Paperclip className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={sendingChat}
                    onClick={() =>
                      setObserverInput((prev) =>
                        prev ? `${prev}\n\`\`\`js\n\n\`\`\`` : '```js\n\n```'
                      )
                    }
                    title="إدراج كتلة كود"
                    aria-label="إدراج كتلة كود"
                    className="w-9 h-9 rounded-xl text-zinc-500 hover:text-emerald-400 hover:bg-zinc-100 dark:hover:bg-[#192235] flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-40"
                  >
                    <Code2 className="w-4 h-4" />
                  </button>
                  <textarea
                    rows={1}
                    value={observerInput}
                    onChange={(e) => setObserverInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        if ((observerInput.trim() || attachedRoomImage) && !sendingChat) {
                          void handleSendObserverNote(e as unknown as React.FormEvent);
                        }
                      }
                    }}
                    onPaste={(e) => {
                      const items = Array.from(e.clipboardData?.items || []);
                      const imgItem = items.find((it) => it.type.startsWith('image/'));
                      if (imgItem) {
                        const f = imgItem.getAsFile();
                        if (f) {
                          e.preventDefault();
                          void handlePickRoomImage(f);
                        }
                      }
                    }}
                    placeholder={
                      attachedRoomImage
                        ? 'اكتب تعليقاً على الصورة أو اضغط إرسال...'
                        : 'اكتب رسالتك أو الصق كوداً (Shift+Enter لسطر جديد)...'
                    }
                    className="flex-1 px-2 py-2 text-xs sm:text-sm bg-transparent text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-500 focus:outline-none resize-none max-h-28 overflow-y-auto font-sans"
                  />
                  <button
                    type="submit"
                    disabled={(!observerInput.trim() && !attachedRoomImage) || sendingChat}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-white disabled:opacity-40 cursor-pointer shrink-0 shadow-sm"
                    style={{ backgroundColor: accentColor }}
                  >
                    <Send className="w-4 h-4" />
                    <span>{sendingChat ? 'يردون...' : 'إرسال'}</span>
                  </button>
                </form>
              </div>
            </div>
        </div>
      </div>

      {roomLightboxUrl && (
        <div
          onClick={() => setRoomLightboxUrl(null)}
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
        >
          <button
            type="button"
            aria-label="إغلاق"
            onClick={() => setRoomLightboxUrl(null)}
            className="absolute top-4 left-4 w-9 h-9 rounded-full bg-zinc-900/90 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
          <img
            src={roomLightboxUrl}
            alt="معاينة الصورة"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[88vh] max-w-[92vw] rounded-2xl object-contain"
          />
        </div>
      )}

      {runningFile && (
        <div
          onClick={() => setRunningFile(null)}
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl rounded-2xl border border-emerald-500/40 bg-[#0B101B] overflow-hidden shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-zinc-800 bg-[#111726]">
              <div className="flex items-center gap-2 min-w-0">
                <Terminal className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="font-mono text-xs text-white truncate" dir="ltr">
                  {runningFile.name}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 text-[10px] font-semibold shrink-0">
                  تشغيل حي وآمن
                </span>
              </div>
              <button
                type="button"
                aria-label="إغلاق"
                onClick={() => setRunningFile(null)}
                className="w-8 h-8 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <iframe
              sandbox="allow-scripts"
              title={`تشغيل ${runningFile.name}`}
              srcDoc={buildSandboxSrcDoc(runningFile)}
              className="w-full h-[360px] bg-[#090d16] border-0 block"
            />
            <div className="px-4 py-2 border-t border-zinc-800 text-[10px] text-zinc-400 flex items-center justify-between gap-2">
              <span>يُنفّذ الكود فعلياً داخل بيئة معاينة معزولة وآمنة دون لمس جهازك الحقيقي.</span>
              <span className="font-mono text-emerald-400">
                {runningFile.content.split('\n').length} سطر
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
