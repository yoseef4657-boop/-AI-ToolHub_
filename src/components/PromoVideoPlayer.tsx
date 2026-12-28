import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  RotateCcw,
  Download,
  Loader2,
  ArrowLeft,
} from 'lucide-react';
import type { AppView } from '../types';

interface PromoVideoPlayerProps {
  onSelectView?: (view: AppView) => void;
}

const TOTAL_DURATION = 26; // seconds (5 scenes × 4s + 6s epic finale)
const WIDTH = 1280;
const HEIGHT = 720;

const SCENES = [
  { id: 'intro', start: 0, end: 4, label: 'الإقلاع' },
  { id: 'tools', start: 4, end: 8, label: '251 أداة' },
  { id: 'dna', start: 8, end: 12, label: 'تفكيك الروابط' },
  { id: 'studio', start: 12, end: 16, label: 'استوديو البناء' },
  { id: 'vault', start: 16, end: 20, label: 'حماية وتنظيم' },
  { id: 'finale', start: 20, end: 26, label: 'ادخل عالم الذكاء الاصطناعي' },
] as const;

const DISCIPLINES = [
  { name: 'تحليل البيانات', color: '#6366F1', count: '25' },
  { name: 'تنظيف الجداول', color: '#10B981', count: '25' },
  { name: 'قراءة المستندات', color: '#0EA5E9', count: '25' },
  { name: 'البرمجة والأتمتة', color: '#A855F7', count: '25' },
  { name: 'الأعمال والمالية', color: '#F59E0B', count: '25' },
  { name: 'التسويق والمحتوى', color: '#F43F5E', count: '25' },
];

const DNA_PALETTE = ['#6366F1', '#10B981', '#0EA5E9', '#F59E0B', '#F43F5E', '#A855F7'];

const CODE_SNIPPETS = [
  '<!DOCTYPE html>',
  '<html lang="ar" dir="rtl">',
  ':root { --brand: #6366F1; --bg: #07070C; }',
  'const state = loadLocal("app_v2");',
  'function renderDashboard(items) {',
  '  return filterAndSort(items, query);',
  '}',
  'toggleTheme() // dark / light persisted',
  'exportToCSV(filteredRows);',
  'showToast("تم الحفظ تلقائياً");',
];

function clamp(v: number, min = 0, max = 1): number {
  return Math.max(min, Math.min(max, v));
}

function easeOutCubic(t: number): number {
  const x = clamp(t);
  return 1 - Math.pow(1 - x, 3);
}

function easeOutBack(t: number): number {
  const x = clamp(t);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

function easeInOutQuad(t: number): number {
  const x = clamp(t);
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

function formatSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `00:${String(s).padStart(2, '0')}`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawRosetteLogo(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  drawProgress: number,
  withEyes: boolean,
  eyeAlpha = 1,
  time = 0
) {
  const p = clamp(drawProgress);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  // Outer obsidian rounded frame
  ctx.save();
  drawRoundedRect(ctx, -46, -46, 92, 92, 24);
  const boxGrad = ctx.createLinearGradient(-46, -46, 46, 46);
  boxGrad.addColorStop(0, 'rgba(24, 24, 38, 0.96)');
  boxGrad.addColorStop(1, 'rgba(10, 10, 18, 0.98)');
  ctx.fillStyle = boxGrad;
  ctx.globalAlpha = easeOutCubic(clamp(p * 1.4));
  ctx.fill();
  ctx.lineWidth = 2.6;
  const strokeGrad = ctx.createLinearGradient(-46, -46, 46, 46);
  strokeGrad.addColorStop(0, 'rgba(129, 140, 248, 0.9)');
  strokeGrad.addColorStop(0.5, 'rgba(52, 211, 153, 0.7)');
  strokeGrad.addColorStop(1, 'rgba(99, 102, 241, 0.9)');
  ctx.strokeStyle = strokeGrad;
  ctx.stroke();
  ctx.restore();

  // 6-loop rosette knot drawing progressively (lightweight layered glow without GPU-heavy shadowBlur)
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let i = 0; i < 6; i++) {
    const loopStart = i * 0.12;
    const loopProg = easeOutCubic((p - loopStart) / 0.35);
    if (loopProg <= 0) continue;
    ctx.save();
    ctx.rotate((i * Math.PI) / 3);
    ctx.beginPath();
    const steps = 14;
    const maxStep = Math.max(1, Math.floor(steps * loopProg));
    for (let s = 0; s <= maxStep; s++) {
      const t = s / steps;
      let x = 0;
      let y = 0;
      if (t <= 0.72) {
        const u = t / 0.72;
        const omu = 1 - u;
        x = omu * omu * omu * 0 + 3 * omu * omu * u * 11 + 3 * omu * u * u * 18 + u * u * u * 18;
        y = omu * omu * omu * -26 + 3 * omu * omu * u * -26 + 3 * omu * u * u * -18 + u * u * u * -7;
      } else {
        const u = (t - 0.72) / 0.28;
        x = 18 * (1 - u);
        y = -7 + 11 * u;
      }
      if (s === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.globalAlpha = clamp(loopProg) * 0.32;
    ctx.lineWidth = 9.5;
    ctx.strokeStyle = '#6366F1';
    ctx.stroke();

    ctx.globalAlpha = clamp(loopProg * 1.2);
    ctx.lineWidth = 4.2;
    ctx.strokeStyle = '#EEF2FF';
    ctx.stroke();
    ctx.restore();
  }

  if (!withEyes && p > 0.7) {
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(0, 0, 4.5 * easeOutBack((p - 0.7) / 0.3), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Visor & glowing expressive eyes
  if (withEyes && eyeAlpha > 0.01) {
    ctx.save();
    ctx.globalAlpha = clamp(eyeAlpha);
    drawRoundedRect(ctx, -28, -13, 56, 26, 13);
    ctx.fillStyle = '#07070D';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(165, 180, 252, 0.75)';
    ctx.stroke();

    const blinkPhase = time % 3.6;
    const blinkScale = blinkPhase > 3.42 && blinkPhase < 3.55 ? 0.14 : 1;
    const pupilShift = Math.sin(time * 1.9) * 2.2;

    for (const ex of [-11, 11]) {
      ctx.save();
      ctx.translate(ex + pupilShift, 0);
      ctx.scale(1, blinkScale);
      drawRoundedRect(ctx, -8.5, -10.8, 17, 21.6, 8);
      ctx.fillStyle = 'rgba(129, 140, 248, 0.26)';
      ctx.fill();
      drawRoundedRect(ctx, -5.5, -7.8, 11, 15.6, 5.5);
      ctx.fillStyle = '#E0E7FF';
      ctx.fill();
      ctx.fillStyle = '#6366F1';
      ctx.beginPath();
      ctx.arc(-1.8, -3.5, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  ctx.restore();
}

function drawPerspectiveGrid(ctx: CanvasRenderingContext2D, time: number, accent = '#6366F1', alpha = 0.25) {
  ctx.save();
  const horizonY = HEIGHT * 0.56;
  ctx.strokeStyle = accent;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = 1.2;

  // Vertical converging rays
  for (let i = -10; i <= 10; i++) {
    ctx.beginPath();
    ctx.moveTo(WIDTH / 2 + i * 26, horizonY);
    ctx.lineTo(WIDTH / 2 + i * 190, HEIGHT + 40);
    ctx.stroke();
  }

  // Horizontal scrolling perspective lines
  const speed = (time * 0.9) % 1;
  for (let i = 0; i < 12; i++) {
    const raw = (i + speed) / 12;
    const depth = raw * raw;
    const y = horizonY + depth * (HEIGHT - horizonY + 40);
    ctx.globalAlpha = alpha * clamp(depth * 1.5);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(WIDTH, y);
    ctx.stroke();
  }
  ctx.restore();
}

function drawStarfield(
  ctx: CanvasRenderingContext2D,
  stars: Array<{ x: number; y: number; z: number; s: number; c: string }>,
  time: number,
  speed = 1
) {
  ctx.save();
  const cx = WIDTH / 2;
  const cy = HEIGHT / 2;
  for (let i = 0; i < stars.length; i++) {
    const st = stars[i];
    const z = ((st.z - time * 0.22 * speed) % 1 + 1) % 1;
    const inv = 1 / (z * 0.9 + 0.1);
    const sx = cx + st.x * inv * 180;
    const sy = cy + st.y * inv * 110;
    if (sx < -20 || sx > WIDTH + 20 || sy < -20 || sy > HEIGHT + 20) continue;
    const alpha = clamp((1 - z) * 0.85);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = st.c;
    const radius = st.s * (1.2 - z * 0.9) * 1.6;
    ctx.beginPath();
    ctx.arc(sx, sy, Math.max(0.6, radius), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawAmbientAurora(
  ctx: CanvasRenderingContext2D,
  time: number,
  c1 = 'rgba(99,102,241,0.32)',
  c2 = 'rgba(16,185,129,0.20)',
  c3 = 'rgba(168,85,247,0.22)'
) {
  ctx.save();
  const g1 = ctx.createRadialGradient(
    WIDTH * 0.5 + Math.sin(time * 0.7) * 140,
    HEIGHT * 0.34 + Math.cos(time * 0.5) * 50,
    20,
    WIDTH * 0.5,
    HEIGHT * 0.4,
    560
  );
  g1.addColorStop(0, c1);
  g1.addColorStop(1, 'transparent');
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const g2 = ctx.createRadialGradient(
    WIDTH * 0.2 + Math.cos(time * 0.6) * 90,
    HEIGHT * 0.72,
    10,
    WIDTH * 0.22,
    HEIGHT * 0.72,
    420
  );
  g2.addColorStop(0, c2);
  g2.addColorStop(1, 'transparent');
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const g3 = ctx.createRadialGradient(
    WIDTH * 0.82 + Math.sin(time * 0.8) * 80,
    HEIGHT * 0.28,
    10,
    WIDTH * 0.8,
    HEIGHT * 0.32,
    380
  );
  g3.addColorStop(0, c3);
  g3.addColorStop(1, 'transparent');
  ctx.fillStyle = g3;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.restore();
}

function drawRtlText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  font: string,
  color: string,
  align: CanvasTextAlign = 'center',
  alpha = 1,
  shadow?: string
) {
  ctx.save();
  ctx.globalAlpha = clamp(alpha);
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.direction = 'rtl';
  if (shadow) {
    ctx.save();
    ctx.globalAlpha = clamp(alpha) * 0.42;
    ctx.fillStyle = shadow;
    ctx.fillText(text, x, y + 3);
    ctx.restore();
  }
  ctx.fillText(text, x, y);
  ctx.restore();
}

function drawSceneBadge(ctx: CanvasRenderingContext2D, text: string, y: number, alpha: number, accent = '#818CF8') {
  ctx.save();
  ctx.globalAlpha = clamp(alpha);
  ctx.font = '600 18px "IBM Plex Sans Arabic", sans-serif';
  ctx.direction = 'rtl';
  const metrics = ctx.measureText(text);
  const padX = 22;
  const w = metrics.width + padX * 2;
  const h = 36;
  drawRoundedRect(ctx, WIDTH / 2 - w / 2, y - h / 2, w, h, 18);
  ctx.fillStyle = 'rgba(15, 15, 25, 0.82)';
  ctx.fill();
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = accent;
  ctx.stroke();
  ctx.fillStyle = '#E0E7FF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, WIDTH / 2, y + 1);
  ctx.restore();
}

export const PromoVideoPlayer: React.FC<PromoVideoPlayerProps> = ({ onSelectView }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number>(0);
  const elapsedRef = useRef<number>(0);
  const lastSceneRef = useRef<number>(-1);
  const lastUiUpdateRef = useRef<number>(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);

  // Web Audio trailer synthesizer refs
  const audioCtxRef = useRef<AudioContext | null>(null);
  const masterGainRef = useRef<AudioNode | null>(null);
  const audioDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const isMutedRef = useRef<boolean>(true);
  const isPlayingRef = useRef<boolean>(true);

  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [activeSceneIdx, setActiveSceneIdx] = useState(0);
  const [fontsLoaded, setFontsLoaded] = useState(false);

  const starsRef = useRef(
    Array.from({ length: 120 }, (_, i) => ({
      x: Math.sin(i * 12.9898) * 3.4,
      y: Math.cos(i * 78.233) * 2.2,
      z: (i * 0.6180339) % 1,
      s: 0.7 + ((i * 17) % 10) * 0.14,
      c: i % 5 === 0 ? '#6EE7B7' : i % 3 === 0 ? '#A5B4FC' : '#E2E8F0',
    }))
  );

  useEffect(() => {
    let active = true;
    document.fonts?.ready?.then(() => {
      if (active) setFontsLoaded(true);
    });
    return () => {
      active = false;
    };
  }, []);

  const ensureAudio = useCallback(() => {
    if (audioCtxRef.current) return audioCtxRef.current;
    const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return null;
    try {
      const ctx = new AudioCtor();
      const gain = ctx.createGain();
      gain.gain.value = isMutedRef.current ? 0 : 0.28;
      gain.connect(ctx.destination);
      const dest = ctx.createMediaStreamDestination();
      gain.connect(dest);
      audioCtxRef.current = ctx;
      masterGainRef.current = gain;
      audioDestRef.current = dest;
      return ctx;
    } catch {
      return null;
    }
  }, []);

  const playSceneHit = useCallback(
    (sceneIdx: number) => {
      if (isMutedRef.current) return;
      const ctx = audioCtxRef.current;
      const master = masterGainRef.current as GainNode | null;
      if (!ctx || !master || ctx.state !== 'running') return;

      const now = ctx.currentTime;
      const rootFreqs = [65.41, 73.42, 82.41, 87.31, 98.0, 65.41]; // C2 D2 E2 F2 G2 C2
      const root = rootFreqs[sceneIdx % rootFreqs.length];

      // Deep cinematic sub impact boom
      const boom = ctx.createOscillator();
      const boomGain = ctx.createGain();
      boom.type = 'sine';
      boom.frequency.setValueAtTime(root * 2.2, now);
      boom.frequency.exponentialRampToValueAtTime(root * 0.72, now + 0.55);
      boomGain.gain.setValueAtTime(0.45, now);
      boomGain.gain.exponentialRampToValueAtTime(0.001, now + 1.2);
      boom.connect(boomGain).connect(master);
      boom.start(now);
      boom.stop(now + 1.25);

      // Warm futuristic chord shimmer
      const ratios = [1, 1.5, 2];
      ratios.forEach((r, idx) => {
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const env = ctx.createGain();
        osc.type = idx === 0 ? 'sawtooth' : 'triangle';
        osc.frequency.setValueAtTime(root * r * 2, now);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(320, now);
        filter.frequency.exponentialRampToValueAtTime(1650, now + 0.45);
        filter.frequency.exponentialRampToValueAtTime(420, now + 3.2);
        env.gain.setValueAtTime(0.001, now);
        env.gain.linearRampToValueAtTime(idx === 0 ? 0.085 : 0.06, now + 0.35);
        env.gain.exponentialRampToValueAtTime(0.001, now + 3.6);
        osc.connect(filter).connect(env).connect(master);
        osc.start(now);
        osc.stop(now + 3.7);
      });

      // Subtle rising arp sparkle
      const arpNotes = [root * 4, root * 5, root * 6, root * 8];
      arpNotes.forEach((freq, i) => {
        const t0 = now + 0.25 + i * 0.32;
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t0);
        env.gain.setValueAtTime(0.001, t0);
        env.gain.linearRampToValueAtTime(0.045, t0 + 0.03);
        env.gain.exponentialRampToValueAtTime(0.001, t0 + 0.55);
        osc.connect(env).connect(master);
        osc.start(t0);
        osc.stop(t0 + 0.6);
      });
    },
    []
  );

  const renderFrame = useCallback(
    (ctx: CanvasRenderingContext2D, t: number) => {
      const time = ((t % TOTAL_DURATION) + TOTAL_DURATION) % TOTAL_DURATION;
      const sceneIdx = Math.min(SCENES.length - 1, Math.floor(time / 4));
      const localT = time - sceneIdx * 4; // 0..4s inside scene
      const sceneProg = localT / 4;

      // Base deep cinema background
      const bgGrad = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
      bgGrad.addColorStop(0, '#05050A');
      bgGrad.addColorStop(0.5, '#090913');
      bgGrad.addColorStop(1, '#040408');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, WIDTH, HEIGHT);

      // Scene 0: Legendary Logo Reveal (0..4s)
      if (sceneIdx === 0) {
        drawAmbientAurora(ctx, time, 'rgba(99,102,241,0.52)', 'rgba(16,185,129,0.28)', 'rgba(236,72,153,0.22)');
        drawPerspectiveGrid(ctx, time * 1.35, '#818CF8', 0.28);
        drawStarfield(ctx, starsRef.current, time, 2.2);

        const enter = easeOutBack(clamp(localT / 1.0));
        const pulse = 1 + Math.sin(localT * 3.4) * 0.032;

        // Sweeping cinema light beam across background
        const beamX = -260 + ((localT * 0.72) % 1.4) * (WIDTH + 520);
        ctx.save();
        const beamGrad = ctx.createLinearGradient(beamX - 180, 0, beamX + 180, HEIGHT);
        beamGrad.addColorStop(0, 'transparent');
        beamGrad.addColorStop(0.5, 'rgba(129, 140, 248, 0.14)');
        beamGrad.addColorStop(1, 'transparent');
        ctx.fillStyle = beamGrad;
        ctx.fillRect(beamX - 200, 0, 400, HEIGHT);
        ctx.restore();

        // Counter-rotating cyber rings around logo
        ctx.save();
        ctx.translate(WIDTH / 2, 268);
        ctx.globalAlpha = easeOutCubic(localT / 0.8) * 0.6;
        ctx.rotate(time * 0.45);
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
        ctx.lineWidth = 2;
        ctx.setLineDash([18, 12]);
        ctx.beginPath();
        ctx.arc(0, 0, 118, 0, Math.PI * 2);
        ctx.stroke();
        ctx.rotate(-time * 0.95);
        ctx.strokeStyle = 'rgba(244, 114, 182, 0.35)';
        ctx.setLineDash([10, 14]);
        ctx.beginPath();
        ctx.arc(0, 0, 148, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        // Expanding energy shockwaves
        for (let r = 0; r < 3; r++) {
          const rp = (localT - 0.7 - r * 0.45) / 1.5;
          if (rp > 0 && rp < 1) {
            ctx.save();
            ctx.strokeStyle = r === 0 ? '#818CF8' : r === 1 ? '#34D399' : '#38BDF8';
            ctx.globalAlpha = (1 - rp) * 0.58;
            ctx.lineWidth = 3.2 * (1 - rp);
            ctx.beginPath();
            ctx.arc(WIDTH / 2, 268, 52 + rp * 380, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }
        }

        drawRosetteLogo(
          ctx,
          WIDTH / 2,
          268,
          1.46 * enter * pulse,
          clamp(localT / 1.2),
          localT > 1.25,
          clamp((localT - 1.25) / 0.4),
          time
        );

        const titleAlpha = easeOutCubic((localT - 1.0) / 0.6);
        const titleY = 445 + (1 - titleAlpha) * 32;
        drawRtlText(
          ctx,
          'Add كات اي اي',
          WIDTH / 2,
          titleY,
          '700 88px "Readex Pro", "IBM Plex Sans Arabic", sans-serif',
          '#FFFFFF',
          'center',
          titleAlpha,
          'rgba(99,102,241,0.8)'
        );

        const subAlpha = easeOutCubic((localT - 1.55) / 0.6);
        drawRtlText(
          ctx,
          'مستقبلك الذكي يبدأ الآن · Team 16 Eye',
          WIDTH / 2,
          526 + (1 - subAlpha) * 18,
          '600 28px "IBM Plex Sans Arabic", sans-serif',
          '#A5F3FC',
          'center',
          subAlpha,
          'rgba(56,189,248,0.45)'
        );
      }

      // Scene 1: 250 Tools Arsenal (4..8s)
      else if (sceneIdx === 1) {
        drawAmbientAurora(ctx, time, 'rgba(16,185,129,0.28)', 'rgba(99,102,241,0.34)', 'rgba(14,165,233,0.25)');
        drawStarfield(ctx, starsRef.current, time, 1.8);

        const countVal = Math.round(easeOutCubic(clamp(localT / 1.35)) * 251);
        const numScale = easeOutBack(clamp(localT / 0.85));

        drawSceneBadge(ctx, 'مكتبة أدوات متكاملة · 10 تخصصات', 110, easeOutCubic(localT / 0.45), '#34D399');

        ctx.save();
        ctx.translate(WIDTH / 2, 238);
        ctx.scale(numScale, numScale);
        ctx.font = '700 132px "IBM Plex Mono", "Readex Pro", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const numGrad = ctx.createLinearGradient(-150, -60, 150, 60);
        numGrad.addColorStop(0, '#FFFFFF');
        numGrad.addColorStop(0.55, '#A5B4FC');
        numGrad.addColorStop(1, '#6EE7B7');
        ctx.fillStyle = 'rgba(99, 102, 241, 0.32)';
        ctx.fillText(String(countVal), 0, 5);
        ctx.fillStyle = numGrad;
        ctx.fillText(String(countVal), 0, 0);
        ctx.restore();

        drawRtlText(
          ctx,
          'أداة ذكاء اصطناعي جاهزة للتشغيل الفوري',
          WIDTH / 2,
          336,
          '700 38px "IBM Plex Sans Arabic", sans-serif',
          '#F8FAFC',
          'center',
          easeOutCubic((localT - 0.3) / 0.5)
        );

        // 6 glowing floating discipline cards arranged in a clean 3×2 grid
        const cardW = 300;
        const cardH = 82;
        const gapX = 28;
        const gapY = 22;
        const startX = WIDTH / 2 - (cardW * 3 + gapX * 2) / 2;
        const startY = 415;

        DISCIPLINES.forEach((d, idx) => {
          const row = Math.floor(idx / 3);
          const col = idx % 3;
          const delay = 0.45 + idx * 0.14;
          const p = easeOutBack((localT - delay) / 0.65);
          if (p <= 0) return;
          const cx = startX + col * (cardW + gapX) + cardW / 2;
          const cy = startY + row * (cardH + gapY) + cardH / 2 + (1 - p) * 26 + Math.sin(time * 2 + idx) * 3;

          ctx.save();
          ctx.translate(cx, cy);
          ctx.scale(0.9 + 0.1 * p, 0.9 + 0.1 * p);
          ctx.globalAlpha = clamp(p * 1.15);

          drawRoundedRect(ctx, -cardW / 2, -cardH / 2, cardW, cardH, 16);
          ctx.fillStyle = 'rgba(17, 17, 27, 0.88)';
          ctx.fill();
          ctx.lineWidth = 1.6;
          ctx.strokeStyle = d.color + '88';
          ctx.stroke();

          // Right accent bar (RTL)
          drawRoundedRect(ctx, cardW / 2 - 14, -cardH / 2 + 16, 4, cardH - 32, 2);
          ctx.fillStyle = d.color;
          ctx.fill();

          drawRtlText(ctx, d.name, cardW / 2 - 28, -8, '700 22px "IBM Plex Sans Arabic", sans-serif', '#FFFFFF', 'right');
          ctx.font = '600 16px "IBM Plex Mono", monospace';
          ctx.fillStyle = d.color;
          ctx.textAlign = 'right';
          ctx.fillText(`${d.count} أداة`, cardW / 2 - 28, 20);
          ctx.restore();
        });
      }

      // Scene 2: Deep URL DNA Extraction (8..12s)
      else if (sceneIdx === 2) {
        drawAmbientAurora(ctx, time, 'rgba(14,165,233,0.34)', 'rgba(99,102,241,0.30)', 'rgba(244,63,94,0.18)');
        drawPerspectiveGrid(ctx, time, '#0EA5E9', 0.16);

        drawSceneBadge(ctx, 'محرك التفكيك العميق', 86, easeOutCubic(localT / 0.4), '#38BDF8');

        drawRtlText(
          ctx,
          'يفكّك أي رابط.. ويستخرج بصمته الحقيقية',
          WIDTH / 2,
          144,
          '700 44px "IBM Plex Sans Arabic", sans-serif',
          '#FFFFFF',
          'center',
          easeOutCubic(localT / 0.55),
          'rgba(14,165,233,0.45)'
        );

        // Mock target website frame being laser-scanned
        const fx = 140;
        const fy = 205;
        const fw = 620;
        const fh = 420;
        const fp = easeOutCubic(clamp(localT / 0.65));

        ctx.save();
        ctx.translate(fx + fw / 2, fy + fh / 2);
        ctx.scale(0.92 + 0.08 * fp, 0.92 + 0.08 * fp);
        ctx.translate(-(fx + fw / 2), -(fy + fh / 2));
        ctx.globalAlpha = fp;

        drawRoundedRect(ctx, fx, fy, fw, fh, 18);
        ctx.fillStyle = '#0D0E16';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
        ctx.stroke();

        // Browser URL bar
        drawRoundedRect(ctx, fx + 18, fy + 16, fw - 36, 40, 10);
        ctx.fillStyle = '#161826';
        ctx.fill();
        ctx.font = '500 17px "IBM Plex Mono", monospace';
        ctx.fillStyle = '#7DD3FC';
        ctx.textAlign = 'left';
        ctx.fillText('https://target-app.example', fx + 36, fy + 42);

        // Wireframe content blocks inside
        drawRoundedRect(ctx, fx + 24, fy + 76, fw - 48, 92, 12);
        ctx.fillStyle = 'rgba(99, 102, 241, 0.16)';
        ctx.fill();
        drawRoundedRect(ctx, fx + 44, fy + 96, 260, 18, 6);
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        ctx.fill();
        drawRoundedRect(ctx, fx + 44, fy + 126, 380, 12, 5);
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        ctx.fill();

        for (let i = 0; i < 3; i++) {
          const bx = fx + 24 + i * 196;
          drawRoundedRect(ctx, bx, fy + 188, 180, 130, 12);
          ctx.fillStyle = 'rgba(255,255,255,0.05)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(255,255,255,0.12)';
          ctx.lineWidth = 1;
          ctx.stroke();
          drawRoundedRect(ctx, bx + 16, fy + 208, 42, 42, 10);
          ctx.fillStyle = DNA_PALETTE[i] + '55';
          ctx.fill();
          drawRoundedRect(ctx, bx + 16, fy + 266, 120, 10, 4);
          ctx.fillStyle = 'rgba(255,255,255,0.35)';
          ctx.fill();
          drawRoundedRect(ctx, bx + 16, fy + 286, 86, 8, 4);
          ctx.fillStyle = 'rgba(255,255,255,0.18)';
          ctx.fill();
        }

        drawRoundedRect(ctx, fx + 24, fy + 338, fw - 48, 60, 10);
        ctx.fillStyle = 'rgba(16, 185, 129, 0.12)';
        ctx.fill();

        // Vertical glowing laser scan line
        const scanY = fy + 64 + easeInOutQuad((localT % 2.4) / 2.4) * (fh - 78);
        const scanGrad = ctx.createLinearGradient(0, scanY - 40, 0, scanY + 12);
        scanGrad.addColorStop(0, 'transparent');
        scanGrad.addColorStop(0.75, 'rgba(56, 189, 248, 0.35)');
        scanGrad.addColorStop(1, 'rgba(56, 189, 248, 0.95)');
        ctx.fillStyle = scanGrad;
        ctx.fillRect(fx + 6, scanY - 40, fw - 12, 44);
        ctx.fillStyle = '#E0F2FE';
        ctx.fillRect(fx + 6, scanY, fw - 12, 2.5);
        ctx.restore();

        // Right-side extracted DNA telemetry panel
        const px = 800;
        const py = 205;
        const pw = 340;
        const ph = 420;
        const panelAlpha = easeOutCubic((localT - 0.55) / 0.5);

        ctx.save();
        ctx.globalAlpha = panelAlpha;
        drawRoundedRect(ctx, px, py, pw, ph, 18);
        ctx.fillStyle = 'rgba(14, 15, 24, 0.94)';
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = 'rgba(99, 102, 241, 0.45)';
        ctx.stroke();

        drawRtlText(ctx, 'البصمة المستخرجة', px + pw - 22, py + 36, '700 22px "IBM Plex Sans Arabic", sans-serif', '#FFFFFF', 'right');

        // Extracted Color Swatches
        drawRtlText(ctx, 'لوحة الألوان الفعلية', px + pw - 22, py + 82, '500 16px "IBM Plex Sans Arabic", sans-serif', '#94A3B8', 'right');
        DNA_PALETTE.forEach((hex, idx) => {
          const sp = easeOutBack((localT - 0.7 - idx * 0.1) / 0.45);
          if (sp <= 0) return;
          const swX = px + pw - 22 - (idx % 3) * 102 - 88;
          const swY = py + 106 + Math.floor(idx / 3) * 44;
          ctx.save();
          ctx.globalAlpha = panelAlpha * clamp(sp);
          drawRoundedRect(ctx, swX, swY, 88, 32, 8);
          ctx.fillStyle = '#181A28';
          ctx.fill();
          drawRoundedRect(ctx, swX + 6, swY + 6, 20, 20, 5);
          ctx.fillStyle = hex;
          ctx.fill();
          ctx.font = '500 11px "IBM Plex Mono", monospace';
          ctx.fillStyle = '#CBD5E1';
          ctx.textAlign = 'left';
          ctx.fillText(hex, swX + 31, swY + 20);
          ctx.restore();
        });

        // Extracted items checklist
        const dnaItems = [
          'التقنيات: React · Tailwind',
          'الأقسام: Hero · Grid · Forms',
          'تحسين: وضع ليلي / نهاري',
          'تحسين: حفظ محلي وتصدير CSV',
          'تحسين: بحث وتصفية فورية',
        ];
        dnaItems.forEach((label, idx) => {
          const ip = easeOutCubic((localT - 1.2 - idx * 0.2) / 0.45);
          if (ip <= 0) return;
          const iy = py + 232 + idx * 34;
          ctx.save();
          ctx.globalAlpha = panelAlpha * ip;
          ctx.fillStyle = idx >= 2 ? '#34D399' : '#38BDF8';
          ctx.beginPath();
          ctx.arc(px + pw - 28, iy, 4.5, 0, Math.PI * 2);
          ctx.fill();
          drawRtlText(
            ctx,
            label,
            px + pw - 44,
            iy,
            '500 17px "IBM Plex Sans Arabic", sans-serif',
            idx >= 2 ? '#A7F3D0' : '#E2E8F0',
            'right'
          );
          ctx.restore();
        });
        ctx.restore();
      }

      // Scene 3: Parallel Studio Builder (12..16s)
      else if (sceneIdx === 3) {
        drawAmbientAurora(ctx, time, 'rgba(99,102,241,0.36)', 'rgba(168,85,247,0.28)', 'rgba(16,185,129,0.24)');
        drawStarfield(ctx, starsRef.current, time, 1.2);

        drawSceneBadge(ctx, 'استوديو الكود والمعاينة بالتوازي', 86, easeOutCubic(localT / 0.4), '#A78BFA');
        drawRtlText(
          ctx,
          'يبني بالتوازي نسخة أقوى من الأصل',
          WIDTH / 2,
          144,
          '700 44px "IBM Plex Sans Arabic", sans-serif',
          '#FFFFFF',
          'center',
          easeOutCubic(localT / 0.5),
          'rgba(129,140,248,0.5)'
        );

        const winX = 110;
        const winY = 200;
        const winW = 1060;
        const winH = 445;
        const winScale = easeOutCubic(clamp(localT / 0.55));

        ctx.save();
        ctx.translate(WIDTH / 2, winY + winH / 2);
        ctx.scale(0.93 + 0.07 * winScale, 0.93 + 0.07 * winScale);
        ctx.translate(-WIDTH / 2, -(winY + winH / 2));

        drawRoundedRect(ctx, winX, winY, winW, winH, 20);
        ctx.fillStyle = '#09090F';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(129, 140, 248, 0.5)';
        ctx.stroke();

        // Top studio chrome
        drawRoundedRect(ctx, winX, winY, winW, 44, 20);
        ctx.fillStyle = '#11111B';
        ctx.fill();
        ctx.fillRect(winX, winY + 26, winW, 18);
        for (let i = 0; i < 3; i++) {
          ctx.fillStyle = ['#F43F5E', '#F59E0B', '#10B981'][i];
          ctx.beginPath();
          ctx.arc(winX + 26 + i * 20, winY + 22, 5.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.font = '600 14px "IBM Plex Mono", monospace';
        ctx.fillStyle = '#A5B4FC';
        ctx.textAlign = 'center';
        ctx.fillText('index.html   ·   styles.css   ·   app.js', WIDTH / 2, winY + 27);

        // Divider between Preview (left) and Live Code (right)
        ctx.strokeStyle = 'rgba(255,255,255,0.08)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(winX + 510, winY + 44);
        ctx.lineTo(winX + 510, winY + winH);
        ctx.stroke();

        // Live streaming code (right pane)
        const totalChars = CODE_SNIPPETS.join('\n').length;
        const visibleChars = Math.floor(clamp((localT - 0.15) / 2.6) * totalChars);
        let used = 0;
        ctx.font = '500 16px "IBM Plex Mono", monospace';
        ctx.textAlign = 'left';
        CODE_SNIPPETS.forEach((line, idx) => {
          if (used >= visibleChars) return;
          const take = Math.min(line.length, visibleChars - used);
          const part = line.slice(0, take);
          used += line.length + 1;
          const ly = winY + 86 + idx * 33;
          ctx.fillStyle = '#475569';
          ctx.fillText(String(idx + 1).padStart(2, ' '), winX + 532, ly);
          ctx.fillStyle = idx < 2 ? '#FCA5A5' : idx === 2 ? '#7DD3FC' : idx >= 7 ? '#6EE7B7' : '#C7D2FE';
          ctx.fillText(part, winX + 568, ly);
          if (take < line.length) {
            const w = ctx.measureText(part).width;
            ctx.fillStyle = '#818CF8';
            ctx.fillRect(winX + 572 + w, ly - 13, 8, 18);
          }
        });

        // Live Materializing Preview App (left pane)
        const prevX = winX + 24;
        const prevY = winY + 66;
        const prevW = 460;
        const prevH = 355;
        drawRoundedRect(ctx, prevX, prevY, prevW, prevH, 14);
        ctx.fillStyle = '#12131F';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.1)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // App Header
        drawRoundedRect(ctx, prevX + 16, prevY + 16, prevW - 32, 42, 10);
        ctx.fillStyle = 'rgba(99, 102, 241, 0.25)';
        ctx.fill();
        drawRtlText(ctx, 'تطبيق مطوّر — معاينة حيّة', prevX + prevW - 32, prevY + 37, '700 17px "IBM Plex Sans Arabic", sans-serif', '#FFFFFF', 'right');

        // Animated KPI row
        for (let i = 0; i < 3; i++) {
          const kp = easeOutBack((localT - 0.5 - i * 0.2) / 0.5);
          if (kp <= 0) continue;
          const kx = prevX + 16 + i * 146;
          drawRoundedRect(ctx, kx, prevY + 74, 134, 74, 10);
          ctx.fillStyle = 'rgba(255,255,255,0.06)';
          ctx.fill();
          ctx.font = '700 26px "IBM Plex Mono", monospace';
          ctx.fillStyle = ['#A5B4FC', '#6EE7B7', '#7DD3FC'][i];
          ctx.textAlign = 'center';
          ctx.fillText(['775L', '100%', '0ms'][i], kx + 67, prevY + 106);
          ctx.fillStyle = 'rgba(255,255,255,0.4)';
          ctx.fillRect(kx + 34, prevY + 128, 66, 6);
        }

        // Animated Bar Chart
        const chartBars = [0.42, 0.68, 0.54, 0.88, 0.72, 0.96, 0.81];
        chartBars.forEach((hFrac, i) => {
          const bp = easeOutCubic((localT - 0.85 - i * 0.1) / 0.6);
          const bw = 42;
          const bx = prevX + 36 + i * 56;
          const bh = 132 * hFrac * bp;
          const barGrad = ctx.createLinearGradient(0, prevY + 318 - bh, 0, prevY + 318);
          barGrad.addColorStop(0, '#818CF8');
          barGrad.addColorStop(1, '#10B981');
          drawRoundedRect(ctx, bx, prevY + 318 - bh, bw, Math.max(4, bh), 8);
          ctx.fillStyle = barGrad;
          ctx.fill();
        });

        ctx.restore();
      }

      // Scene 4: Zero-Delete Organizer & Smart OCR (16..20s)
      else if (sceneIdx === 4) {
        drawAmbientAurora(ctx, time, 'rgba(16,185,129,0.34)', 'rgba(99,102,241,0.22)', 'rgba(245,158,11,0.16)');
        drawPerspectiveGrid(ctx, time, '#10B981', 0.16);

        drawSceneBadge(ctx, 'أمان وخصوصية تامة', 86, easeOutCubic(localT / 0.4), '#34D399');
        drawRtlText(
          ctx,
          'مسح ذكي وتنظيم آمن دون حذف أي ملف',
          WIDTH / 2,
          144,
          '700 44px "IBM Plex Sans Arabic", sans-serif',
          '#FFFFFF',
          'center',
          easeOutCubic(localT / 0.5),
          'rgba(16,185,129,0.45)'
        );

        // Massive Illuminated Shield "0" Centerpiece
        const sp = easeOutBack(clamp(localT / 0.85));
        ctx.save();
        ctx.translate(WIDTH / 2, 345);
        ctx.scale(sp, sp);

        // Glowing shield path
        ctx.beginPath();
        ctx.moveTo(0, -118);
        ctx.lineTo(106, -74);
        ctx.lineTo(94, 42);
        ctx.quadraticCurveTo(64, 108, 0, 134);
        ctx.quadraticCurveTo(-64, 108, -94, 42);
        ctx.lineTo(-106, -74);
        ctx.closePath();
        const sg = ctx.createLinearGradient(0, -118, 0, 134);
        sg.addColorStop(0, 'rgba(16, 185, 129, 0.28)');
        sg.addColorStop(1, 'rgba(6, 78, 59, 0.55)');
        ctx.fillStyle = sg;
        ctx.fill();
        ctx.lineWidth = 9;
        ctx.strokeStyle = 'rgba(16, 185, 129, 0.22)';
        ctx.stroke();
        ctx.lineWidth = 3.2;
        ctx.strokeStyle = '#34D399';
        ctx.stroke();

        ctx.font = '700 108px "IBM Plex Mono", monospace';
        ctx.fillStyle = '#ECFDF5';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('0', 0, -4);
        drawRtlText(ctx, 'ملفات محذوفة', 0, 56, '700 22px "IBM Plex Sans Arabic", sans-serif', '#A7F3D0');
        ctx.restore();

        // Side feature callouts
        const callouts = [
          { x: 250, y: 315, title: 'قراءة OCR فورية', desc: 'استخراج النصوص والتواريخ والمبالغ' },
          { x: 250, y: 425, title: 'نسخ فقط (Copy-Only)', desc: 'أصولك تبقى سليمة كما هي' },
          { x: 1030, y: 315, title: 'تراجع كامل (Undo)', desc: 'سجل استعادة لكل عملية ترتيب' },
          { x: 1030, y: 425, title: 'تصدير أرشيف ZIP', desc: 'ملفاتك منظمة وجاهزة للتحميل' },
        ];
        callouts.forEach((c, idx) => {
          const cp = easeOutCubic((localT - 0.55 - idx * 0.16) / 0.55);
          if (cp <= 0) return;
          ctx.save();
          ctx.globalAlpha = cp;
          drawRoundedRect(ctx, c.x - 160, c.y - 42, 320, 84, 16);
          ctx.fillStyle = 'rgba(13, 20, 22, 0.9)';
          ctx.fill();
          ctx.lineWidth = 1.4;
          ctx.strokeStyle = 'rgba(52, 211, 153, 0.42)';
          ctx.stroke();
          drawRtlText(ctx, c.title, c.x, c.y - 11, '700 22px "IBM Plex Sans Arabic", sans-serif', '#FFFFFF');
          drawRtlText(ctx, c.desc, c.x, c.y + 19, '400 16px "IBM Plex Sans Arabic", sans-serif', '#A7F3D0');
          ctx.restore();
        });
      }

      // Scene 5: Epic Portal Finale Lockup (20..26s)
      else {
        drawAmbientAurora(ctx, time * 1.25, 'rgba(56,189,248,0.48)', 'rgba(16,185,129,0.34)', 'rgba(168,85,247,0.46)');
        drawPerspectiveGrid(ctx, time * 1.9, '#38BDF8', 0.25);
        drawStarfield(ctx, starsRef.current, time, 3.6);

        // Expanding 3D Warp Portal Rings pulling the viewer into the AI world
        ctx.save();
        ctx.translate(WIDTH / 2, 260);
        for (let r = 0; r < 6; r++) {
          const rp = ((localT * 0.48 + r / 6) % 1);
          const radius = 55 + rp * rp * 540;
          ctx.strokeStyle =
            r % 3 === 0
              ? 'rgba(56, 189, 248, 0.55)'
              : r % 3 === 1
              ? 'rgba(129, 140, 248, 0.48)'
              : 'rgba(52, 211, 153, 0.42)';
          ctx.globalAlpha = (1 - rp) * 0.65;
          ctx.lineWidth = 2 + (1 - rp) * 4;
          ctx.beginPath();
          ctx.arc(0, 0, radius, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();

        // Radiant rotating prism rays behind the logo
        ctx.save();
        ctx.translate(WIDTH / 2, 248);
        const rays = 16;
        for (let i = 0; i < rays; i++) {
          ctx.save();
          ctx.rotate((i * Math.PI * 2) / rays + time * 0.26);
          const rg = ctx.createLinearGradient(0, 0, 320, 0);
          rg.addColorStop(
            0,
            i % 2 === 0 ? 'rgba(56, 189, 248, 0.26)' : 'rgba(168, 85, 247, 0.22)'
          );
          rg.addColorStop(1, 'transparent');
          ctx.fillStyle = rg;
          ctx.beginPath();
          ctx.moveTo(0, -8);
          ctx.lineTo(320, -32);
          ctx.lineTo(320, 32);
          ctx.lineTo(0, 8);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
        ctx.restore();

        // Rising luminous sparkle motes
        ctx.save();
        for (let m = 0; m < 26; m++) {
          const mx = ((m * 137.5) % WIDTH) + Math.sin(time * 1.6 + m) * 28;
          const my = HEIGHT - (((time * (48 + (m % 5) * 16) + m * 63) % (HEIGHT + 80)) - 40);
          const mr = 1.6 + (m % 3) * 1.2;
          ctx.globalAlpha = 0.35 + 0.45 * Math.sin(time * 3.8 + m);
          ctx.fillStyle = m % 3 === 0 ? '#67E8F9' : m % 3 === 1 ? '#C4B5FD' : '#6EE7B7';
          ctx.beginPath();
          ctx.arc(mx, my, mr, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        const p = easeOutBack(clamp(localT / 0.8));
        const logoGlow = 1 + Math.sin(time * 3.5) * 0.03;
        drawRosetteLogo(ctx, WIDTH / 2, 212, 1.34 * p * logoGlow, 1, true, 1, time);

        drawRtlText(
          ctx,
          'Add كات اي اي',
          WIDTH / 2,
          360,
          '700 84px "Readex Pro", "IBM Plex Sans Arabic", sans-serif',
          '#FFFFFF',
          'center',
          easeOutCubic((localT - 0.28) / 0.5),
          'rgba(56,189,248,0.85)'
        );

        // Unforgettable Finale Callout Ribbon: "ادخل عالم الذكاء الاصطناعي"
        const ctaAlpha = easeOutBack(clamp((localT - 0.68) / 0.72));
        if (ctaAlpha > 0.02) {
          ctx.save();
          ctx.translate(WIDTH / 2, 476);
          ctx.scale(0.86 + ctaAlpha * 0.14, 0.86 + ctaAlpha * 0.14);
          ctx.globalAlpha = clamp(ctaAlpha);

          // Glowing portal bar behind the Arabic finale text
          const barW = 730;
          const barH = 92;
          drawRoundedRect(ctx, -barW / 2, -barH / 2, barW, barH, 28);
          const bgBar = ctx.createLinearGradient(-barW / 2, 0, barW / 2, 0);
          bgBar.addColorStop(0, 'rgba(14, 165, 233, 0.35)');
          bgBar.addColorStop(0.5, 'rgba(99, 102, 241, 0.52)');
          bgBar.addColorStop(1, 'rgba(16, 185, 129, 0.38)');
          ctx.fillStyle = bgBar;
          ctx.fill();

          const pulseBorder = 0.65 + 0.35 * Math.sin(time * 5.2);
          ctx.lineWidth = 3;
          ctx.strokeStyle = `rgba(165, 243, 252, ${pulseBorder})`;
          ctx.stroke();

          drawRtlText(
            ctx,
            'ادخل عالم الذكاء الاصطناعي',
            0,
            2,
            '700 50px "Readex Pro", "IBM Plex Sans Arabic", sans-serif',
            '#FFFFFF',
            'center',
            1,
            'rgba(16,185,129,0.75)'
          );
          ctx.restore();
        }

        drawRtlText(
          ctx,
          'حلّل · فكّك · ابنِ · طوّر — عالمك الذكي بانتظارك',
          WIDTH / 2,
          566,
          '600 26px "IBM Plex Sans Arabic", sans-serif',
          '#E0E7FF',
          'center',
          easeOutCubic((localT - 1.15) / 0.55)
        );

        drawRtlText(
          ctx,
          'Team 16 Eye',
          WIDTH / 2,
          622,
          '600 21px "IBM Plex Mono", monospace',
          '#6EE7B7',
          'center',
          easeOutCubic((localT - 1.45) / 0.55)
        );
      }

      // Smooth cross-scene light flash transition
      if (localT < 0.28 && time > 0.3) {
        const flash = (1 - localT / 0.28) * 0.28;
        ctx.save();
        ctx.fillStyle = `rgba(165, 180, 252, ${flash})`;
        ctx.fillRect(0, 0, WIDTH, HEIGHT);
        ctx.restore();
      }

      // Subtle cinema vignette & letterbox sheen
      const vig = ctx.createRadialGradient(WIDTH / 2, HEIGHT / 2, HEIGHT * 0.36, WIDTH / 2, HEIGHT / 2, WIDTH * 0.68);
      vig.addColorStop(0, 'transparent');
      vig.addColorStop(1, 'rgba(0, 0, 0, 0.52)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, WIDTH, HEIGHT);

      // Subtle bottom progress hairline embedded in video frame (also exported to .webm!)
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(0, HEIGHT - 4, WIDTH, 4);
      const progGrad = ctx.createLinearGradient(WIDTH, 0, 0, 0);
      progGrad.addColorStop(0, '#6366F1');
      progGrad.addColorStop(1, '#10B981');
      ctx.fillStyle = progGrad;
      const barW = WIDTH * (time / TOTAL_DURATION);
      ctx.fillRect(WIDTH - barW, HEIGHT - 4, barW, 4);

      void sceneProg;
    },
    []
  );

  // Lightweight adaptive FPS animation loop (rock-solid on mobile Chrome & WebViews)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const isMobile = window.innerWidth < 768;
    const bufferScale = isMobile ? 0.65 : Math.min(window.devicePixelRatio || 1, 1.25);
    canvas.width = Math.round(WIDTH * bufferScale);
    canvas.height = Math.round(HEIGHT * bufferScale);
    ctx.setTransform(bufferScale, 0, 0, bufferScale, 0, 0);

    const minFrameGap = isMobile ? 33 : 16; // 30 FPS mobile, 60 FPS desktop
    let active = true;
    let inView = true;
    let lastDraw = 0;
    lastFrameRef.current = performance.now();

    // Render initial poster frame immediately
    renderFrame(ctx, elapsedRef.current);

    const tick = (now: number) => {
      if (!active || !inView) {
        rafRef.current = null;
        return;
      }

      if (now - lastDraw >= minFrameGap) {
        const dt = Math.min(0.1, (now - lastFrameRef.current) / 1000);
        lastFrameRef.current = now;
        lastDraw = now;

        if (isPlayingRef.current) {
          elapsedRef.current = (elapsedRef.current + dt) % TOTAL_DURATION;
          const scIdx = Math.min(SCENES.length - 1, Math.floor(elapsedRef.current / 4));
          if (scIdx !== lastSceneRef.current) {
            lastSceneRef.current = scIdx;
            setActiveSceneIdx(scIdx);
            playSceneHit(scIdx);
          }
          if (now - lastUiUpdateRef.current >= 150) {
            lastUiUpdateRef.current = now;
            setCurrentTime(elapsedRef.current);
          }
        }

        renderFrame(ctx, elapsedRef.current);
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (!active || !inView || document.hidden || rafRef.current) return;
      lastFrameRef.current = performance.now();
      rafRef.current = requestAnimationFrame(tick);
    };

    const onVisibility = () => {
      if (document.hidden) {
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      } else {
        startLoop();
      }
    };

    const io =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            ([entry]) => {
              inView = entry.isIntersecting;
              if (inView) {
                startLoop();
              } else if (rafRef.current) {
                cancelAnimationFrame(rafRef.current);
                rafRef.current = null;
              }
            },
            { threshold: 0.05 }
          )
        : null;
    if (io) io.observe(canvas);

    document.addEventListener('visibilitychange', onVisibility);
    startLoop();

    return () => {
      active = false;
      io?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
  }, [renderFrame, playSceneHit]);

  useEffect(() => {
    if (!fontsLoaded) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (ctx) renderFrame(ctx, elapsedRef.current);
  }, [fontsLoaded, renderFrame]);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  useEffect(() => {
    return () => {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      audioCtxRef.current?.close().catch(() => {});
    };
  }, []);

  const togglePlay = () => {
    const next = !isPlayingRef.current;
    isPlayingRef.current = next;
    setIsPlaying(next);
    if (next && !isMutedRef.current) {
      const ctx = ensureAudio();
      ctx?.resume().catch(() => {});
    }
  };

  const toggleMute = async () => {
    const nextMuted = !isMutedRef.current;
    isMutedRef.current = nextMuted;
    setIsMuted(nextMuted);

    const ctx = ensureAudio();
    if (ctx) {
      if (!nextMuted && ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
      const master = masterGainRef.current as GainNode | null;
      if (master) {
        master.gain.setTargetAtTime(nextMuted ? 0 : 0.28, ctx.currentTime, 0.08);
      }
      if (!nextMuted) {
        playSceneHit(Math.min(SCENES.length - 1, Math.floor(elapsedRef.current / 4)));
      }
    }
  };

  const seekTo = (sec: number) => {
    const clamped = clamp(sec, 0, TOTAL_DURATION - 0.01);
    elapsedRef.current = clamped;
    setCurrentTime(clamped);
    const scIdx = Math.min(SCENES.length - 1, Math.floor(clamped / 4));
    lastSceneRef.current = scIdx;
    setActiveSceneIdx(scIdx);
    playSceneHit(scIdx);
  };

  const handleReplay = () => {
    seekTo(0);
    if (!isPlayingRef.current) {
      isPlayingRef.current = true;
      setIsPlaying(true);
    }
  };

  const toggleFullscreen = async () => {
    const el = containerRef.current;
    if (!el) return;
    try {
      if (!document.fullscreenElement) {
        await el.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // ignore unsupported fullscreen
    }
  };

  const handleExportVideo = async () => {
    const canvas = canvasRef.current;
    if (!canvas || isExporting || typeof MediaRecorder === 'undefined') return;
    try {
      setIsExporting(true);
      recordedChunksRef.current = [];
      const stream = canvas.captureStream(30);
      if (!isMutedRef.current && audioDestRef.current) {
        audioDestRef.current.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
      }

      const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : 'video/webm';
      const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4_000_000 });
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(recordedChunksRef.current, { type: mime });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'addcat-ai-promo.webm';
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1500);
        setIsExporting(false);
        recorderRef.current = null;
      };

      // Restart from 0 so the exported file is a complete clean promo video
      elapsedRef.current = 0;
      lastSceneRef.current = 0;
      isPlayingRef.current = true;
      setIsPlaying(true);
      setActiveSceneIdx(0);
      recorder.start();
      window.setTimeout(() => {
        if (recorder.state !== 'inactive') {
          recorder.stop();
        }
      }, TOTAL_DURATION * 1000 + 250);
    } catch {
      setIsExporting(false);
    }
  };

  const progressPct = (currentTime / TOTAL_DURATION) * 100;

  return (
    <section
      ref={containerRef}
      className="relative rounded-2xl overflow-hidden border border-zinc-600/45 bg-[#05050A] shadow-2xl group"
    >
      {/* Top Floating Subtle Label */}
      <div className="pointer-events-none absolute top-3 right-3 left-3 z-20 flex items-center justify-between gap-2">
        <div className="px-3 py-1 rounded-full bg-black/55 backdrop-blur-md border border-white/15 text-[11px] font-medium text-zinc-100 flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          <span>العرض الترويجي الرسمي · {SCENES[activeSceneIdx].label}</span>
        </div>

        {onSelectView && (
          <button
            type="button"
            onClick={() => onSelectView('builder')}
            className="pointer-events-auto hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-zinc-200 dark:text-zinc-950 text-white text-[11px] font-semibold backdrop-blur transition-colors cursor-pointer"
          >
            جرّب الاستوديو الآن
            <ArrowLeft className="w-3 h-3" />
          </button>
        )}
      </div>

      {/* Crisp 16:9 Cinema Canvas */}
      <div className="relative aspect-video w-full bg-[#05050A]">
        <canvas
          ref={canvasRef}
          onClick={togglePlay}
          className="w-full h-full block cursor-pointer"
          aria-label="فيديو ترويجي لمنصة Add كات اي اي"
        />

        {/* Subtle Center Play Indicator when paused */}
        {!isPlaying && (
          <button
            type="button"
            onClick={togglePlay}
            aria-label="تشغيل الفيديو"
            className="absolute inset-0 flex items-center justify-center bg-black/35 cursor-pointer"
          >
            <div className="w-16 h-16 rounded-full bg-white/95 text-zinc-950 flex items-center justify-center shadow-2xl">
              <Play className="w-7 h-7 fill-current -mr-0.5" />
            </div>
          </button>
        )}

        {/* Interactive Portal CTA overlay during Finale */}
        {onSelectView && activeSceneIdx === 5 && (
          <button
            type="button"
            onClick={() => onSelectView('room')}
            className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-zinc-200 dark:text-zinc-950 text-white text-xs sm:text-sm font-bold shadow-lg hover:scale-105 transition-transform cursor-pointer"
          >
            <span>ادخل عالم الذكاء الاصطناعي</span>
            <ArrowLeft className="w-4 h-4" />
          </button>
        )}

        {/* Recording export indicator */}
        {isExporting && (
          <div className="absolute top-12 left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 rounded-full bg-rose-600/90 text-white text-xs font-medium inline-flex items-center gap-2 shadow-lg">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            جاري تسجيل وتصدير الفيديو... ({formatSec(currentTime)} / {formatSec(TOTAL_DURATION)})
          </div>
        )}
      </div>

      {/* Cinema Control Bar */}
      <div className="px-3.5 sm:px-4 py-2.5 bg-[#090910]/95 border-t border-white/10 space-y-2">
        {/* Clickable 6-Scene Timeline Scrubber */}
        <div
          className="relative h-2 rounded-full bg-white/10 cursor-pointer overflow-hidden flex gap-0.5"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            // RTL visual bar: right edge is 0s, left edge is TOTAL_DURATION
            const ratio = clamp((rect.right - e.clientX) / rect.width);
            seekTo(ratio * TOTAL_DURATION);
          }}
          role="slider"
          aria-label="شريط وقت الفيديو"
          aria-valuemin={0}
          aria-valuemax={TOTAL_DURATION}
          aria-valuenow={Math.round(currentTime)}
        >
          <div
            className="absolute inset-y-0 right-0 bg-zinc-200 rounded-full transition-[width] duration-75"
            style={{ width: `${progressPct}%` }}
          />
          {SCENES.map((sc, i) =>
            i === 0 ? null : (
              <div
                key={sc.id}
                className="absolute inset-y-0 w-[2px] bg-[#090910] z-10"
                style={{ right: `${(sc.start / TOTAL_DURATION) * 100}%` }}
              />
            )
          )}
        </div>

        {/* Bottom Controls Row */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'إيقاف مؤقت' : 'تشغيل'}
              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer transition-colors"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={handleReplay}
              aria-label="إعادة التشغيل"
              className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-300 hover:text-white cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void toggleMute()}
              aria-label={isMuted ? 'تشغيل الصوت' : 'كتم الصوت'}
              className={`px-2 py-1 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                isMuted
                  ? 'bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-zinc-200 dark:text-zinc-950 text-white'
                  : 'bg-white/10 hover:bg-white/20 text-emerald-300'
              }`}
            >
              {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{isMuted ? 'شغّل الصوت' : 'الصوت نشط'}</span>
            </button>
            <span className="text-[11px] font-mono tabular-nums text-zinc-400 mr-1" dir="ltr">
              {formatSec(currentTime)} / {formatSec(TOTAL_DURATION)}
            </span>
          </div>

          {/* Scene Quick-Jump Labels (desktop) */}
          <div className="hidden lg:flex items-center gap-1">
            {SCENES.map((sc, i) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => seekTo(sc.start)}
                className={`px-2 py-0.5 rounded text-[11px] cursor-pointer transition-colors ${
                  activeSceneIdx === i
                    ? 'bg-white/15 text-white font-semibold'
                    : 'text-zinc-500 hover:text-zinc-200'
                }`}
              >
                {sc.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={isExporting}
              onClick={() => void handleExportVideo()}
              title="تنزيل الفيديو كملف WebM"
              className="px-2.5 py-1 rounded-lg border border-white/15 bg-white/5 hover:bg-white/15 text-zinc-200 text-[11px] font-medium inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer transition-colors"
            >
              {isExporting ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Download className="w-3 h-3" />
              )}
              <span>تنزيل الفيديو</span>
            </button>
            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              aria-label="ملء الشاشة"
              className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-300 hover:text-white cursor-pointer transition-colors"
            >
              {isFullscreen ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
