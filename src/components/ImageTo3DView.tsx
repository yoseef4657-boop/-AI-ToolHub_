import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { OBJExporter } from 'three/addons/exporters/OBJExporter.js';
import { PLYExporter } from 'three/addons/exporters/PLYExporter.js';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { USDZExporter } from 'three/addons/exporters/USDZExporter.js';
import JSZip from 'jszip';
import {
  Box,
  Upload,
  Camera,
  Download,
  RotateCcw,
  Sparkles,
  Layers,
  Grid,
  Play,
  Pause,
  ChevronDown,
  ChevronUp,
  Loader2,
  AlertCircle,
  Cuboid,
  Scissors,
  Bone,
  PersonStanding,
  Film,
  Wand2,
  RefreshCw,
  Package,
} from 'lucide-react';
import type { Model3DBlueprint } from '../types';
import {
  buildCustomAnimationClip,
  buildRealImage3DGroup,
  buildValveQCScript,
  exportToValveSMD,
  type AnimPreset,
  type CustomAnimClipSpec,
  type MaterialFinish,
  type Real3DMode,
  type ReconstructStats,
  type RigPreset,
} from '../lib/imageTo3DMesh';
import {
  buildBlenderImportScript,
  buildPrompt3DGroup,
  type Prompt3DBlueprint,
} from '../lib/promptTo3DMesh';
import {
  buildSakugaSceneHtml,
  type SakugaSceneSpec,
  type SakugaStyle,
} from '../lib/sakugaSceneEngine';

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

const BONE_LABELS: Record<string, string> = {
  Root: 'الجذر (Root)',
  Hips: 'الورك (Hips)',
  Spine: 'العمود الفقري (Spine)',
  Chest: 'الصدر (Chest)',
  Neck: 'الرقبة (Neck)',
  Head: 'الرأس (Head)',
  Shoulder_L: 'الكتف الأيسر',
  UpperArm_L: 'الذراع اليسرى',
  Forearm_L: 'الساعد الأيسر',
  Shoulder_R: 'الكتف الأيمن',
  UpperArm_R: 'الذراع اليمنى',
  Forearm_R: 'الساعد الأيمن',
  UpperLeg_L: 'الفخذ الأيسر',
  LowerLeg_L: 'الساق اليسرى',
  UpperLeg_R: 'الفخذ الأيمن',
  LowerLeg_R: 'الساق اليمنى',
  Pelvis: 'الحوض (Pelvis)',
  Spine_1: 'فقرة 1',
  Spine_2: 'فقرة 2',
  Limb_L1: 'طرف أمامي أيسر',
  Limb_R1: 'طرف أمامي أيمن',
  Limb_L2: 'طرف خلفي أيسر',
  Limb_R2: 'طرف خلفي أيمن',
  Base: 'القاعدة',
  Mid: 'المنتصف',
  Upper: 'الأعلى',
  Tip: 'الطرف العلوي',
};

type StudioTab = '3d' | 'sakuga2d';
type AiAnimStyle = 'sakura' | 'sakuga' | 'dramatic' | 'calm';

const AI_ANIM_EXAMPLES = [
  'ضربة سيف ساكورا سريعة مع قفزة والتفاف',
  'اندفاع نينجا للأمام مع تمايل الكتفين',
  'شحن طاقة درامي ثم انفجار للأعلى',
  'تحية بطولية هادئة مع ميلان الرأس',
];

const SAKUGA_EXAMPLES = [
  'ساموراي يعبر عاصفة بتلات ساكورا تحت القمر الكامل',
  'مبارزة سريعة وسط غروب ذهبي وخطوط سرعة أنمي',
  'شخصية تركض فوق التلال مع وشاح متطاير وزهر الكرز',
  'لحظة تحرير طاقة ساكوجا مع وميض ساطع وبتلات متناثرة',
];

const DEFAULT_SAKUGA_SCENE: SakugaSceneSpec = {
  title: 'عاصفة الساكورا — سيف الغسق',
  caption: 'اندفاع صامت وسط بتلات الكرز المتطايرة قبل لحظة الضربة الحاسمة.',
  beats: [
    'تباطؤ الريح وتصاعد البتلات',
    'انحناء الاستعداد والتركيز',
    'ضربة ساكوجا مع وميض الضوء',
    'انقشاع الضباب واستقرار المشهد',
  ],
  palette: {
    skyTop: '#1B1626',
    skyBottom: '#F7C6D4',
    sun: '#FFE6EC',
    accent: '#F472B6',
    petal: '#FBCFE8',
    ink: '#120F17',
  },
  heroAction: 'slash',
  petalCount: 115,
  speedLines: true,
  impactFlash: true,
  energyColor: '#F472B6',
  aspectRatio: '16:9',
  source: 'local',
};

function disposeObjectTree(root: THREE.Object3D) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        const std = m as THREE.MeshStandardMaterial;
        if (std.map) std.map.dispose();
        if (std.normalMap) std.normalMap.dispose();
        if (std.roughnessMap) std.roughnessMap.dispose();
        if (std.metalnessMap) std.metalnessMap.dispose();
        m.dispose();
      }
    }
  });
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Generates a crisp stylized futuristic character silhouette (transparent PNG)
 * so users immediately see the real 16-bone Humanoid skeleton moving a smooth 3D sculpture!
 */
function createSampleHeroCharacterUrl(): string {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 640;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.clearRect(0, 0, 512, 640);

  // Legs
  const legGrad = ctx.createLinearGradient(170, 390, 340, 610);
  legGrad.addColorStop(0, '#334155');
  legGrad.addColorStop(1, '#0f172a');
  ctx.fillStyle = legGrad;
  ctx.beginPath();
  ctx.roundRect(184, 385, 62, 195, 28);
  ctx.roundRect(266, 385, 62, 195, 28);
  ctx.fill();

  // Boots with glowing accents
  ctx.fillStyle = '#0ea5e9';
  ctx.beginPath();
  ctx.roundRect(172, 548, 80, 48, 20);
  ctx.roundRect(260, 548, 80, 48, 20);
  ctx.fill();

  // Arms
  const armGrad = ctx.createLinearGradient(80, 210, 430, 420);
  armGrad.addColorStop(0, '#38bdf8');
  armGrad.addColorStop(0.5, '#6366f1');
  armGrad.addColorStop(1, '#10b981');
  ctx.fillStyle = armGrad;
  ctx.beginPath();
  ctx.roundRect(96, 224, 68, 178, 32);
  ctx.roundRect(348, 224, 68, 178, 32);
  ctx.fill();

  // Hands
  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.arc(130, 405, 26, 0, Math.PI * 2);
  ctx.arc(382, 405, 26, 0, Math.PI * 2);
  ctx.fill();

  // Armored Torso
  const torsoGrad = ctx.createLinearGradient(150, 195, 360, 420);
  torsoGrad.addColorStop(0, '#1e293b');
  torsoGrad.addColorStop(0.5, '#334155');
  torsoGrad.addColorStop(1, '#0f172a');
  ctx.fillStyle = torsoGrad;
  ctx.beginPath();
  ctx.roundRect(156, 202, 200, 208, 46);
  ctx.fill();

  // Glowing chest reactor emblem
  const core = ctx.createRadialGradient(256, 286, 8, 256, 286, 48);
  core.addColorStop(0, '#67e8f9');
  core.addColorStop(0.55, '#0ea5e9');
  core.addColorStop(1, 'rgba(14,165,233,0)');
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(256, 286, 52, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#e0f2fe';
  ctx.beginPath();
  ctx.arc(256, 286, 18, 0, Math.PI * 2);
  ctx.fill();

  // Helmet / Head with sleek cyber-cat ears
  const headGrad = ctx.createLinearGradient(165, 35, 345, 200);
  headGrad.addColorStop(0, '#38bdf8');
  headGrad.addColorStop(0.6, '#6366f1');
  headGrad.addColorStop(1, '#0ea5e9');
  ctx.fillStyle = headGrad;
  ctx.beginPath();
  ctx.moveTo(192, 92);
  ctx.lineTo(176, 36);
  ctx.lineTo(228, 76);
  ctx.quadraticCurveTo(256, 68, 284, 76);
  ctx.lineTo(336, 36);
  ctx.lineTo(320, 92);
  ctx.quadraticCurveTo(352, 132, 336, 178);
  ctx.quadraticCurveTo(298, 212, 256, 212);
  ctx.quadraticCurveTo(214, 212, 176, 178);
  ctx.quadraticCurveTo(160, 132, 192, 92);
  ctx.closePath();
  ctx.fill();

  // Visor plate
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.roundRect(190, 114, 132, 56, 24);
  ctx.fill();

  // Eyes
  ctx.fillStyle = '#67e8f9';
  ctx.beginPath();
  ctx.ellipse(226, 142, 17, 10, -0.1, 0, Math.PI * 2);
  ctx.ellipse(286, 142, 17, 10, 0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(231, 139, 3.5, 0, Math.PI * 2);
  ctx.arc(291, 139, 3.5, 0, Math.PI * 2);
  ctx.fill();

  return canvas.toDataURL('image/png');
}

export const ImageTo3DView: React.FC = () => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const modelRootRef = useRef<THREE.Group | null>(null);
  const skinnedMeshRef = useRef<THREE.SkinnedMesh | null>(null);
  const bonesRef = useRef<THREE.Bone[]>([]);
  const boneMapRef = useRef<Record<string, THREE.Bone>>({});
  const clipsRef = useRef<THREE.AnimationClip[]>([]);
  const customClipRef = useRef<THREE.AnimationClip | null>(null);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const skeletonHelperRef = useRef<THREE.SkeletonHelper | null>(null);
  const requestRenderRef = useRef<() => void>(() => {});
  const isSoftwareGlRef = useRef(false);
  const imageElRef = useRef<HTMLImageElement | null>(null);
  const promptBlueprintRef = useRef<Prompt3DBlueprint | null>(null);

  const [studioTab, setStudioTab] = useState<StudioTab>('3d');
  const [sourceKind, setSourceKind] = useState<'image' | 'prompt'>('image');
  const [prompt3DText, setPrompt3DText] = useState('');
  const [prompt3DStyle, setPrompt3DStyle] = useState<'realistic' | 'anime' | 'stylized' | 'mecha' | 'lowpoly'>('stylized');
  const [prompt3DLoading, setPrompt3DLoading] = useState(false);
  const [prompt3DTick, setPrompt3DTick] = useState(0);
  const [mode, setMode] = useState<Real3DMode>('balloon');
  const [rigPreset, setRigPreset] = useState<RigPreset>('humanoid');
  const [materialFinish, setMaterialFinish] = useState<MaterialFinish>('figure');
  const [animPreset, setAnimPreset] = useState<AnimPreset>('idle');
  const [animCount, setAnimCount] = useState(6);
  const [showBones, setShowBones] = useState(true);

  // AI Sakuga 3D Animation Generator state (uses same chat GEMINI_API_KEY via server)
  const [aiAnimPrompt, setAiAnimPrompt] = useState('');
  const [aiAnimStyle, setAiAnimStyle] = useState<AiAnimStyle>('sakura');
  const [aiAnimLoading, setAiAnimLoading] = useState(false);
  const [customClipName, setCustomClipName] = useState<string | null>(null);
  const [customClipSummary, setCustomClipSummary] = useState<string | null>(null);
  const [aiAnimNotice, setAiAnimNotice] = useState<string | null>(null);

  // Sakuga 2D Anime Scene Generator state (uses same chat GEMINI_API_KEY via server)
  const [sakugaPrompt, setSakugaPrompt] = useState('');
  const [sakugaStyle, setSakugaStyle] = useState<SakugaStyle>('sakura');
  const [sakugaAspect, setSakugaAspect] = useState<'16:9' | '9:16' | '1:1'>('16:9');
  const [sakugaLoading, setSakugaLoading] = useState(false);
  const [sakugaScene, setSakugaScene] = useState<SakugaSceneSpec>(DEFAULT_SAKUGA_SCENE);
  const [sakugaReplayKey, setSakugaReplayKey] = useState(0);
  const [sakugaError, setSakugaError] = useState<string | null>(null);

  const sakugaHtml = useMemo(() => buildSakugaSceneHtml(sakugaScene), [sakugaScene]);

  const [removeBg, setRemoveBg] = useState(true);
  const [bgTolerance, setBgTolerance] = useState(34);
  const [depthStrength, setDepthStrength] = useState(0.88);
  const [detailStrength, setDetailStrength] = useState(0.62);
  const [roughness, setRoughness] = useState(0.28);
  const [metalness, setMetalness] = useState(0.24);
  const [wireframe, setWireframe] = useState(false);
  const [autoRotate, setAutoRotate] = useState(false);
  const [dockOpen, setDockOpen] = useState(true);

  // Manual bone pose testing
  const [boneNames, setBoneNames] = useState<string[]>([]);
  const [selectedBone, setSelectedBone] = useState('Head');
  const [boneRot, setBoneRot] = useState<[number, number, number]>([0, 0, 0]);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [imageMime, setImageMime] = useState<string>('image/png');
  const [imageReadyTick, setImageReadyTick] = useState(0);
  const [modelName, setModelName] = useState('بطل آلي (تجريبي مع 16 عظمة)');
  const [modelSummary, setModelSummary] = useState(
    'مجسم 3D مغلق 360° مزوّد بهيكل عظمي حقيقي (Skeleton) وأوزان حركة تلقائية وحركات ساكورا/ساكوجا قابلة للتوليد والتصدير إلى Prisma3D وBlender وSFM.'
  );
  const [meshStats, setMeshStats] = useState<ReconstructStats | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  useEffect(() => {
    const sampleUrl = createSampleHeroCharacterUrl();
    if (!sampleUrl) return;
    const img = new Image();
    img.onload = () => {
      imageElRef.current = img;
      setPreviewUrl(sampleUrl);
      setImageReadyTick((t) => t + 1);
    };
    img.src = sampleUrl;
  }, []);

  // Initialize Three.js Studio Viewport
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let isSoftwareGl = false;
    let hasWebGl = false;
    try {
      const probeCanvas = document.createElement('canvas');
      const probeGl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
      if (probeGl) {
        hasWebGl = true;
        const dbg = probeGl.getExtension('WEBGL_debug_renderer_info');
        if (dbg) {
          const rStr = String(probeGl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
          isSoftwareGl = /swiftshader|llvmpipe|software|mesa offscreen|subzero/i.test(rStr);
        }
      }
    } catch {
      hasWebGl = false;
    }
    isSoftwareGlRef.current = isSoftwareGl;

    if (!hasWebGl) {
      setWebglUnavailable(true);
      return;
    }

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0f131b');
    scene.fog = new THREE.Fog('#0f131b', 12, 28);
    sceneRef.current = scene;

    const width = Math.max(container.clientWidth, 300);
    const height = Math.max(container.clientHeight, 320);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 80);
    camera.position.set(2.2, 1.85, 4.3);
    cameraRef.current = camera;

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
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    // 3-point dramatic studio lighting
    const hemi = new THREE.HemisphereLight('#e0f2fe', '#1c1917', 0.85);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#fff7eb', 2.5);
    keyLight.position.set(4.5, 6.8, 5.2);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 20;
      keyLight.shadow.camera.left = -4;
      keyLight.shadow.camera.right = 4;
      keyLight.shadow.camera.top = 4;
      keyLight.shadow.camera.bottom = -4;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#38bdf8', 1.6);
    rimLight.position.set(-4.5, 4.0, -4.8);
    scene.add(rimLight);

    const floorGeo = new THREE.CircleGeometry(14, 64);
    const floorMat = new THREE.MeshStandardMaterial({
      color: '#171c26',
      roughness: 0.86,
      metalness: 0.1,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.006;
    floor.receiveShadow = true;
    scene.add(floor);

    const grid = new THREE.GridHelper(12, 24, '#334155', '#1f2533');
    grid.position.y = 0.001;
    scene.add(grid);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.target.set(0, 1.2, 0);
    controls.minDistance = 1.4;
    controls.maxDistance = 12;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.update();
    controlsRef.current = controls;

    let rafId = 0;
    let disposed = false;
    let pendingDraw = false;

    const drawFrame = () => {
      pendingDraw = false;
      if (disposed) return;
      controls.update();
      renderer.render(scene, camera);
      if (isSoftwareGl) {
        try {
          renderer.getContext().flush();
        } catch {
          // ignore
        }
      }
    };

    const requestRender = () => {
      if (disposed || pendingDraw) return;
      pendingDraw = true;
      rafId = window.requestAnimationFrame(drawFrame);
    };
    requestRenderRef.current = requestRender;

    controls.addEventListener('change', requestRender);

    const resizeObs = new ResizeObserver(() => {
      if (!container || disposed) return;
      const w = Math.max(container.clientWidth, 260);
      const h = Math.max(container.clientHeight, 260);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    resizeObs.observe(container);

    requestRender();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      resizeObs.disconnect();
      controls.removeEventListener('change', requestRender);
      controls.dispose();
      if (mixerRef.current) {
        mixerRef.current.stopAllAction();
        mixerRef.current = null;
      }
      if (skeletonHelperRef.current) {
        scene.remove(skeletonHelperRef.current);
        skeletonHelperRef.current.dispose();
        skeletonHelperRef.current = null;
      }
      if (modelRootRef.current) {
        scene.remove(modelRootRef.current);
        disposeObjectTree(modelRootRef.current);
        modelRootRef.current = null;
      }
      floorGeo.dispose();
      floorMat.dispose();
      grid.geometry.dispose();
      (grid.material as THREE.Material).dispose();
      envRT.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      rendererRef.current = null;
      sceneRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
    };
  }, []);

  // Build / rebuild rigged 3D SkinnedMesh + Skeleton + Animations
  const rebuildModel = useCallback(() => {
    const scene = sceneRef.current;
    const renderer = rendererRef.current;
    const img = imageElRef.current;
    const pBlueprint = promptBlueprintRef.current;
    if (!scene || !renderer) return;
    if (sourceKind === 'image' && !img) return;
    if (sourceKind === 'prompt' && !pBlueprint) return;

    if (mixerRef.current) {
      mixerRef.current.stopAllAction();
      mixerRef.current = null;
    }
    if (skeletonHelperRef.current) {
      scene.remove(skeletonHelperRef.current);
      skeletonHelperRef.current.dispose();
      skeletonHelperRef.current = null;
    }
    if (modelRootRef.current) {
      scene.remove(modelRootRef.current);
      disposeObjectTree(modelRootRef.current);
      modelRootRef.current = null;
    }

    const built =
      sourceKind === 'prompt' && pBlueprint
        ? buildPrompt3DGroup(pBlueprint, {
            rigPreset,
            roughness,
            metalness,
            wireframe,
          })
        : buildRealImage3DGroup(img!, {
            mode,
            rigPreset,
            materialFinish,
            removeBg,
            bgTolerance,
            depthStrength,
            detailStrength,
            roughness,
            metalness,
            wireframe,
            isSoftwareGl: isSoftwareGlRef.current,
            maxAnisotropy: renderer.capabilities.getMaxAnisotropy(),
          });

    scene.add(built.exportRoot);
    modelRootRef.current = built.exportRoot;
    skinnedMeshRef.current = built.skinnedMesh;
    bonesRef.current = built.bones;
    boneMapRef.current = built.boneMap;
    clipsRef.current = [...built.animations];
    customClipRef.current = null;
    setCustomClipName(null);
    setCustomClipSummary(null);
    setAnimCount(built.animations.length);
    setAnimPreset((prev) => (prev === 'custom' ? 'idle' : prev));

    const names = built.bones.map((b) => b.name).filter((n) => n !== 'Root');
    setBoneNames(names);
    if (!names.includes(selectedBone) && names.length > 0) {
      setSelectedBone(names[0]);
    }
    setBoneRot([0, 0, 0]);

    // Visible glowing bone overlay (SkeletonHelper)
    const helper = new THREE.SkeletonHelper(built.skinnedMesh);
    const helperMat = helper.material as THREE.LineBasicMaterial;
    helperMat.depthTest = false;
    helperMat.transparent = true;
    helperMat.opacity = 0.85;
    helper.visible = showBones;
    scene.add(helper);
    skeletonHelperRef.current = helper;

    // AnimationMixer for live skeletal playback
    const mixer = new THREE.AnimationMixer(built.exportRoot);
    mixerRef.current = mixer;

    setMeshStats(built.stats);
    requestRenderRef.current();
  }, [
    bgTolerance,
    depthStrength,
    detailStrength,
    imageReadyTick,
    materialFinish,
    metalness,
    mode,
    prompt3DTick,
    removeBg,
    rigPreset,
    roughness,
    sourceKind,
    wireframe,
  ]);

  useEffect(() => {
    rebuildModel();
  }, [rebuildModel]);

  // Toggle SkeletonHelper visibility without rebuilding mesh
  useEffect(() => {
    if (skeletonHelperRef.current) {
      skeletonHelperRef.current.visible = showBones;
      requestRenderRef.current();
    }
  }, [showBones]);

  // Live animation clip playback loop + optional auto-rotate
  useEffect(() => {
    const mixer = mixerRef.current;
    const controls = controlsRef.current;
    if (controls) {
      controls.autoRotate = autoRotate;
      controls.autoRotateSpeed = 1.6;
    }

    if (mixer) {
      mixer.stopAllAction();
      if (animPreset !== 'none') {
        const targetMap: Record<Exclude<AnimPreset, 'none' | 'custom'>, string> = {
          idle: 'Idle',
          walk: 'Walk',
          wave: 'Wave',
          sakura_dash: 'SakuraDash',
          blade_slash: 'BladeSlash',
          power_up: 'PowerUp',
        };
        const clip =
          animPreset === 'custom'
            ? customClipRef.current
            : clipsRef.current.find((c) => c.name === targetMap[animPreset]);
        if (clip) {
          const action = mixer.clipAction(clip);
          action.reset().play();
        }
      }
    }

    const needsLoop = autoRotate || animPreset !== 'none';
    if (!needsLoop) {
      requestRenderRef.current();
      return;
    }

    let timerId = 0;
    let lastTime = performance.now();
    const stepMs = isSoftwareGlRef.current ? 90 : 28;

    const tick = () => {
      const now = performance.now();
      const dt = Math.min(0.08, (now - lastTime) / 1000);
      lastTime = now;
      if (mixerRef.current && animPreset !== 'none') {
        mixerRef.current.update(dt);
      }
      requestRenderRef.current();
      timerId = window.setTimeout(tick, stepMs);
    };
    timerId = window.setTimeout(tick, stepMs);
    return () => window.clearTimeout(timerId);
  }, [animPreset, autoRotate, customClipName, meshStats]);

  // Manual bone rotation preview (switches off clip so user sees their pose clearly!)
  const handleBoneSlider = (axis: 0 | 1 | 2, degVal: number) => {
    if (animPreset !== 'none') setAnimPreset('none');
    const next: [number, number, number] = [...boneRot];
    next[axis] = degVal;
    setBoneRot(next);

    const bone = boneMapRef.current[selectedBone];
    if (bone) {
      bone.rotation.set(
        THREE.MathUtils.degToRad(next[0]),
        THREE.MathUtils.degToRad(next[1]),
        THREE.MathUtils.degToRad(next[2])
      );
      requestRenderRef.current();
    }
  };

  const handleSelectBone = (name: string) => {
    setSelectedBone(name);
    const b = boneMapRef.current[name];
    if (b) {
      setBoneRot([
        Math.round(THREE.MathUtils.radToDeg(b.rotation.x)),
        Math.round(THREE.MathUtils.radToDeg(b.rotation.y)),
        Math.round(THREE.MathUtils.radToDeg(b.rotation.z)),
      ]);
    }
  };

  const handleResetPose = () => {
    setAnimPreset('none');
    bonesRef.current.forEach((b) => b.rotation.set(0, 0, 0));
    setBoneRot([0, 0, 0]);
    requestRenderRef.current();
  };

  const handleResetCamera = () => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;
    camera.position.set(2.2, 1.85, 4.3);
    controls.target.set(0, 1.2, 0);
    controls.update();
    requestRenderRef.current();
  };

  const handleImageFile = (file: File | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    setExportNotice(null);

    if (!ALLOWED_TYPES.has(file.type.toLowerCase())) {
      setErrorMsg('يرجى اختيار صورة بصيغة JPG أو PNG أو WebP فقط.');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setErrorMsg('حجم الصورة كبير جداً. يرجى اختيار صورة أقل من 10 ميجابايت.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64Part = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
      if (!base64Part) {
        setErrorMsg('تعذّر قراءة الصورة.');
        return;
      }

      const img = new Image();
      img.onload = () => {
        imageElRef.current = img;
        setPreviewUrl(dataUrl);
        setImageBase64(base64Part);
        setImageMime(file.type === 'image/jpg' ? 'image/jpeg' : file.type);
        setModelName(file.name.replace(/\.[^.]+$/, '') || 'نموذج 3D بعظام تحريك');
        setModelSummary(
          'تم تحويل صورتك إلى مجسم 3D مغلق 360° مزوّد بهيكل عظمي وأوزان حركة تلقائية وحركات ساكورا/ساكوجا — جاهز للتصدير إلى Prisma3D وBlender وSFM.'
        );
        setMode('balloon');
        setImageReadyTick((t) => t + 1);
        setExportNotice('تم بناء المجسم 3D + عظام التحريك بنجاح! جرّب حركات الساكورا أو ولّد حركة مخصصة بالذكاء الاصطناعي.');
      };
      img.onerror = () => setErrorMsg('تعذّر تحميل معاينة الصورة.');
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleAutoTuneWithAI = async () => {
    if (!imageBase64) {
      setErrorMsg('ارفع صورة النموذج أولاً ليضبط الذكاء الاصطناعي الخامة ونوع الهيكل المناسب.');
      return;
    }
    setAnalyzing(true);
    setErrorMsg(null);
    setExportNotice(null);
    try {
      const resp = await fetch('/api/ai/image-to-3d', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mimeType: imageMime, data: imageBase64 }),
      });
      const data = (await resp.json()) as Model3DBlueprint & { error?: string };
      if (!resp.ok) throw new Error(data.error || 'تعذّر تحليل الصورة.');

      setModelName(data.objectName || modelName);
      setModelSummary(data.summary || modelSummary);
      setRoughness(Math.max(0.1, Math.min(0.95, data.roughness ?? 0.3)));
      setMetalness(Math.max(0, Math.min(0.9, data.metalness ?? 0.25)));
      setDepthStrength(Math.max(0.45, Math.min(1.25, (data.depthScale ?? 0.65) * 1.3)));

      const cat = (data.category || '').toLowerCase();
      if (/شخص|إنسان|انسان|بطل|شخصي|character|human|hero/.test(cat)) setRigPreset('humanoid');
      else if (/حيوان|وحش|كائن|creature|animal|dragon/.test(cat)) setRigPreset('creature');

      setExportNotice(`تم ضبط الخامة والتجسيم لـ «${data.objectName}» مع عظام التحريك!`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'حدث خطأ أثناء الضبط الذكي.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleGenerateAiAnimation = async (overridePrompt?: string) => {
    const prompt = (overridePrompt ?? aiAnimPrompt).trim();
    if (!prompt) {
      setErrorMsg('اكتب وصف الحركة المطلوبة أولاً أو اختر مثالاً سريعاً.');
      return;
    }
    if (overridePrompt) setAiAnimPrompt(overridePrompt);
    setAiAnimLoading(true);
    setErrorMsg(null);
    setAiAnimNotice(null);

    try {
      const resp = await fetch('/api/ai/generate-animation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          rigPreset,
          style: aiAnimStyle,
          bones: boneNames,
          duration: aiAnimStyle === 'calm' ? 2.4 : 1.7,
        }),
      });
      const data = (await resp.json()) as CustomAnimClipSpec & {
        source?: 'ai' | 'local';
        error?: string;
      };
      if (!resp.ok) throw new Error(data.error || 'تعذّر توليد الحركة.');

      const clip = buildCustomAnimationClip(data, boneMapRef.current);
      if (!clip) {
        throw new Error('لم يُنتج الهيكل الحالي مسارات حركة مطابقة.');
      }

      const prevCustomName = customClipRef.current?.name;
      const baseClips = prevCustomName
        ? clipsRef.current.filter((c) => c.name !== prevCustomName)
        : [...clipsRef.current];
      baseClips.push(clip);
      clipsRef.current = baseClips;
      customClipRef.current = clip;

      setAnimCount(baseClips.length);
      setCustomClipName(data.name || clip.name);
      setCustomClipSummary(data.summary || 'حركة مخصصة مرتبطة بمفتاح الشات.');
      setAnimPreset('custom');
      setAiAnimNotice(
        `تم تشغيل «${data.name || clip.name}» وإضافتها للتصدير ضمن ملف GLB (${data.source === 'ai' ? 'مولّدة بالذكاء الاصطناعي' : 'محرك ساكوجا احتياطي'}).`
      );
      requestRenderRef.current();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذّر توليد الحركة.');
    } finally {
      setAiAnimLoading(false);
    }
  };

  const handleGenerateSakugaScene = async (overridePrompt?: string) => {
    const prompt = (overridePrompt ?? sakugaPrompt).trim();
    if (!prompt) {
      setSakugaError('اكتب وصف مشهد الأنمي أو اختر مثالاً سريعاً.');
      return;
    }
    if (overridePrompt) setSakugaPrompt(overridePrompt);
    setSakugaLoading(true);
    setSakugaError(null);

    try {
      const resp = await fetch('/api/ai/generate-sakuga-scene', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          style: sakugaStyle,
          aspectRatio: sakugaAspect,
        }),
      });
      const data = (await resp.json()) as SakugaSceneSpec & { error?: string };
      if (!resp.ok) throw new Error(data.error || 'تعذّر توليد مشهد الساكورا.');

      setSakugaScene(data);
      setSakugaReplayKey((k) => k + 1);
    } catch (err) {
      setSakugaError(err instanceof Error ? err.message : 'تعذّر توليد مشهد الساكورا.');
    } finally {
      setSakugaLoading(false);
    }
  };

  const handleDownloadSakugaHtml = () => {
    const safeSlug =
      (sakugaScene.title || 'sakuga-scene')
        .replace(/[^\w\u0600-\u06FF-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 32) || 'sakuga-scene';
    triggerDownload(
      new Blob([sakugaHtml], { type: 'text/html;charset=utf-8' }),
      `${safeSlug}.html`
    );
  };

  const getSlug = () =>
    (modelName || 'addcat-rigged-3d')
      .replace(/[^\w\u0600-\u06FF-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'addcat-rigged-3d';

  const handleGeneratePrompt3D = async (overridePrompt?: string) => {
    const prompt = (overridePrompt ?? prompt3DText).trim();
    if (!prompt) {
      setErrorMsg('اكتب وصف أي مجسم ثلاثي الأبعاد تريد صناعته.');
      return;
    }
    if (overridePrompt) setPrompt3DText(overridePrompt);
    setPrompt3DLoading(true);
    setErrorMsg(null);
    setExportNotice(null);

    try {
      const resp = await fetch('/api/ai/generate-3d-mesh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, style: prompt3DStyle }),
      });
      const data = (await resp.json()) as Prompt3DBlueprint & { error?: string };
      if (!resp.ok || !Array.isArray(data.parts) || data.parts.length === 0) {
        throw new Error(data.error || 'تعذّر توليد المجسم ثلاثي الأبعاد.');
      }
      promptBlueprintRef.current = data;
      setModelName(data.name || prompt.slice(0, 32));
      setModelSummary(data.summary || 'مجسم ثلاثي الأبعاد متعدد الأجزاء جاهز للتحريك والتصدير.');
      setRigPreset(data.rigHint || 'prop');
      setSourceKind('prompt');
      setPrompt3DTick((t) => t + 1);
      setExportNotice(
        `تم بناء «${data.name}» (${data.parts.length} جزء 3D + هيكل عظمي) — جاهز للتحميل إلى Blender وSFM وUnity وUnreal وMaya!`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذّر توليد المجسم 3D.');
    } finally {
      setPrompt3DLoading(false);
    }
  };

  type UniversalExportFormat = 'glb' | 'gltf' | 'smd' | 'usdz' | 'obj' | 'ply' | 'stl' | 'zip';

  const handleExport = async (format: UniversalExportFormat) => {
    const root = modelRootRef.current;
    const skinned = skinnedMeshRef.current;
    if (!root || !skinned) return;

    setExporting(format);
    setErrorMsg(null);
    setExportNotice(null);
    const slug = getSlug();
    const asciiSlug = slug.replace(/[^\w-]+/g, '_') || 'addcat_model';

    // Always export in clean rest/bind pose for reference formats
    const prevAnim = animPreset;
    if (format !== 'glb' && format !== 'gltf' && mixerRef.current) {
      mixerRef.current.stopAllAction();
      bonesRef.current.forEach((b) => b.rotation.set(0, 0, 0));
      root.updateMatrixWorld(true);
    }

    const parseGltfAsync = (binary: boolean) =>
      new Promise<ArrayBuffer | Record<string, unknown>>((resolve, reject) => {
        const exporter = new GLTFExporter();
        exporter.parse(
          root,
          (result) => resolve(result as ArrayBuffer | Record<string, unknown>),
          (err) => reject(err),
          { binary, animations: clipsRef.current }
        );
      });

    try {
      if (format === 'glb') {
        const result = await parseGltfAsync(true);
        if (result instanceof ArrayBuffer) {
          triggerDownload(new Blob([result], { type: 'model/gltf-binary' }), `${slug}-rigged.glb`);
          setExportNotice(
            `تم تصدير GLB بالكامل (المجسم + العظام + الأوزان + ${clipsRef.current.length} أنيميشن) — يعمل في Blender وPrisma3D وUnity وUnreal وGodot وMixamo!`
          );
        }
        return;
      }

      if (format === 'gltf') {
        const result = await parseGltfAsync(false);
        triggerDownload(
          new Blob([JSON.stringify(result, null, 2)], { type: 'model/gltf+json' }),
          `${slug}-rigged.gltf`
        );
        setExportNotice('تم تصدير GLTF العالمي بنجاح مع العظام والأنيميشن.');
        return;
      }

      if (format === 'smd') {
        const smdContent = exportToValveSMD(skinned, bonesRef.current);
        triggerDownload(new Blob([smdContent], { type: 'text/plain;charset=utf-8' }), `${asciiSlug}.smd`);
        window.setTimeout(() => {
          triggerDownload(
            new Blob([buildValveQCScript(asciiSlug)], { type: 'text/plain;charset=utf-8' }),
            `${asciiSlug}.qc`
          );
        }, 250);
        setExportNotice(
          'تم تصدير ملفات Valve SFM (.smd + .qc) مع العظام وأوزان التحريك — جاهزة لـ Blender Source Tools وCrowbar!'
        );
        return;
      }

      if (format === 'usdz') {
        const exporter = new USDZExporter();
        const bytes = await exporter.parseAsync(root, { animations: clipsRef.current });
        triggerDownload(new Blob([bytes], { type: 'model/vnd.usdz+zip' }), `${asciiSlug}.usdz`);
        setExportNotice('تم تصدير USDZ بنجاح (متوافق مع Blender 4+ وUnreal وHoudini وApple AR).');
        return;
      }

      if (format === 'obj') {
        const exporter = new OBJExporter();
        const objText = exporter.parse(root);
        triggerDownload(new Blob([objText], { type: 'text/plain;charset=utf-8' }), `${slug}.obj`);
        setExportNotice('تم تصدير OBJ العالمي (متوافق مع Maya و3ds Max وCinema4D وZBrush وPrisma3D).');
        return;
      }

      if (format === 'ply') {
        const exporter = new PLYExporter();
        const plyBuf = await new Promise<ArrayBuffer>((resolve) => {
          exporter.parse(root, (res) => resolve(res), { binary: true });
        });
        triggerDownload(new Blob([plyBuf], { type: 'application/octet-stream' }), `${asciiSlug}.ply`);
        setExportNotice('تم تصدير PLY بنجاح (متوافق مع Blender وMeshLab وبرامج النحت).');
        return;
      }

      if (format === 'stl') {
        const exporter = new STLExporter();
        const buffer = exporter.parse(root, { binary: true });
        triggerDownload(new Blob([buffer], { type: 'application/octet-stream' }), `${slug}.stl`);
        setExportNotice('تم تصدير STL مغلق جاهز للطباعة ثلاثية الأبعاد.');
        return;
      }

      if (format === 'zip') {
        const zip = new JSZip();
        const glbBuf = (await parseGltfAsync(true)) as ArrayBuffer;
        const objText = new OBJExporter().parse(root);
        const smdContent = exportToValveSMD(skinned, bonesRef.current);
        const qcContent = buildValveQCScript(asciiSlug);
        const blenderPy = buildBlenderImportScript(asciiSlug);
        zip.file(`${asciiSlug}-rigged.glb`, glbBuf);
        zip.file(`${asciiSlug}.obj`, objText);
        zip.file(`${asciiSlug}.smd`, smdContent);
        zip.file(`${asciiSlug}.qc`, qcContent);
        zip.file('import_to_blender.py', blenderPy);
        zip.file(
          'README.txt',
          `Add Cat AI — Universal 3D Pack\n` +
            `1) ${asciiSlug}-rigged.glb  -> Blender, Prisma3D, Unity, Unreal, Godot, Mixamo\n` +
            `2) ${asciiSlug}.smd + .qc   -> Source Filmmaker (SFM), Crowbar, Garry's Mod\n` +
            `3) ${asciiSlug}.obj         -> Maya, 3ds Max, Cinema4D, ZBrush\n` +
            `4) import_to_blender.py     -> Auto-imports GLB into Blender & exports universal FBX with animations!\n`
        );
        const blob = await zip.generateAsync({ type: 'blob' });
        triggerDownload(blob, `${asciiSlug}-universal-3d-pack.zip`);
        setExportNotice(
          'تم تحميل الحزمة الشاملة (.zip): GLB + OBJ + SMD/QC (SFM) + سكربت Blender التلقائي لتحويل FBX!'
        );
      }
    } catch {
      setErrorMsg(`تعذّر تصدير ${format.toUpperCase()}.`);
    } finally {
      setExporting(null);
      if (format !== 'glb' && format !== 'gltf' && prevAnim !== 'none') {
        setAnimPreset(prevAnim);
      }
    }
  };

  return (
    <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-5 space-y-4 animate-card-reveal">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400 font-medium">
            <Bone className="w-4 h-4" />
            <span>استوديو الأنيميشن الموحّد — مرتبط مباشرة بمفتاح الشات</span>
          </div>
          <h1 className="text-2xl font-display font-bold text-zinc-900 dark:text-white">
            صانع الأنيميشن والنماذج 3D
          </h1>
          <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400">
            ولّد حركات ساكوجا 3D على هيكل عظمي حقيقي أو أنشئ مشاهد أنمي ساكورا 60fps جاهزة للتحميل مباشرة بنفس مفتاح الشات.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => {
              handleImageFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              handleImageFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          {studioTab === '3d' && (
            <>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:opacity-90 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>رفع صورة شخصية / نموذج</span>
              </button>
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium border border-zinc-200 dark:border-[#2A2A30] bg-white dark:bg-[#16161A] text-zinc-800 dark:text-zinc-200 cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>تصوير</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Unified Studio Mode Switcher */}
      <div className="inline-flex items-center gap-1 p-1 rounded-xl border border-zinc-200 dark:border-[#2A2A30] bg-zinc-100/80 dark:bg-[#141418]">
        <button
          type="button"
          onClick={() => setStudioTab('3d')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
            studioTab === '3d'
              ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
              : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
          }`}
        >
          <Bone className="w-3.5 h-3.5" />
          <span>أنيميشن 3D + عظام</span>
        </button>
        <button
          type="button"
          onClick={() => setStudioTab('sakuga2d')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
            studioTab === 'sakuga2d'
              ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
              : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
          }`}
        >
          <Film className="w-3.5 h-3.5" />
          <span>مشهد ساكورا 2D (أنمي)</span>
        </button>
      </div>

      {/* Tab 1: 3D Rigged Animation Studio (kept mounted so WebGL state stays live) */}
      <div className={studioTab === '3d' ? 'space-y-4' : 'hidden'}>
        {errorMsg && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
        {exportNotice && (
          <div className="rounded-xl border border-zinc-300 dark:border-[#32323A] bg-zinc-100 dark:bg-[#17171C] px-4 py-2.5 text-xs text-zinc-800 dark:text-zinc-200">
            {exportNotice}
          </div>
        )}

        {/* Main Studio Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left / Center 3D Viewport */}
          <div className="lg:col-span-8 space-y-3">
            {/* Source Switch + Universal Prompt-to-3D Creator Bar */}
            <div className="rounded-2xl border border-zinc-200 dark:border-[#26262E] bg-white dark:bg-[#121216] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-[#1A1A22] border border-zinc-200 dark:border-[#282832]">
                  <button
                    type="button"
                    onClick={() => setSourceKind('image')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      sourceKind === 'image'
                        ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                        : 'text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    من صورة (Photo → 3D)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSourceKind('prompt')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      sourceKind === 'prompt'
                        ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                        : 'text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    من نص (أي مجسم 3D)
                  </button>
                </div>

                <div className="flex items-center gap-1 flex-wrap">
                  {(
                    [
                      ['stylized', 'فني'],
                      ['anime', 'أنمي'],
                      ['mecha', 'ميكا'],
                      ['realistic', 'واقعي'],
                      ['lowpoly', 'لو بولي'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setPrompt3DStyle(id)}
                      className={`px-2 py-1 rounded-lg text-[11px] border cursor-pointer ${
                        prompt3DStyle === id
                          ? 'border-zinc-900 dark:border-zinc-100 bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                          : 'border-zinc-200 dark:border-[#2A2A32] text-zinc-500'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={prompt3DText}
                  onChange={(e) => setPrompt3DText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !prompt3DLoading) void handleGeneratePrompt3D();
                  }}
                  placeholder="اكتب أي شيء تريد تحويله لـ 3D: سيف كاتانا، سيارة رياضية، روبوت، شجرة ساكورا، بيت..."
                  className="flex-1 px-3.5 py-2.5 rounded-xl text-xs bg-zinc-50 dark:bg-[#191920] border border-zinc-200 dark:border-[#2A2A34] text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-500"
                />
                <button
                  type="button"
                  disabled={prompt3DLoading}
                  onClick={() => void handleGeneratePrompt3D()}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:opacity-90 disabled:opacity-50 cursor-pointer shrink-0"
                >
                  {prompt3DLoading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>جارٍ البناء 3D...</span>
                    </>
                  ) : (
                    <>
                      <Cuboid className="w-3.5 h-3.5" />
                      <span>صناعة المجسم 3D</span>
                    </>
                  )}
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {['سيف كاتانا ياباني', 'سيارة رياضية حمراء', 'شجرة ساكورا يابانية', 'روبوت مقاتل بأجنحة'].map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    disabled={prompt3DLoading}
                    onClick={() => void handleGeneratePrompt3D(ex)}
                    className="px-2.5 py-1 rounded-lg text-[11px] border border-zinc-200 dark:border-[#26262E] bg-zinc-50 dark:bg-[#17171D] text-zinc-600 dark:text-zinc-300 hover:border-zinc-400 dark:hover:border-zinc-500 cursor-pointer disabled:opacity-50"
                  >
                    {ex}
                  </button>
                ))}
              </div>
            </div>
            {/* Isolated WebGL canvas — with friendly fallback when WebGL is disabled */}
            <div className="relative rounded-2xl overflow-hidden border border-zinc-200 dark:border-[#242834] bg-[#0f131b] h-[420px] sm:h-[490px]">
              {webglUnavailable ? (
                <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center space-y-2 text-zinc-300">
                  <div className="text-sm font-semibold text-white">
                    المعاينة ثلاثية الأبعاد (WebGL) غير مفعّلة في هذا المتصفح
                  </div>
                  <p className="text-xs text-zinc-400 max-w-md leading-relaxed">
                    لا مشكلة! ما زال بإمكانك رفع أي صورة وتوليد المجسم الكامل مع عظام التحريك وتصديره بصيغ GLB وSMD+QC وOBJ وSTL، أو فتح تبويب «مشهد ساكورا 2D» للمعاينة الحية فوراً.
                  </p>
                </div>
              ) : (
                <div ref={mountRef} className="w-full h-full" />
              )}
            </div>

            {/* AI Sakuga 3D Choreography Generator Bar */}
            <div className="rounded-2xl border border-zinc-200 dark:border-[#26262E] bg-white dark:bg-[#121216] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-white">
                  <Wand2 className="w-4 h-4 text-zinc-600 dark:text-zinc-300" />
                  <span>مولّد حركات ساكوجا بالذكاء الاصطناعي (مرتبط بمفتاح الشات)</span>
                </div>
                <div className="flex items-center gap-1">
                  {(
                    [
                      ['sakura', 'ساكورا'],
                      ['sakuga', 'ساكوجا'],
                      ['dramatic', 'درامي'],
                      ['calm', 'هادئ'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setAiAnimStyle(id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium cursor-pointer border transition-colors ${
                        aiAnimStyle === id
                          ? 'border-zinc-900 dark:border-zinc-100 bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                          : 'border-zinc-200 dark:border-[#2A2A32] text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={aiAnimPrompt}
                  onChange={(e) => setAiAnimPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !aiAnimLoading) void handleGenerateAiAnimation();
                  }}
                  placeholder="مثال: ضربة سيف ساكورا سريعة مع قفزة والتفاف..."
                  className="flex-1 px-3.5 py-2.5 rounded-xl text-xs bg-zinc-50 dark:bg-[#191920] border border-zinc-200 dark:border-[#2A2A34] text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-500"
                />
                <button
                  type="button"
                  disabled={aiAnimLoading}
                  onClick={() => void handleGenerateAiAnimation()}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:opacity-90 disabled:opacity-50 cursor-pointer shrink-0"
                >
                  {aiAnimLoading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>جارٍ التوليد...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>توليد الحركة</span>
                    </>
                  )}
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {AI_ANIM_EXAMPLES.map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    disabled={aiAnimLoading}
                    onClick={() => void handleGenerateAiAnimation(ex)}
                    className="px-2.5 py-1 rounded-lg text-[11px] border border-zinc-200 dark:border-[#26262E] bg-zinc-50 dark:bg-[#17171D] text-zinc-600 dark:text-zinc-300 hover:border-zinc-400 dark:hover:border-zinc-500 cursor-pointer disabled:opacity-50"
                  >
                    {ex}
                  </button>
                ))}
              </div>

              {(aiAnimNotice || customClipSummary) && (
                <div className="rounded-xl bg-zinc-50 dark:bg-[#17171D] border border-zinc-200 dark:border-[#26262E] px-3 py-2 text-[11px] text-zinc-700 dark:text-zinc-300 space-y-0.5">
                  {aiAnimNotice && <div className="font-semibold text-zinc-900 dark:text-white">{aiAnimNotice}</div>}
                  {customClipSummary && <div className="text-zinc-500 dark:text-zinc-400">{customClipSummary}</div>}
                </div>
              )}
            </div>

            {/* Single Collapsible Bottom Control Dock */}
            <div className="rounded-2xl border border-zinc-200 dark:border-[#26262E] bg-white dark:bg-[#121216] overflow-hidden">
              {/* Top Toolbar: Shape Mode + Quick Toggles */}
              <div className="px-4 py-2.5 border-b border-zinc-200 dark:border-[#222226] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setMode('balloon')}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                      mode === 'balloon'
                        ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                        : 'bg-zinc-100 dark:bg-[#191920] text-zinc-700 dark:text-zinc-300'
                    }`}
                  >
                    <Cuboid className="w-3.5 h-3.5" />
                    <span>مجسم 360°</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('relief')}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                      mode === 'relief'
                        ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                        : 'bg-zinc-100 dark:bg-[#191920] text-zinc-700 dark:text-zinc-300'
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>نحت بارز</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('extrude')}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                      mode === 'extrude'
                        ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                        : 'bg-zinc-100 dark:bg-[#191920] text-zinc-700 dark:text-zinc-300'
                    }`}
                  >
                    <Box className="w-3.5 h-3.5" />
                    <span>سميك</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowBones((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer border ${
                      showBones
                        ? 'border-zinc-900 dark:border-zinc-100 bg-zinc-900/10 dark:bg-zinc-100/10 text-zinc-900 dark:text-white'
                        : 'border-zinc-200 dark:border-[#2A2A32] text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    <Bone className="w-3.5 h-3.5" />
                    <span>العظام</span>
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setWireframe((v) => !v)}
                    title="شبكة المضلعات"
                    className={`p-1.5 rounded-lg text-xs border cursor-pointer ${
                      wireframe
                        ? 'border-zinc-900 dark:border-zinc-100 bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                        : 'border-zinc-200 dark:border-[#2A2A32] text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    <Grid className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setAutoRotate((v) => !v)}
                    title="دوران الكاميرا"
                    className="p-1.5 rounded-lg text-xs border border-zinc-200 dark:border-[#2A2A32] text-zinc-600 dark:text-zinc-400 cursor-pointer"
                  >
                    {autoRotate ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={handleResetCamera}
                    title="إعادة ضبط الكاميرا"
                    className="p-1.5 rounded-lg text-xs border border-zinc-200 dark:border-[#2A2A32] text-zinc-600 dark:text-zinc-400 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDockOpen((v) => !v)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border border-zinc-200 dark:border-[#2A2A32] text-zinc-600 dark:text-zinc-300 cursor-pointer"
                  >
                    <span>{dockOpen ? 'إخفاء' : 'التحكم'}</span>
                    {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              {dockOpen && (
                <div className="p-4 space-y-4">
                  {/* Animation Playback Row */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-zinc-500 ml-1">اختبار الحركة:</span>
                      {(
                        [
                          ['none', 'ثابت'],
                          ['idle', 'تنفّس'],
                          ['walk', 'مشي'],
                          ['wave', 'تحية'],
                          ['sakura_dash', 'اندفاع ساكورا'],
                          ['blade_slash', 'ضربة سيف'],
                          ['power_up', 'شحن طاقة'],
                        ] as const
                      ).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setAnimPreset(id)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer border transition-colors ${
                            animPreset === id
                              ? 'border-zinc-900 dark:border-zinc-100 bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                              : 'border-zinc-200 dark:border-[#282832] text-zinc-600 dark:text-zinc-400 hover:border-zinc-400 dark:hover:border-zinc-500'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                      {customClipName && (
                        <button
                          type="button"
                          onClick={() => setAnimPreset('custom')}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer border transition-colors ${
                            animPreset === 'custom'
                              ? 'border-rose-400/70 bg-rose-500/15 text-rose-700 dark:text-rose-200'
                              : 'border-zinc-300 dark:border-[#3A3A44] text-zinc-700 dark:text-zinc-200'
                          }`}
                        >
                          <Sparkles className="w-3 h-3" />
                          <span>{customClipName}</span>
                        </button>
                      )}
                    </div>

                    {/* Material Finish Preset */}
                    <div className="flex items-center gap-1 flex-wrap shrink-0">
                      {(
                        [
                          ['figure', 'مجسم لامع'],
                          ['original', 'أصلي PBR'],
                          ['metal', 'معدني'],
                          ['clay', 'طين نحت'],
                        ] as const
                      ).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setMaterialFinish(id)}
                          className={`px-2 py-1 rounded-lg text-[11px] font-medium cursor-pointer ${
                            materialFinish === id
                              ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                              : 'bg-zinc-100 dark:bg-[#1A1A22] text-zinc-600 dark:text-zinc-400'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Sculpt Sliders */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                    <label className="space-y-1">
                      <div className="flex justify-between text-zinc-500">
                        <span>عمق التجسيم</span>
                        <span className="font-mono tabular-nums">{depthStrength.toFixed(2)}</span>
                      </div>
                      <input
                        type="range"
                        min={0.2}
                        max={1.4}
                        step={0.05}
                        value={depthStrength}
                        onChange={(e) => setDepthStrength(Number(e.target.value))}
                        className="w-full accent-zinc-900 dark:accent-zinc-100 cursor-pointer"
                      />
                    </label>

                    <label className="space-y-1">
                      <div className="flex justify-between text-zinc-500">
                        <span>تفاصيل النحت</span>
                        <span className="font-mono tabular-nums">{detailStrength.toFixed(2)}</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={detailStrength}
                        onChange={(e) => setDetailStrength(Number(e.target.value))}
                        className="w-full accent-zinc-900 dark:accent-zinc-100 cursor-pointer"
                      />
                    </label>

                    <label className="space-y-1">
                      <div className="flex justify-between text-zinc-500">
                        <span>الخشونة</span>
                        <span className="font-mono tabular-nums">{roughness.toFixed(2)}</span>
                      </div>
                      <input
                        type="range"
                        min={0.08}
                        max={1}
                        step={0.04}
                        value={roughness}
                        onChange={(e) => setRoughness(Number(e.target.value))}
                        className="w-full accent-zinc-900 dark:accent-zinc-100 cursor-pointer"
                      />
                    </label>

                    <label className="space-y-1">
                      <div className="flex justify-between text-zinc-500">
                        <span>المعدنية</span>
                        <span className="font-mono tabular-nums">{metalness.toFixed(2)}</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={0.9}
                        step={0.04}
                        value={metalness}
                        onChange={(e) => setMetalness(Number(e.target.value))}
                        className="w-full accent-zinc-900 dark:accent-zinc-100 cursor-pointer"
                      />
                    </label>
                  </div>

                  {/* Universal Multi-Program Export Bar */}
                  <div className="pt-3 border-t border-zinc-200 dark:border-[#222226] space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-zinc-500">
                      <span>
                        {meshStats
                          ? `${meshStats.triangles.toLocaleString('en-US')} مثلث · ${meshStats.bonesCount} عظمة تحريك · ${animCount} أنيميشن`
                          : 'جاهز للبناء'}
                      </span>
                      <span className="text-zinc-600 dark:text-zinc-400">
                        Blender · SFM · Prisma3D · Unity · Unreal · Maya · Godot
                      </span>
                    </div>

                    <button
                      type="button"
                      disabled={Boolean(exporting)}
                      onClick={() => void handleExport('zip')}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-zinc-900 dark:bg-zinc-100 hover:opacity-90 text-white dark:text-zinc-950 disabled:opacity-50 cursor-pointer"
                    >
                      <Package className="w-4 h-4 shrink-0" />
                      <span>
                        {exporting === 'zip'
                          ? 'جارٍ تجميع الحزمة...'
                          : 'تحميل الحزمة الشاملة (.zip): GLB + OBJ + SFM (SMD/QC) + سكربت Blender/FBX'}
                      </span>
                    </button>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {(
                        [
                          ['glb', 'GLB (Blender/Prisma)'],
                          ['gltf', 'GLTF (Unity/Godot)'],
                          ['smd', 'SMD + QC (SFM)'],
                          ['usdz', 'USDZ (AR/Unreal)'],
                          ['obj', 'OBJ (Maya/C4D)'],
                          ['ply', 'PLY (MeshLab)'],
                          ['stl', 'STL (طباعة 3D)'],
                        ] as const
                      ).map(([fmt, label]) => (
                        <button
                          key={fmt}
                          type="button"
                          disabled={Boolean(exporting)}
                          onClick={() => void handleExport(fmt)}
                          className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl text-[11px] font-semibold border border-zinc-300 dark:border-[#32323B] bg-white dark:bg-[#16161C] text-zinc-800 dark:text-zinc-200 hover:border-zinc-500 disabled:opacity-50 cursor-pointer"
                        >
                          <Download className="w-3 h-3 shrink-0" />
                          <span>{exporting === fmt ? 'جارٍ...' : label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right Side: Source Image + Rig Type + Manual Bone Pose Control */}
          <div className="lg:col-span-4 space-y-4">
            {/* Rig Skeleton Selector */}
            <div className="rounded-2xl border border-zinc-200 dark:border-[#26262E] bg-white dark:bg-[#121216] p-4 space-y-3">
              <div className="flex items-center gap-2">
                <PersonStanding className="w-4 h-4 text-zinc-700 dark:text-zinc-300" />
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-white">
                  نظام عظام التحريك (Auto-Rig)
                </h2>
              </div>

              <div className="grid grid-cols-3 gap-1.5 text-xs">
                {(
                  [
                    ['humanoid', 'شخصية', '16 عظمة'],
                    ['creature', 'كائن', '9 عظام'],
                    ['prop', 'عنصر مرن', '5 عظام'],
                  ] as const
                ).map(([id, label, count]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setRigPreset(id)}
                    className={`p-2 rounded-xl border text-center cursor-pointer transition-colors ${
                      rigPreset === id
                        ? 'border-zinc-900 dark:border-zinc-100 bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                        : 'border-zinc-200 dark:border-[#26262E] text-zinc-500'
                    }`}
                  >
                    <div className="font-semibold text-[11px]">{label}</div>
                    <div className="text-[10px] font-mono opacity-80">{count}</div>
                  </button>
                ))}
              </div>

              {/* Manual Bone Rotation Tester */}
              <div className="p-3 rounded-xl bg-zinc-50 dark:bg-[#16161C] border border-zinc-200 dark:border-[#26262E] space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-zinc-800 dark:text-zinc-200">
                    اختبار تحريك عظمة يدوياً:
                  </span>
                  <button
                    type="button"
                    onClick={handleResetPose}
                    className="text-[11px] text-zinc-600 dark:text-zinc-300 hover:underline cursor-pointer"
                  >
                    تصفير الوضع
                  </button>
                </div>
                <select
                  value={selectedBone}
                  onChange={(e) => handleSelectBone(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-white dark:bg-[#101016] border border-zinc-200 dark:border-[#2B2B34] text-zinc-900 dark:text-zinc-100"
                >
                  {boneNames.map((n) => (
                    <option key={n} value={n}>
                      {BONE_LABELS[n] || n}
                    </option>
                  ))}
                </select>

                {(['X (انحناء)', 'Y (التفاف)', 'Z (ميلان)'] as const).map((label, idx) => (
                  <label key={label} className="block space-y-0.5">
                    <div className="flex justify-between text-[11px] text-zinc-500">
                      <span>{label}</span>
                      <span className="font-mono tabular-nums">{boneRot[idx as 0 | 1 | 2]}°</span>
                    </div>
                    <input
                      type="range"
                      min={-75}
                      max={75}
                      step={1}
                      value={boneRot[idx as 0 | 1 | 2]}
                      onChange={(e) => handleBoneSlider(idx as 0 | 1 | 2, Number(e.target.value))}
                      className="w-full accent-zinc-900 dark:accent-zinc-100 cursor-pointer"
                    />
                  </label>
                ))}
              </div>
            </div>

            {/* Source Image & Background Cutout */}
            <div className="rounded-2xl border border-zinc-200 dark:border-[#26262E] bg-white dark:bg-[#121216] p-4 space-y-3">
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-white">
                الصورة المصدر
              </h2>

              {previewUrl && (
                <div className="rounded-xl overflow-hidden border border-zinc-200 dark:border-[#272730] bg-[repeating-conic-gradient(#1f2430_0%_25%,#161a24_0%_50%)] bg-[length:16px_16px] aspect-square max-h-48 w-full flex items-center justify-center p-2">
                  <img
                    src={previewUrl}
                    alt="معاينة الصورة المرفوعة"
                    className="max-h-full max-w-full object-contain"
                  />
                </div>
              )}

              <div className="p-3 rounded-xl bg-zinc-50 dark:bg-[#16161C] border border-zinc-200 dark:border-[#26262E] space-y-2 text-xs">
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span className="inline-flex items-center gap-1.5 font-medium text-zinc-900 dark:text-zinc-100">
                    <Scissors className="w-3.5 h-3.5 text-zinc-600 dark:text-zinc-400" />
                    <span>عزل الخلفية تلقائياً</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={removeBg}
                    onChange={(e) => setRemoveBg(e.target.checked)}
                    className="w-4 h-4 accent-zinc-900 dark:accent-zinc-100 cursor-pointer"
                  />
                </label>

                {removeBg && !meshStats?.hasAlpha && (
                  <label className="block space-y-1">
                    <div className="flex justify-between text-[11px] text-zinc-500">
                      <span>حساسية العزل</span>
                      <span className="font-mono tabular-nums">{bgTolerance}</span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={92}
                      step={2}
                      value={bgTolerance}
                      onChange={(e) => setBgTolerance(Number(e.target.value))}
                      className="w-full accent-zinc-900 dark:accent-zinc-100 cursor-pointer"
                    />
                  </label>
                )}
              </div>

              <button
                type="button"
                disabled={!imageBase64 || analyzing}
                onClick={() => void handleAutoTuneWithAI()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-zinc-900 dark:bg-zinc-100 hover:opacity-90 text-white dark:text-zinc-950 disabled:opacity-45 cursor-pointer"
              >
                {analyzing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>جارٍ ضبط الخامة والهيكل...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>ضبط ذكي للخامة والهيكل</span>
                  </>
                )}
              </button>
            </div>

            <div className="rounded-2xl border border-zinc-200 dark:border-[#26262E] bg-white dark:bg-[#121216] p-4 space-y-1.5 text-xs">
              <h2 className="font-semibold text-zinc-900 dark:text-white truncate">{modelName}</h2>
              <p className="leading-relaxed text-zinc-500 dark:text-zinc-400">{modelSummary}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Tab 2: 2D Sakuga / Sakura Anime Scene Director */}
      {studioTab === 'sakuga2d' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Preview Canvas */}
          <div className="lg:col-span-8 space-y-3">
            <div className="rounded-2xl border border-zinc-200 dark:border-[#26262E] bg-[#120F17] p-3 flex items-center justify-center">
              <div
                className={`relative w-full overflow-hidden rounded-xl border border-white/10 ${
                  sakugaScene.aspectRatio === '9:16'
                    ? 'max-w-[340px] aspect-[9/16]'
                    : sakugaScene.aspectRatio === '1:1'
                      ? 'max-w-[500px] aspect-square'
                      : 'aspect-video'
                }`}
              >
                <iframe
                  key={sakugaReplayKey}
                  title={sakugaScene.title}
                  sandbox="allow-scripts"
                  srcDoc={sakugaHtml}
                  className="w-full h-full border-0 block"
                />
              </div>
            </div>

            {/* Scene Actions */}
            <div className="rounded-2xl border border-zinc-200 dark:border-[#26262E] bg-white dark:bg-[#121216] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5 min-w-0">
                <div className="text-sm font-bold text-zinc-900 dark:text-white truncate">
                  {sakugaScene.title}
                </div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                  {sakugaScene.caption}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setSakugaReplayKey((k) => k + 1)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border border-zinc-300 dark:border-[#32323B] text-zinc-800 dark:text-zinc-200 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>إعادة التشغيل</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadSakugaHtml}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:opacity-90 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تحميل HTML</span>
                </button>
              </div>
            </div>
          </div>

          {/* Director Controls */}
          <div className="lg:col-span-4 space-y-4">
            <div className="rounded-2xl border border-zinc-200 dark:border-[#26262E] bg-white dark:bg-[#121216] p-4 space-y-3">
              <div className="space-y-0.5">
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-white">
                  مخرج مشاهد ساكورا (60fps)
                </h2>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  يستخدم نفس مفتاح الشات لتوجيه الألوان، البتلات، الإيقاع، ولحظات الضربة.
                </p>
              </div>

              {sakugaError && (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-700 dark:text-rose-300 flex items-center gap-2">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{sakugaError}</span>
                </div>
              )}

              <textarea
                rows={3}
                value={sakugaPrompt}
                onChange={(e) => setSakugaPrompt(e.target.value)}
                placeholder="صف مشهد الأنمي المطلوب... مثال: ساموراي يقف تحت شجرة كرز في منتصف الليل وتهطل البتلات حوله"
                className="w-full px-3 py-2.5 rounded-xl text-xs bg-zinc-50 dark:bg-[#191920] border border-zinc-200 dark:border-[#2A2A34] text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-500 resize-none"
              />

              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-zinc-500">الأسلوب البصري</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      ['sakura', 'ساكورا يابانية'],
                      ['samurai', 'ساموراي'],
                      ['sunset_anime', 'غروب أنمي'],
                      ['midnight_sakuga', 'منتصف الليل ساكوجا'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setSakugaStyle(id)}
                      className={`px-2.5 py-2 rounded-xl text-[11px] font-medium border cursor-pointer transition-colors ${
                        sakugaStyle === id
                          ? 'border-zinc-900 dark:border-zinc-100 bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                          : 'border-zinc-200 dark:border-[#26262E] text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-zinc-500">الأبعاد</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      ['16:9', '16:9 عرضي'],
                      ['9:16', '9:16 ريلز'],
                      ['1:1', '1:1 مربع'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setSakugaAspect(id)}
                      className={`px-2 py-1.5 rounded-lg text-[11px] font-mono border cursor-pointer ${
                        sakugaAspect === id
                          ? 'border-zinc-900 dark:border-zinc-100 bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                          : 'border-zinc-200 dark:border-[#26262E] text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                disabled={sakugaLoading}
                onClick={() => void handleGenerateSakugaScene()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {sakugaLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>جارٍ إخراج مشهد الساكورا...</span>
                  </>
                ) : (
                  <>
                    <Film className="w-4 h-4" />
                    <span>توليد مشهد ساكورا</span>
                  </>
                )}
              </button>

              <div className="space-y-1.5 pt-2 border-t border-zinc-200 dark:border-[#222226]">
                <div className="text-[11px] text-zinc-500">أمثلة سريعة:</div>
                <div className="space-y-1">
                  {SAKUGA_EXAMPLES.map((ex) => (
                    <button
                      key={ex}
                      type="button"
                      disabled={sakugaLoading}
                      onClick={() => void handleGenerateSakugaScene(ex)}
                      className="w-full text-right px-2.5 py-1.5 rounded-lg text-[11px] border border-zinc-200 dark:border-[#26262E] bg-zinc-50 dark:bg-[#17171D] text-zinc-700 dark:text-zinc-300 hover:border-zinc-400 dark:hover:border-zinc-500 cursor-pointer disabled:opacity-50"
                    >
                      {ex}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Story Beats + Palette */}
            <div className="rounded-2xl border border-zinc-200 dark:border-[#26262E] bg-white dark:bg-[#121216] p-4 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-zinc-900 dark:text-white">مراحل المشهد</span>
                <span className="text-[11px] text-zinc-500">
                  {sakugaScene.source === 'ai' ? 'إخراج AI' : 'قالب ساكورا'}
                </span>
              </div>
              <ol className="space-y-1.5 text-zinc-600 dark:text-zinc-300">
                {sakugaScene.beats.map((b, i) => (
                  <li key={`${i}-${b}`} className="flex items-start gap-2">
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-[#1E1E26] text-zinc-500 shrink-0">
                      0{i + 1}
                    </span>
                    <span className="leading-relaxed">{b}</span>
                  </li>
                ))}
              </ol>

              <div className="flex items-center gap-1.5 pt-2 border-t border-zinc-200 dark:border-[#222226]">
                {[
                  sakugaScene.palette.skyTop,
                  sakugaScene.palette.skyBottom,
                  sakugaScene.palette.sun,
                  sakugaScene.palette.accent,
                  sakugaScene.palette.petal,
                ].map((hex, i) => (
                  <div
                    key={`${hex}-${i}`}
                    title={hex}
                    className="h-5 flex-1 rounded border border-zinc-300/40 dark:border-white/10"
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
