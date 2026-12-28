export type SakugaStyle = 'sakura' | 'samurai' | 'sunset_anime' | 'midnight_sakuga';

export interface SakugaSceneSpec {
  title: string;
  caption: string;
  beats: string[];
  palette: {
    skyTop: string;
    skyBottom: string;
    sun: string;
    accent: string;
    petal: string;
    ink: string;
  };
  heroAction: 'slash' | 'dash' | 'float' | 'bloom';
  petalCount: number;
  speedLines: boolean;
  impactFlash: boolean;
  energyColor: string;
  aspectRatio: '16:9' | '9:16' | '1:1';
  source?: 'ai' | 'local';
}

function escapeForHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generates a self-contained, 60fps HTML5 Canvas Sakuga / Sakura anime sequence
 * safe to preview inside `<iframe sandbox="allow-scripts" srcDoc={...} />`
 * and ready to download as a standalone `.html` file.
 */
export function buildSakugaSceneHtml(spec: SakugaSceneSpec): string {
  const safeSpecJson = JSON.stringify({
    title: spec.title,
    caption: spec.caption,
    beats: spec.beats,
    palette: spec.palette,
    heroAction: spec.heroAction,
    petalCount: Math.max(40, Math.min(180, spec.petalCount || 95)),
    speedLines: spec.speedLines !== false,
    impactFlash: spec.impactFlash !== false,
    energyColor: spec.energyColor || spec.palette.accent,
  }).replace(/</g, '\\u003c');

  const safeTitle = escapeForHtml(spec.title || 'Sakuga Scene');

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${safeTitle}</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  html,body{width:100%;height:100%;overflow:hidden;background:${spec.palette.ink};font-family:"IBM Plex Sans Arabic",system-ui,sans-serif}
  canvas{display:block;width:100%;height:100%}
  .hud{position:fixed;inset-inline:0;bottom:0;padding:18px 24px;display:flex;justify-content:space-between;align-items:flex-end;pointer-events:none;background:linear-gradient(to top,rgba(0,0,0,0.62),transparent)}
  .meta{color:#fff;max-width:75%}
  .meta h1{font-size:18px;font-weight:700;text-shadow:0 2px 10px rgba(0,0,0,0.55)}
  .meta p{font-size:13px;opacity:.88;margin-top:4px;text-shadow:0 2px 8px rgba(0,0,0,0.55)}
  .beat{color:#fff;font-size:11px;font-weight:600;opacity:.85;border:1px solid rgba(255,255,255,.3);padding:5px 10px;border-radius:999px;background:rgba(0,0,0,.35)}
</style>
</head>
<body>
<canvas id="c"></canvas>
<div class="hud">
  <div class="meta">
    <h1 id="t"></h1>
    <p id="cap"></p>
  </div>
  <div class="beat" id="beat"></div>
</div>
<script>
(function(){
  const S = ${safeSpecJson};
  const canvas = document.getElementById('c');
  const ctx = canvas.getContext('2d');
  document.getElementById('t').textContent = S.title;
  document.getElementById('cap').textContent = S.caption;
  const beatEl = document.getElementById('beat');

  let W = 1280, H = 720;
  function resize(){
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resize();
  window.addEventListener('resize', resize);

  // Layered cherry blossom petals with 3D tumble physics
  const petals = Array.from({length: S.petalCount}, (_, i) => ({
    x: Math.random() * 1600,
    y: Math.random() * 900,
    vx: 1.4 + Math.random() * 2.6,
    vy: 0.7 + Math.random() * 1.9,
    r: 4 + Math.random() * 8.5,
    rot: Math.random() * Math.PI * 2,
    vrot: (Math.random() - 0.5) * 0.08,
    phase: Math.random() * Math.PI * 2,
    depth: 0.4 + Math.random() * 0.9,
    alt: i % 3 === 0
  }));

  // Radial anime speed lines
  const lines = Array.from({length: 34}, () => ({
    angle: Math.random() * Math.PI * 2,
    len: 0.25 + Math.random() * 0.55,
    speed: 0.8 + Math.random() * 1.4,
    w: 1 + Math.random() * 2.4
  }));

  // Drifting mist clouds
  const clouds = Array.from({length: 7}, (_, i) => ({
    x: (i / 7) * 1.3 - 0.15,
    y: 0.42 + Math.random() * 0.28,
    rx: 0.18 + Math.random() * 0.16,
    ry: 0.045 + Math.random() * 0.04,
    s: 0.008 + Math.random() * 0.01
  }));

  function drawPetal(p, t){
    const wobble = Math.sin(t * 2.6 + p.phase) * 0.7;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot + wobble);
    ctx.scale(Math.max(0.28, Math.abs(Math.cos(t * 2.1 + p.phase))), 1);
    ctx.fillStyle = p.alt ? S.palette.accent : S.palette.petal;
    ctx.globalAlpha = 0.55 + p.depth * 0.35;
    ctx.beginPath();
    ctx.moveTo(0, -p.r);
    ctx.bezierCurveTo(p.r * 0.95, -p.r * 0.55, p.r * 0.75, p.r * 0.85, 0, p.r);
    ctx.bezierCurveTo(-p.r * 0.75, p.r * 0.85, -p.r * 0.95, -p.r * 0.55, 0, -p.r);
    ctx.fill();
    ctx.restore();
  }

  function drawHero(cx, cy, t, cycle, impact){
    ctx.save();
    const leap = S.heroAction === 'float'
      ? Math.sin(t * 1.7) * 18
      : S.heroAction === 'dash'
      ? -Math.abs(Math.sin(t * 3.1)) * 22
      : cycle > 0.32 && cycle < 0.65
      ? -Math.sin(((cycle - 0.32) / 0.33) * Math.PI) * 58
      : 0;
    const xShift = S.heroAction === 'dash' ? Math.sin(t * 1.8) * 90 : (cycle - 0.5) * 45;
    ctx.translate(cx + xShift, cy + leap);

    const lean = S.heroAction === 'dash' ? 0.42 : S.heroAction === 'slash' ? (cycle > 0.42 && cycle < 0.7 ? 0.32 : -0.18) : 0.08;
    ctx.rotate(lean);

    // Flowing anime scarf / haori ribbon
    ctx.strokeStyle = S.palette.accent;
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-6, -74);
    ctx.bezierCurveTo(
      -55, -80 + Math.sin(t * 6.5) * 18,
      -105, -52 + Math.cos(t * 5.2) * 26,
      -155, -62 + Math.sin(t * 7.5 + 1.2) * 24
    );
    ctx.stroke();

    // Silhouette figure
    ctx.fillStyle = S.palette.ink;
    // Cloak/body
    ctx.beginPath();
    ctx.moveTo(-18, -70);
    ctx.lineTo(18, -70);
    ctx.quadraticCurveTo(36, -10, 44, 48);
    ctx.lineTo(-42, 48);
    ctx.quadraticCurveTo(-28, -5, -18, -70);
    ctx.fill();
    // Head
    ctx.beginPath();
    ctx.arc(0, -90, 18, 0, Math.PI * 2);
    ctx.fill();
    // Subtle glowing eye glint during impact
    if (impact > 0.1) {
      ctx.fillStyle = S.energyColor;
      ctx.beginPath();
      ctx.ellipse(8, -92, 6 + impact * 12, 2.2, -0.15, 0, Math.PI * 2);
      ctx.fill();
    }

    // Katana / Sakuga blade arc
    if (S.heroAction === 'slash' || S.heroAction === 'dash') {
      const swing = (cycle > 0.38 && cycle < 0.72) ? ((cycle - 0.38) / 0.34) : 0;
      ctx.save();
      ctx.translate(10, -56);
      ctx.rotate(-1.35 + swing * 2.55);
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(118, 0);
      ctx.stroke();
      ctx.strokeStyle = S.energyColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(10, 0);
      ctx.lineTo(118, 0);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();

    // Dramatic sweeping Sakuga energy slash crescent
    if ((S.heroAction === 'slash' || S.heroAction === 'bloom') && impact > 0.05) {
      ctx.save();
      ctx.translate(cx + xShift, cy + leap - 36);
      ctx.rotate(S.heroAction === 'slash' ? -0.35 : 0);
      const r = 135 + (1 - impact) * 140;
      ctx.globalAlpha = impact * 0.92;
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 10 * impact;
      ctx.beginPath();
      ctx.arc(0, 0, r, -Math.PI * 0.72, Math.PI * 0.35);
      ctx.stroke();

      ctx.strokeStyle = S.energyColor;
      ctx.lineWidth = 24 * impact;
      ctx.globalAlpha = impact * 0.38;
      ctx.beginPath();
      ctx.arc(0, 0, r, -Math.PI * 0.78, Math.PI * 0.42);
      ctx.stroke();
      ctx.restore();
    }
  }

  let start = performance.now();
  function frame(now){
    const t = (now - start) / 1000;
    const cycle = (t % 4.8) / 4.8; // 4.8s cinematic Sakuga loop
    const beatIdx = Math.min(S.beats.length - 1, Math.floor(cycle * S.beats.length));
    beatEl.textContent = S.beats[beatIdx] || '';

    // Impact frame peak around cycle 0.44..0.60
    const impact = cycle > 0.42 && cycle < 0.66
      ? Math.sin(((cycle - 0.42) / 0.24) * Math.PI)
      : 0;

    // Subtle Sakuga camera shake on impact
    const shake = impact > 0.35 ? (impact - 0.35) * 14 : 0;
    ctx.save();
    if (shake > 0) {
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    }

    // Sky gradient
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, S.palette.skyTop);
    sky.addColorStop(1, S.palette.skyBottom);
    ctx.fillStyle = sky;
    ctx.fillRect(-20, -20, W + 40, H + 40);

    // Radiant anime sun / moon
    const sunX = W * 0.5;
    const sunY = H * 0.44;
    const sunR = Math.min(W, H) * 0.19;
    const halo = ctx.createRadialGradient(sunX, sunY, sunR * 0.2, sunX, sunY, sunR * 2.4);
    halo.addColorStop(0, S.palette.sun);
    halo.addColorStop(0.45, S.palette.accent + '66');
    halo.addColorStop(1, 'transparent');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR * 2.4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = S.palette.sun;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
    ctx.fill();

    // Soft anime mist bands
    clouds.forEach((c) => {
      const cx = (((c.x + t * c.s) % 1.35) - 0.18) * W;
      ctx.fillStyle = S.palette.petal;
      ctx.globalAlpha = 0.14;
      ctx.beginPath();
      ctx.ellipse(cx, c.y * H, c.rx * W, c.ry * H, 0, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;

    // Distant Mount-Fuji-style ridge silhouette
    ctx.fillStyle = S.palette.ink;
    ctx.globalAlpha = 0.45;
    ctx.beginPath();
    ctx.moveTo(0, H);
    ctx.lineTo(0, H * 0.68);
    ctx.lineTo(W * 0.24, H * 0.54);
    ctx.lineTo(W * 0.44, H * 0.63);
    ctx.lineTo(W * 0.66, H * 0.48);
    ctx.lineTo(W * 0.85, H * 0.6);
    ctx.lineTo(W, H * 0.56);
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;

    // Sweeping foreground ground & blooming sakura branch
    ctx.fillStyle = S.palette.ink;
    ctx.beginPath();
    ctx.moveTo(0, H);
    ctx.lineTo(0, H * 0.78);
    ctx.quadraticCurveTo(W * 0.5, H * 0.71, W, H * 0.8);
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();

    // Radial Sakuga speed lines during impact
    if (S.speedLines && impact > 0.08) {
      ctx.save();
      ctx.translate(sunX, H * 0.6);
      ctx.strokeStyle = '#FFFFFF';
      ctx.globalAlpha = impact * 0.55;
      lines.forEach((l) => {
        const inner = Math.min(W, H) * (0.28 + Math.sin(t * 20 + l.angle) * 0.04);
        const outer = Math.max(W, H) * (0.6 + l.len * 0.5);
        ctx.lineWidth = l.w;
        ctx.beginPath();
        ctx.moveTo(Math.cos(l.angle) * inner, Math.sin(l.angle) * inner);
        ctx.lineTo(Math.cos(l.angle) * outer, Math.sin(l.angle) * outer);
        ctx.stroke();
      });
      ctx.restore();
    }

    // Center silhouette hero
    drawHero(W * 0.5, H * 0.72, t, cycle, impact);

    // Sakura petals (gust faster during impact!)
    const gust = 1 + impact * 2.6;
    petals.forEach((p) => {
      p.x -= p.vx * p.depth * gust;
      p.y += p.vy * p.depth * (0.85 + impact * 0.5);
      p.rot += p.vrot * gust;
      if (p.x < -30) { p.x = W + 30; p.y = Math.random() * H; }
      if (p.y > H + 30) { p.y = -20; p.x = Math.random() * W * 1.15; }
      drawPetal(p, t);
    });

    // Brief classic anime impact flash
    if (S.impactFlash && impact > 0.88) {
      ctx.fillStyle = '#FFFFFF';
      ctx.globalAlpha = (impact - 0.88) * 3.2;
      ctx.fillRect(-20, -20, W + 40, H + 40);
      ctx.globalAlpha = 1;
    }

    ctx.restore();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
</script>
</body>
</html>`;
}
