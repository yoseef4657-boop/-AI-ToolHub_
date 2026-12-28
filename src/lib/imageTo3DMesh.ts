import * as THREE from 'three';

export type Real3DMode = 'balloon' | 'relief' | 'extrude';
export type RigPreset = 'humanoid' | 'creature' | 'prop';
export type MaterialFinish = 'original' | 'figure' | 'metal' | 'clay';
export type AnimPreset =
  | 'none'
  | 'idle'
  | 'walk'
  | 'wave'
  | 'sakura_dash'
  | 'blade_slash'
  | 'power_up'
  | 'custom';

export interface CustomAnimTrackSpec {
  bone: string;
  times: number[];
  rotations: Array<[number, number, number]>;
}

export interface CustomAnimClipSpec {
  name: string;
  summary?: string;
  duration: number;
  sakuraBurst?: boolean;
  accentColor?: string;
  tracks: CustomAnimTrackSpec[];
}

export interface ReconstructOptions {
  mode: Real3DMode;
  rigPreset: RigPreset;
  materialFinish: MaterialFinish;
  removeBg: boolean;
  bgTolerance: number; // 8..95
  depthStrength: number; // 0.2..1.4
  detailStrength: number; // 0..1.0
  roughness: number; // 0.05..1
  metalness: number; // 0..1
  wireframe: boolean;
  isSoftwareGl?: boolean;
  maxAnisotropy?: number;
}

export interface ReconstructStats {
  triangles: number;
  vertices: number;
  bonesCount: number;
  foregroundRatio: number;
  hasAlpha: boolean;
}

export interface BuiltRigResult {
  exportRoot: THREE.Group;
  skinnedMesh: THREE.SkinnedMesh;
  bones: THREE.Bone[];
  boneMap: Record<string, THREE.Bone>;
  animations: THREE.AnimationClip[];
  stats: ReconstructStats;
}

function rgbDist(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number
): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(0.299 * dr * dr + 0.587 * dg * dg + 0.114 * db * db);
}

function buildForegroundMask(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  removeBg: boolean,
  bgTolerance: number
): { mask: Uint8Array; hasAlpha: boolean } {
  const count = w * h;
  const mask = new Uint8Array(count);

  if (!removeBg) {
    mask.fill(1);
    return { mask, hasAlpha: false };
  }

  let transparentCount = 0;
  for (let i = 0; i < count; i += 1) {
    if (rgba[i * 4 + 3] < 120) transparentCount += 1;
  }
  const hasAlpha = transparentCount > count * 0.03;

  if (hasAlpha) {
    for (let i = 0; i < count; i += 1) {
      mask[i] = rgba[i * 4 + 3] >= 120 ? 1 : 0;
    }
    return { mask, hasAlpha: true };
  }

  const samples: Array<[number, number, number]> = [];
  const stepX = Math.max(1, Math.floor(w / 28));
  const stepY = Math.max(1, Math.floor(h / 28));
  for (let x = 0; x < w; x += stepX) {
    const t = x * 4;
    const b = ((h - 1) * w + x) * 4;
    samples.push([rgba[t], rgba[t + 1], rgba[t + 2]]);
    samples.push([rgba[b], rgba[b + 1], rgba[b + 2]]);
  }
  for (let y = 0; y < h; y += stepY) {
    const l = y * w * 4;
    const r = (y * w + (w - 1)) * 4;
    samples.push([rgba[l], rgba[l + 1], rgba[l + 2]]);
    samples.push([rgba[r], rgba[r + 1], rgba[r + 2]]);
  }

  const rs = samples.map((s) => s[0]).sort((a, b) => a - b);
  const gs = samples.map((s) => s[1]).sort((a, b) => a - b);
  const bs = samples.map((s) => s[2]).sort((a, b) => a - b);
  const mid = Math.floor(samples.length / 2);
  const bgR = rs[mid] ?? 255;
  const bgG = gs[mid] ?? 255;
  const bgB = bs[mid] ?? 255;

  const isBg = new Uint8Array(count);
  const queue = new Int32Array(count);
  let head = 0;
  let tail = 0;

  const trySeed = (x: number, y: number) => {
    const idx = y * w + x;
    if (isBg[idx]) return;
    const p = idx * 4;
    if (rgbDist(rgba[p], rgba[p + 1], rgba[p + 2], bgR, bgG, bgB) <= bgTolerance) {
      isBg[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < w; x += 1) {
    trySeed(x, 0);
    trySeed(x, h - 1);
  }
  for (let y = 1; y < h - 1; y += 1) {
    trySeed(0, y);
    trySeed(w - 1, y);
  }

  while (head < tail) {
    const curr = queue[head++];
    const cx = curr % w;
    const cy = Math.floor(curr / w);
    const cp = curr * 4;
    const cr = rgba[cp];
    const cg = rgba[cp + 1];
    const cb = rgba[cp + 2];

    const neighbors = [
      cx > 0 ? curr - 1 : -1,
      cx < w - 1 ? curr + 1 : -1,
      cy > 0 ? curr - w : -1,
      cy < h - 1 ? curr + w : -1,
    ];

    for (let k = 0; k < 4; k += 1) {
      const nIdx = neighbors[k];
      if (nIdx < 0 || isBg[nIdx]) continue;
      const np = nIdx * 4;
      const distGlobal = rgbDist(rgba[np], rgba[np + 1], rgba[np + 2], bgR, bgG, bgB);
      const distLocal = rgbDist(rgba[np], rgba[np + 1], rgba[np + 2], cr, cg, cb);
      if (distGlobal <= bgTolerance * 1.16 || (distLocal <= 10 && distGlobal <= bgTolerance * 1.65)) {
        isBg[nIdx] = 1;
        queue[tail++] = nIdx;
      }
    }
  }

  let fgCount = 0;
  for (let i = 0; i < count; i += 1) {
    const isFg = isBg[i] === 0 ? 1 : 0;
    mask[i] = isFg;
    fgCount += isFg;
  }

  if (fgCount < count * 0.03) {
    mask.fill(1);
  }

  return { mask, hasAlpha: false };
}

function computeDistanceField(mask: Uint8Array, w: number, h: number): Float32Array {
  const INF = 1e6;
  const dist = new Float32Array(w * h);

  for (let i = 0; i < w * h; i += 1) {
    dist[i] = mask[i] ? INF : 0;
  }

  for (let x = 0; x < w; x += 1) {
    if (mask[x]) dist[x] = 1;
    if (mask[(h - 1) * w + x]) dist[(h - 1) * w + x] = 1;
  }
  for (let y = 0; y < h; y += 1) {
    if (mask[y * w]) dist[y * w] = 1;
    if (mask[y * w + (w - 1)]) dist[y * w + (w - 1)] = 1;
  }

  const DIAG = 1.41421356;

  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const idx = y * w + x;
      if (!mask[idx]) continue;
      let d = dist[idx];
      d = Math.min(d, dist[idx - 1] + 1);
      d = Math.min(d, dist[idx - w] + 1);
      d = Math.min(d, dist[idx - w - 1] + DIAG);
      d = Math.min(d, dist[idx - w + 1] + DIAG);
      dist[idx] = d;
    }
  }

  let maxDist = 0;
  for (let y = h - 2; y >= 1; y -= 1) {
    for (let x = w - 2; x >= 1; x -= 1) {
      const idx = y * w + x;
      if (!mask[idx]) continue;
      let d = dist[idx];
      d = Math.min(d, dist[idx + 1] + 1);
      d = Math.min(d, dist[idx + w] + 1);
      d = Math.min(d, dist[idx + w + 1] + DIAG);
      d = Math.min(d, dist[idx + w - 1] + DIAG);
      dist[idx] = d;
      if (d > maxDist) maxDist = d;
    }
  }

  const inv = maxDist > 0.0001 ? 1 / maxDist : 1;
  for (let i = 0; i < dist.length; i += 1) {
    dist[i] = Math.min(1, Math.max(0, dist[i] * inv));
  }

  return dist;
}

function smoothField(
  src: Float32Array,
  mask: Uint8Array,
  w: number,
  h: number,
  passes: number
): Float32Array {
  let curr = new Float32Array(src);
  let next = new Float32Array(src.length);

  for (let p = 0; p < passes; p += 1) {
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const idx = y * w + x;
        if (!mask[idx]) {
          next[idx] = 0;
          continue;
        }
        let sum = 0;
        let wt = 0;
        for (let dy = -1; dy <= 1; dy += 1) {
          const ny = y + dy;
          if (ny < 0 || ny >= h) continue;
          for (let dx = -1; dx <= 1; dx += 1) {
            const nx = x + dx;
            if (nx < 0 || nx >= w) continue;
            const nIdx = ny * w + nx;
            const k = dx === 0 && dy === 0 ? 4 : dx === 0 || dy === 0 ? 2 : 1;
            sum += curr[nIdx] * k;
            wt += k;
          }
        }
        next[idx] = wt > 0 ? sum / wt : curr[idx];
      }
    }
    const tmp = curr;
    curr = next;
    next = tmp;
  }

  return curr;
}

function buildNormalMapTexture(
  heightField: Float32Array,
  w: number,
  h: number,
  strength: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const imgData = ctx.createImageData(w, h);
    const out = imgData.data;
    const scale = Math.max(2.5, strength * 14);
    for (let y = 0; y < h; y += 1) {
      const ym = Math.max(0, y - 1);
      const yp = Math.min(h - 1, y + 1);
      for (let x = 0; x < w; x += 1) {
        const xm = Math.max(0, x - 1);
        const xp = Math.min(w - 1, x + 1);
        const dx = (heightField[y * w + xp] - heightField[y * w + xm]) * scale;
        const dy = (heightField[yp * w + x] - heightField[ym * w + x]) * scale;
        let nx = -dx;
        let ny = dy;
        let nz = 1.0;
        const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
        nx /= len;
        ny /= len;
        nz /= len;
        const p = (y * w + x) * 4;
        out[p] = Math.round((nx * 0.5 + 0.5) * 255);
        out[p + 1] = Math.round((ny * 0.5 + 0.5) * 255);
        out[p + 2] = Math.round((nz * 0.5 + 0.5) * 255);
        out[p + 3] = 255;
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

interface BoneDef {
  name: string;
  parent: string | null;
  pos: [number, number, number]; // world-space normalized coords relative to model bounds
}

function getRigDefinitions(preset: RigPreset, box: THREE.Box3): BoneDef[] {
  const min = box.min;
  const size = box.getSize(new THREE.Vector3());
  const cx = (min.x + box.max.x) * 0.5;
  const cz = (min.z + box.max.z) * 0.5;
  const w = Math.max(0.4, size.x);
  const h = Math.max(0.6, size.y);
  const py = (t: number) => min.y + h * t;
  const px = (t: number) => cx + w * t;

  if (preset === 'creature') {
    return [
      { name: 'Root', parent: null, pos: [cx, min.y, cz] },
      { name: 'Pelvis', parent: 'Root', pos: [cx, py(0.36), cz] },
      { name: 'Spine_1', parent: 'Pelvis', pos: [cx, py(0.52), cz] },
      { name: 'Spine_2', parent: 'Spine_1', pos: [cx, py(0.68), cz] },
      { name: 'Head', parent: 'Spine_2', pos: [cx, py(0.84), cz] },
      { name: 'Limb_L1', parent: 'Spine_2', pos: [px(-0.28), py(0.62), cz] },
      { name: 'Limb_R1', parent: 'Spine_2', pos: [px(0.28), py(0.62), cz] },
      { name: 'Limb_L2', parent: 'Pelvis', pos: [px(-0.22), py(0.22), cz] },
      { name: 'Limb_R2', parent: 'Pelvis', pos: [px(0.22), py(0.22), cz] },
    ];
  }

  if (preset === 'prop') {
    return [
      { name: 'Root', parent: null, pos: [cx, min.y, cz] },
      { name: 'Base', parent: 'Root', pos: [cx, py(0.22), cz] },
      { name: 'Mid', parent: 'Base', pos: [cx, py(0.48), cz] },
      { name: 'Upper', parent: 'Mid', pos: [cx, py(0.74), cz] },
      { name: 'Tip', parent: 'Upper', pos: [cx, py(0.95), cz] },
    ];
  }

  // Standard Humanoid Rig (Blender / Prisma3D / SFM friendly bone names!)
  return [
    { name: 'Root', parent: null, pos: [cx, min.y, cz] },
    { name: 'Hips', parent: 'Root', pos: [cx, py(0.42), cz] },
    { name: 'Spine', parent: 'Hips', pos: [cx, py(0.56), cz] },
    { name: 'Chest', parent: 'Spine', pos: [cx, py(0.7), cz] },
    { name: 'Neck', parent: 'Chest', pos: [cx, py(0.8), cz] },
    { name: 'Head', parent: 'Neck', pos: [cx, py(0.9), cz] },
    { name: 'Shoulder_L', parent: 'Chest', pos: [px(-0.18), py(0.7), cz] },
    { name: 'UpperArm_L', parent: 'Shoulder_L', pos: [px(-0.32), py(0.62), cz] },
    { name: 'Forearm_L', parent: 'UpperArm_L', pos: [px(-0.44), py(0.48), cz] },
    { name: 'Shoulder_R', parent: 'Chest', pos: [px(0.18), py(0.7), cz] },
    { name: 'UpperArm_R', parent: 'Shoulder_R', pos: [px(0.32), py(0.62), cz] },
    { name: 'Forearm_R', parent: 'UpperArm_R', pos: [px(0.44), py(0.48), cz] },
    { name: 'UpperLeg_L', parent: 'Hips', pos: [px(-0.16), py(0.28), cz] },
    { name: 'LowerLeg_L', parent: 'UpperLeg_L', pos: [px(-0.18), py(0.1), cz] },
    { name: 'UpperLeg_R', parent: 'Hips', pos: [px(0.16), py(0.28), cz] },
    { name: 'LowerLeg_R', parent: 'UpperLeg_R', pos: [px(0.18), py(0.1), cz] },
  ];
}

function pointToSegmentDistSq(
  px: number,
  py: number,
  pz: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const lenSq = abx * abx + aby * aby + abz * abz;
  let t = 0;
  if (lenSq > 1e-8) {
    t = ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / lenSq;
    t = Math.max(0, Math.min(1, t));
  }
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  const cz = az + abz * t;
  const dx = px - cx;
  const dy = py - cy;
  const dz = pz - cz;
  return dx * dx + dy * dy + dz * dz;
}

function buildSkeletonAndWeights(
  geo: THREE.BufferGeometry,
  rigPreset: RigPreset,
  box: THREE.Box3
): { bones: THREE.Bone[]; boneMap: Record<string, THREE.Bone> } {
  const defs = getRigDefinitions(rigPreset, box);
  const bones: THREE.Bone[] = [];
  const boneMap: Record<string, THREE.Bone> = {};
  const worldPosMap = new Map<string, THREE.Vector3>();

  for (const def of defs) {
    const b = new THREE.Bone();
    b.name = def.name;
    const wp = new THREE.Vector3(def.pos[0], def.pos[1], def.pos[2]);
    worldPosMap.set(def.name, wp);

    if (def.parent && boneMap[def.parent]) {
      const parentWp = worldPosMap.get(def.parent)!;
      b.position.copy(wp).sub(parentWp);
      boneMap[def.parent].add(b);
    } else {
      b.position.copy(wp);
    }
    boneMap[def.name] = b;
    bones.push(b);
  }

  // Precompute segment endpoints for smoother inverse-distance skinning (exclude Root)
  const segments: Array<{ boneIdx: number; a: THREE.Vector3; b: THREE.Vector3 }> = [];
  for (let i = 1; i < defs.length; i += 1) {
    const def = defs[i];
    const start = worldPosMap.get(def.name)!;
    // Find first child if any to define bone segment
    const childDef = defs.find((d) => d.parent === def.name);
    const end = childDef ? worldPosMap.get(childDef.name)! : start.clone().add(new THREE.Vector3(0, 0.14, 0));
    segments.push({ boneIdx: i, a: start, b: end });
  }

  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  const vertCount = posAttr.count;
  const skinIndices = new Uint16Array(vertCount * 4);
  const skinWeights = new Float32Array(vertCount * 4);

  const candidates = new Array<{ idx: number; w: number }>(segments.length);

  for (let v = 0; v < vertCount; v += 1) {
    const vx = posAttr.getX(v);
    const vy = posAttr.getY(v);
    const vz = posAttr.getZ(v);

    for (let s = 0; s < segments.length; s += 1) {
      const seg = segments[s];
      const dSq = pointToSegmentDistSq(
        vx,
        vy,
        vz,
        seg.a.x,
        seg.a.y,
        seg.a.z,
        seg.b.x,
        seg.b.y,
        seg.b.z
      );
      const weight = 1 / Math.pow(dSq + 0.035, 2.2);
      candidates[s] = { idx: seg.boneIdx, w: weight };
    }

    candidates.sort((a, b) => b.w - a.w);
    const topK = Math.min(4, candidates.length);
    let sum = 0;
    for (let k = 0; k < topK; k += 1) sum += candidates[k].w;
    if (sum < 1e-8) sum = 1;

    for (let k = 0; k < 4; k += 1) {
      if (k < topK) {
        skinIndices[v * 4 + k] = candidates[k].idx;
        skinWeights[v * 4 + k] = candidates[k].w / sum;
      } else {
        skinIndices[v * 4 + k] = 0;
        skinWeights[v * 4 + k] = 0;
      }
    }
  }

  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

  return { bones, boneMap };
}

function makeQuatTrack(
  boneName: string,
  times: number[],
  eulers: Array<[number, number, number]>
): THREE.QuaternionKeyframeTrack {
  const values: number[] = [];
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  for (const [rx, ry, rz] of eulers) {
    e.set(rx, ry, rz, 'XYZ');
    q.setFromEuler(e);
    values.push(q.x, q.y, q.z, q.w);
  }
  return new THREE.QuaternionKeyframeTrack(`${boneName}.quaternion`, times, values);
}

function buildAnimationClips(rigPreset: RigPreset, boneMap: Record<string, THREE.Bone>): THREE.AnimationClip[] {
  const clips: THREE.AnimationClip[] = [];

  if (rigPreset === 'humanoid') {
    const idleTracks: THREE.KeyframeTrack[] = [];
    if (boneMap.Spine) {
      idleTracks.push(makeQuatTrack('Spine', [0, 1.2, 2.4], [[0, 0, 0], [0.06, 0.03, 0], [0, 0, 0]]));
    }
    if (boneMap.Chest) {
      idleTracks.push(makeQuatTrack('Chest', [0, 1.2, 2.4], [[-0.02, 0, 0], [0.05, 0, 0], [-0.02, 0, 0]]));
    }
    if (boneMap.Head) {
      idleTracks.push(makeQuatTrack('Head', [0, 1.2, 2.4], [[0, -0.08, 0], [0.05, 0.08, 0.03], [0, -0.08, 0]]));
    }
    if (boneMap.UpperArm_L) {
      idleTracks.push(makeQuatTrack('UpperArm_L', [0, 1.2, 2.4], [[0, 0, -0.06], [0.04, 0, -0.14], [0, 0, -0.06]]));
    }
    if (boneMap.UpperArm_R) {
      idleTracks.push(makeQuatTrack('UpperArm_R', [0, 1.2, 2.4], [[0, 0, 0.06], [0.04, 0, 0.14], [0, 0, 0.06]]));
    }
    clips.push(new THREE.AnimationClip('Idle', 2.4, idleTracks));

    const walkTracks: THREE.KeyframeTrack[] = [];
    const t = [0, 0.4, 0.8, 1.2, 1.6];
    if (boneMap.Hips) {
      walkTracks.push(makeQuatTrack('Hips', t, [[0, 0.08, 0], [0.04, 0, 0.04], [0, -0.08, 0], [0.04, 0, -0.04], [0, 0.08, 0]]));
    }
    if (boneMap.UpperLeg_L) {
      walkTracks.push(makeQuatTrack('UpperLeg_L', t, [[0.32, 0, 0], [0, 0, 0], [-0.3, 0, 0], [0, 0, 0], [0.32, 0, 0]]));
    }
    if (boneMap.UpperLeg_R) {
      walkTracks.push(makeQuatTrack('UpperLeg_R', t, [[-0.3, 0, 0], [0, 0, 0], [0.32, 0, 0], [0, 0, 0], [-0.3, 0, 0]]));
    }
    if (boneMap.UpperArm_L) {
      walkTracks.push(makeQuatTrack('UpperArm_L', t, [[-0.28, 0, -0.08], [0, 0, -0.08], [0.28, 0, -0.08], [0, 0, -0.08], [-0.28, 0, -0.08]]));
    }
    if (boneMap.UpperArm_R) {
      walkTracks.push(makeQuatTrack('UpperArm_R', t, [[0.28, 0, 0.08], [0, 0, 0.08], [-0.28, 0, 0.08], [0, 0, 0.08], [0.28, 0, 0.08]]));
    }
    clips.push(new THREE.AnimationClip('Walk', 1.6, walkTracks));

    const waveTracks: THREE.KeyframeTrack[] = [];
    if (boneMap.UpperArm_R) {
      waveTracks.push(makeQuatTrack('UpperArm_R', [0, 0.35, 0.7, 1.05, 1.4], [[0, 0, 0.1], [0, 0, 0.85], [0, 0, 1.1], [0, 0, 0.85], [0, 0, 0.1]]));
    }
    if (boneMap.Forearm_R) {
      waveTracks.push(makeQuatTrack('Forearm_R', [0, 0.35, 0.7, 1.05, 1.4], [[0, 0, 0], [0, 0, 0.45], [0, 0, -0.35], [0, 0, 0.45], [0, 0, 0]]));
    }
    if (boneMap.Head) {
      waveTracks.push(makeQuatTrack('Head', [0, 0.7, 1.4], [[0, 0, 0], [0, -0.15, -0.08], [0, 0, 0]]));
    }
    clips.push(new THREE.AnimationClip('Wave', 1.4, waveTracks));

    // Sakuga 1: Sakura Dash (forward lean, swept-back arms, coiled momentum)
    const dt = [0, 0.22, 0.52, 0.85, 1.2];
    const dashTracks: THREE.KeyframeTrack[] = [];
    if (boneMap.Hips) {
      dashTracks.push(makeQuatTrack('Hips', dt, [[0, 0, 0], [0.22, 0.14, 0], [0.34, -0.1, 0.04], [0.24, 0.08, -0.04], [0, 0, 0]]));
    }
    if (boneMap.Spine) {
      dashTracks.push(makeQuatTrack('Spine', dt, [[0, 0, 0], [0.32, 0, 0], [0.42, 0.06, 0], [0.28, -0.04, 0], [0, 0, 0]]));
    }
    if (boneMap.Chest) {
      dashTracks.push(makeQuatTrack('Chest', dt, [[0, 0, 0], [0.18, 0.08, 0], [0.22, -0.08, 0], [0.15, 0.04, 0], [0, 0, 0]]));
    }
    if (boneMap.Head) {
      dashTracks.push(makeQuatTrack('Head', dt, [[0, 0, 0], [-0.28, 0, 0], [-0.36, 0.08, 0], [-0.22, -0.06, 0], [0, 0, 0]]));
    }
    if (boneMap.UpperArm_L) {
      dashTracks.push(makeQuatTrack('UpperArm_L', dt, [[0, 0, -0.08], [-0.75, 0.2, -0.35], [-0.95, 0.15, -0.45], [-0.7, 0.1, -0.3], [0, 0, -0.08]]));
    }
    if (boneMap.UpperArm_R) {
      dashTracks.push(makeQuatTrack('UpperArm_R', dt, [[0, 0, 0.08], [-0.75, -0.2, 0.35], [-0.95, -0.15, 0.45], [-0.7, -0.1, 0.3], [0, 0, 0.08]]));
    }
    if (boneMap.UpperLeg_L) {
      dashTracks.push(makeQuatTrack('UpperLeg_L', dt, [[0, 0, 0], [0.55, 0, 0], [-0.45, 0, 0], [0.48, 0, 0], [0, 0, 0]]));
    }
    if (boneMap.UpperLeg_R) {
      dashTracks.push(makeQuatTrack('UpperLeg_R', dt, [[0, 0, 0], [-0.45, 0, 0], [0.55, 0, 0], [-0.4, 0, 0], [0, 0, 0]]));
    }
    clips.push(new THREE.AnimationClip('SakuraDash', 1.2, dashTracks));

    // Sakuga 2: Blade Slash (anticipation -> snappy slash impact -> follow-through)
    const st = [0, 0.32, 0.48, 0.78, 1.35];
    const slashTracks: THREE.KeyframeTrack[] = [];
    if (boneMap.Hips) {
      slashTracks.push(makeQuatTrack('Hips', st, [[0, 0, 0], [0.16, -0.42, 0], [-0.14, 0.48, 0.08], [-0.08, 0.35, 0.05], [0, 0, 0]]));
    }
    if (boneMap.Spine) {
      slashTracks.push(makeQuatTrack('Spine', st, [[0, 0, 0], [-0.24, -0.35, -0.06], [0.36, 0.45, 0.1], [0.22, 0.25, 0.05], [0, 0, 0]]));
    }
    if (boneMap.Chest) {
      slashTracks.push(makeQuatTrack('Chest', st, [[0, 0, 0], [-0.18, -0.28, 0], [0.28, 0.38, 0.08], [0.14, 0.2, 0], [0, 0, 0]]));
    }
    if (boneMap.UpperArm_R) {
      slashTracks.push(makeQuatTrack('UpperArm_R', st, [[0, 0, 0.12], [-0.85, 0.45, 1.48], [1.05, -0.85, 0.18], [0.75, -0.6, 0.38], [0, 0, 0.12]]));
    }
    if (boneMap.Forearm_R) {
      slashTracks.push(makeQuatTrack('Forearm_R', st, [[0, 0, 0], [0, 0, 0.75], [-0.35, 0, -0.55], [-0.2, 0, -0.25], [0, 0, 0]]));
    }
    if (boneMap.UpperArm_L) {
      slashTracks.push(makeQuatTrack('UpperArm_L', st, [[0, 0, -0.12], [0.35, 0.2, -0.75], [-0.45, -0.25, -0.95], [-0.22, -0.1, -0.5], [0, 0, -0.12]]));
    }
    if (boneMap.Head) {
      slashTracks.push(makeQuatTrack('Head', st, [[0, 0, 0], [0.12, 0.4, 0], [-0.08, -0.45, -0.06], [0, -0.22, 0], [0, 0, 0]]));
    }
    clips.push(new THREE.AnimationClip('BladeSlash', 1.35, slashTracks));

    // Sakuga 3: Power Up (deep charge crouch -> explosive skyward flare)
    const pt = [0, 0.55, 0.85, 1.4, 1.9];
    const powerTracks: THREE.KeyframeTrack[] = [];
    if (boneMap.Hips) {
      powerTracks.push(makeQuatTrack('Hips', pt, [[0, 0, 0], [0.28, 0, 0], [-0.2, 0, 0], [-0.14, 0, 0], [0, 0, 0]]));
    }
    if (boneMap.Spine) {
      powerTracks.push(makeQuatTrack('Spine', pt, [[0, 0, 0], [0.38, 0, 0], [-0.28, 0, 0], [-0.18, 0, 0], [0, 0, 0]]));
    }
    if (boneMap.Head) {
      powerTracks.push(makeQuatTrack('Head', pt, [[0, 0, 0], [0.32, 0, 0], [-0.42, 0, 0], [-0.25, 0, 0], [0, 0, 0]]));
    }
    if (boneMap.UpperArm_L) {
      powerTracks.push(makeQuatTrack('UpperArm_L', pt, [[0, 0, -0.1], [0.55, 0.35, -0.55], [-0.35, -0.25, -1.25], [-0.25, -0.15, -1.1], [0, 0, -0.1]]));
    }
    if (boneMap.UpperArm_R) {
      powerTracks.push(makeQuatTrack('UpperArm_R', pt, [[0, 0, 0.1], [0.55, -0.35, 0.55], [-0.35, 0.25, 1.25], [-0.25, 0.15, 1.1], [0, 0, 0.1]]));
    }
    if (boneMap.Forearm_L) {
      powerTracks.push(makeQuatTrack('Forearm_L', pt, [[0, 0, 0], [0, 0, -0.8], [0, 0, 0.2], [0, 0, 0.15], [0, 0, 0]]));
    }
    if (boneMap.Forearm_R) {
      powerTracks.push(makeQuatTrack('Forearm_R', pt, [[0, 0, 0], [0, 0, 0.8], [0, 0, -0.2], [0, 0, -0.15], [0, 0, 0]]));
    }
    clips.push(new THREE.AnimationClip('PowerUp', 1.9, powerTracks));
    return clips;
  }

  // Creature / Prop flexible clips
  const primary = boneMap.Spine_1 || boneMap.Mid;
  const secondary = boneMap.Head || boneMap.Upper || boneMap.Tip;
  const idleTracks: THREE.KeyframeTrack[] = [];
  if (primary) {
    idleTracks.push(makeQuatTrack(primary.name, [0, 1, 2], [[0, 0, 0], [0.06, 0.12, 0.05], [0, 0, 0]]));
  }
  if (secondary) {
    idleTracks.push(makeQuatTrack(secondary.name, [0, 1, 2], [[0, 0, 0], [0.08, -0.16, -0.06], [0, 0, 0]]));
  }
  clips.push(new THREE.AnimationClip('Idle', 2.0, idleTracks));

  const walkTracks: THREE.KeyframeTrack[] = [];
  if (primary) {
    walkTracks.push(makeQuatTrack(primary.name, [0, 0.4, 0.8, 1.2], [[0, 0, -0.14], [0.1, 0, 0], [0, 0, 0.14], [0, 0, -0.14]]));
  }
  if (secondary) {
    walkTracks.push(makeQuatTrack(secondary.name, [0, 0.4, 0.8, 1.2], [[0, 0, 0.18], [-0.08, 0.14, 0], [0, 0, -0.18], [0, 0, 0.18]]));
  }
  clips.push(new THREE.AnimationClip('Walk', 1.2, walkTracks));

  const waveTracks: THREE.KeyframeTrack[] = [];
  if (secondary) {
    waveTracks.push(makeQuatTrack(secondary.name, [0, 0.35, 0.7, 1.05, 1.4], [[0, 0, 0], [0, 0, 0.35], [0, 0, -0.35], [0, 0, 0.35], [0, 0, 0]]));
  }
  clips.push(new THREE.AnimationClip('Wave', 1.4, waveTracks));

  // Sakuga dynamic clips for creature/prop
  if (primary || secondary) {
    const dt = [0, 0.28, 0.6, 1.1];
    const dashTracks: THREE.KeyframeTrack[] = [];
    if (primary) dashTracks.push(makeQuatTrack(primary.name, dt, [[0, 0, 0], [0.35, 0.2, 0], [-0.12, -0.25, 0.12], [0, 0, 0]]));
    if (secondary) dashTracks.push(makeQuatTrack(secondary.name, dt, [[0, 0, 0], [-0.3, -0.2, 0], [0.22, 0.35, -0.15], [0, 0, 0]]));
    clips.push(new THREE.AnimationClip('SakuraDash', 1.1, dashTracks));
    clips.push(new THREE.AnimationClip('BladeSlash', 1.1, dashTracks));
    clips.push(new THREE.AnimationClip('PowerUp', 1.1, dashTracks));
  }

  return clips;
}

/**
 * Converts an AI-directed Sakuga choreography JSON (from /api/ai/generate-animation)
 * into a native Three.js AnimationClip that plays live and exports inside GLB.
 */
export function buildCustomAnimationClip(
  spec: CustomAnimClipSpec,
  boneMap: Record<string, THREE.Bone>
): THREE.AnimationClip | null {
  const tracks: THREE.KeyframeTrack[] = [];
  for (const t of spec.tracks) {
    if (!boneMap[t.bone]) continue;
    if (!t.times || !t.rotations || t.times.length < 2 || t.times.length !== t.rotations.length) continue;
    tracks.push(makeQuatTrack(t.bone, t.times, t.rotations));
  }
  if (tracks.length === 0) return null;
  const safeName = (spec.name || 'CustomSakuga').replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 40) || 'CustomSakuga';
  return new THREE.AnimationClip(safeName, Math.max(0.8, spec.duration || 2.0), tracks);
}

/**
 * Generates a real, smooth, watertight, RIGGED 3D SkinnedMesh (bones + weights + animation clips!)
 * compatible with Prisma3D, Blender (GLB), and Source Filmmaker (SMD).
 */
export function buildRealImage3DGroup(
  img: HTMLImageElement,
  opts: ReconstructOptions
): BuiltRigResult {
  const aspect = Math.max(0.35, Math.min(2.6, img.naturalWidth / Math.max(1, img.naturalHeight)));
  const maxGrid = opts.isSoftwareGl ? 70 : 116;
  const gridW = aspect >= 1 ? maxGrid : Math.max(30, Math.round(maxGrid * aspect));
  const gridH = aspect >= 1 ? Math.max(30, Math.round(maxGrid / aspect)) : maxGrid;

  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = gridW;
  sampleCanvas.height = gridH;
  const sCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
  const rgba = new Uint8ClampedArray(gridW * gridH * 4);

  if (sCtx) {
    sCtx.drawImage(img, 0, 0, gridW, gridH);
    rgba.set(sCtx.getImageData(0, 0, gridW, gridH).data);
  }

  const { mask, hasAlpha } = buildForegroundMask(
    rgba,
    gridW,
    gridH,
    opts.removeBg,
    opts.bgTolerance
  );

  let fgCount = 0;
  for (let i = 0; i < mask.length; i += 1) fgCount += mask[i];
  const foregroundRatio = fgCount / mask.length;

  const lum = new Float32Array(gridW * gridH);
  for (let i = 0; i < gridW * gridH; i += 1) {
    lum[i] = (0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]) / 255;
  }
  const lumSmooth = smoothField(lum, mask, gridW, gridH, 2);

  const distRaw = computeDistanceField(mask, gridW, gridH);
  const distSmooth = smoothField(distRaw, mask, gridW, gridH, opts.mode === 'balloon' ? 4 : 2);

  const height = 2.45;
  const width = height * aspect;
  const baseAmp = Math.max(0.1, opts.depthStrength * 0.66);

  const zFront = new Float32Array(gridW * gridH);
  const zBack = new Float32Array(gridW * gridH);
  const detailField = new Float32Array(gridW * gridH);

  for (let i = 0; i < gridW * gridH; i += 1) {
    if (!mask[i]) continue;
    const d = distSmooth[i];
    const micro = lumSmooth[i] - 0.5;

    if (opts.mode === 'balloon') {
      const dome = Math.pow(Math.max(0, d), 0.54);
      const thickness = 0.04 + dome * baseAmp + micro * (opts.detailStrength * 0.22 * d);
      zFront[i] = Math.max(0.02, thickness);
      zBack[i] = -Math.max(0.02, thickness * 0.94);
      detailField[i] = zFront[i];
    } else if (opts.mode === 'extrude') {
      const bevel = Math.min(1, d * 5.6);
      const slab = Math.max(0.09, baseAmp * 0.72) * (0.38 + 0.62 * Math.sqrt(bevel));
      zFront[i] = slab + micro * (opts.detailStrength * 0.07);
      zBack[i] = -slab * 0.38;
      detailField[i] = zFront[i];
    } else {
      const edgeTaper = opts.removeBg ? Math.min(1, d * 3.8) : 1;
      const reliefHeight = (0.14 + lumSmooth[i] * baseAmp * 1.2) * (0.25 + 0.75 * edgeTaper);
      zFront[i] = reliefHeight;
      zBack[i] = -0.14;
      detailField[i] = reliefHeight;
    }
  }

  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const frontIdxMap = new Int32Array(gridW * gridH).fill(-1);
  const backIdxMap = new Int32Array(gridW * gridH).fill(-1);

  const cellX = (ix: number) => (ix / (gridW - 1) - 0.5) * width;
  const cellY = (iy: number) => (0.5 - iy / (gridH - 1)) * height;
  const cellU = (ix: number) => ix / (gridW - 1);
  const cellV = (iy: number) => 1 - iy / (gridH - 1);

  // Subtle ambient occlusion near edges makes the sculpture pop massively!
  const edgeAo = (id: number) => 0.78 + 0.22 * Math.min(1, distSmooth[id] * 2.8);

  const getFrontVert = (ix: number, iy: number): number => {
    const id = iy * gridW + ix;
    if (frontIdxMap[id] >= 0) return frontIdxMap[id];
    const vIdx = positions.length / 3;
    positions.push(cellX(ix), cellY(iy), zFront[id]);
    uvs.push(cellU(ix), cellV(iy));
    const ao = edgeAo(id);
    colors.push(ao, ao, ao);
    frontIdxMap[id] = vIdx;
    return vIdx;
  };

  const getBackVert = (ix: number, iy: number): number => {
    const id = iy * gridW + ix;
    if (backIdxMap[id] >= 0) return backIdxMap[id];
    const vIdx = positions.length / 3;
    positions.push(cellX(ix), cellY(iy), zBack[id]);
    uvs.push(cellU(ix), cellV(iy));
    const ao = edgeAo(id) * 0.96;
    colors.push(ao, ao, ao);
    backIdxMap[id] = vIdx;
    return vIdx;
  };

  const isCellActive = (cx: number, cy: number): boolean => {
    if (cx < 0 || cx >= gridW - 1 || cy < 0 || cy >= gridH - 1) return false;
    return (
      mask[cy * gridW + cx] === 1 &&
      mask[cy * gridW + cx + 1] === 1 &&
      mask[(cy + 1) * gridW + cx] === 1 &&
      mask[(cy + 1) * gridW + cx + 1] === 1
    );
  };

  for (let cy = 0; cy < gridH - 1; cy += 1) {
    for (let cx = 0; cx < gridW - 1; cx += 1) {
      if (!isCellActive(cx, cy)) continue;

      const f00 = getFrontVert(cx, cy);
      const f10 = getFrontVert(cx + 1, cy);
      const f01 = getFrontVert(cx, cy + 1);
      const f11 = getFrontVert(cx + 1, cy + 1);
      indices.push(f00, f01, f10);
      indices.push(f10, f01, f11);

      const b00 = getBackVert(cx, cy);
      const b10 = getBackVert(cx + 1, cy);
      const b01 = getBackVert(cx, cy + 1);
      const b11 = getBackVert(cx + 1, cy + 1);
      indices.push(b00, b10, b01);
      indices.push(b10, b11, b01);

      if (!isCellActive(cx, cy - 1)) {
        indices.push(f00, f10, b00);
        indices.push(f10, b10, b00);
      }
      if (!isCellActive(cx, cy + 1)) {
        indices.push(f01, b01, f11);
        indices.push(f11, b01, b11);
      }
      if (!isCellActive(cx - 1, cy)) {
        indices.push(f00, b00, f01);
        indices.push(f01, b00, b01);
      }
      if (!isCellActive(cx + 1, cy)) {
        indices.push(f10, f11, b10);
        indices.push(f11, b11, b10);
      }
    }
  }

  let geo: THREE.BufferGeometry;
  if (indices.length === 0) {
    geo = new THREE.BoxGeometry(width, height, 0.25, 4, 4, 1);
  } else {
    geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
  }

  // Center horizontally and seat bottom flush at y = 0 BEFORE computing bone rig!
  geo.computeBoundingBox();
  const rawBox = geo.boundingBox || new THREE.Box3(new THREE.Vector3(-1, -1, -0.5), new THREE.Vector3(1, 1, 0.5));
  const rawCenter = rawBox.getCenter(new THREE.Vector3());
  geo.translate(-rawCenter.x, -rawBox.min.y, -rawCenter.z);
  geo.computeBoundingBox();
  geo.computeVertexNormals();

  const groundedBox = geo.boundingBox!;

  // Build real Bone Skeleton & automatic capsule-weighted vertex skinning
  const { bones, boneMap } = buildSkeletonAndWeights(geo, opts.rigPreset, groundedBox);

  // Material finishes
  const colorTex = new THREE.Texture(img);
  colorTex.colorSpace = THREE.SRGBColorSpace;
  colorTex.anisotropy = Math.min(8, opts.maxAnisotropy ?? 4);
  colorTex.needsUpdate = true;

  const normalTex = buildNormalMapTexture(
    detailField,
    gridW,
    gridH,
    0.45 + opts.detailStrength * 1.15
  );

  let mat: THREE.Material;
  const hasColors = Boolean(geo.attributes.color);

  if (opts.materialFinish === 'clay') {
    mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#c8bfb5'),
      normalMap: normalTex,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.72,
      metalness: 0.04,
      vertexColors: hasColors,
      wireframe: opts.wireframe,
    });
  } else if (opts.materialFinish === 'metal') {
    mat = new THREE.MeshStandardMaterial({
      map: colorTex,
      normalMap: normalTex,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughness: Math.min(0.28, Math.max(0.1, opts.roughness)),
      metalness: Math.max(0.75, opts.metalness),
      vertexColors: hasColors,
      wireframe: opts.wireframe,
    });
  } else if (opts.materialFinish === 'figure') {
    mat = new THREE.MeshPhysicalMaterial({
      map: colorTex,
      normalMap: normalTex,
      normalScale: new THREE.Vector2(0.72, 0.72),
      roughness: Math.max(0.16, Math.min(0.35, opts.roughness)),
      metalness: Math.min(0.25, opts.metalness),
      clearcoat: 0.78,
      clearcoatRoughness: 0.16,
      vertexColors: hasColors,
      wireframe: opts.wireframe,
    });
  } else {
    mat = new THREE.MeshStandardMaterial({
      map: colorTex,
      normalMap: normalTex,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughness: Math.max(0.08, opts.roughness),
      metalness: Math.max(0, Math.min(0.9, opts.metalness)),
      vertexColors: hasColors,
      wireframe: opts.wireframe,
    });
  }

  const skinnedMesh = new THREE.SkinnedMesh(geo, mat);
  skinnedMesh.name = 'SculptedModel3D';
  skinnedMesh.castShadow = true;
  skinnedMesh.receiveShadow = true;

  // Attach real skeleton root bone to skinned mesh
  const skeleton = new THREE.Skeleton(bones);
  skinnedMesh.add(bones[0]);
  skinnedMesh.bind(skeleton);

  const animations = buildAnimationClips(opts.rigPreset, boneMap);

  const exportRoot = new THREE.Group();
  exportRoot.name = 'AddCat_RiggedModel';
  exportRoot.add(skinnedMesh);

  return {
    exportRoot,
    skinnedMesh,
    bones,
    boneMap,
    animations,
    stats: {
      triangles: Math.floor((geo.index ? geo.index.count : geo.attributes.position.count) / 3),
      vertices: geo.attributes.position.count,
      bonesCount: bones.length,
      foregroundRatio,
      hasAlpha,
    },
  };
}

/**
 * Generates a real Valve StudioMDL (.smd) reference file with skeleton bones
 * and per-vertex skin weights — directly ready for Blender Source Tools / Crowbar → SFM!
 */
export function exportToValveSMD(
  skinnedMesh: THREE.SkinnedMesh,
  bones: THREE.Bone[]
): string {
  const geo = skinnedMesh.geometry;
  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  const normAttr = geo.attributes.normal as THREE.BufferAttribute;
  const uvAttr = geo.attributes.uv as THREE.BufferAttribute | undefined;
  const skinIdxAttr = geo.attributes.skinIndex as THREE.BufferAttribute | undefined;
  const skinWAttr = geo.attributes.skinWeight as THREE.BufferAttribute | undefined;
  const indexAttr = geo.index;

  const lines: string[] = [];
  lines.push('version 1');
  lines.push('nodes');

  const boneToId = new Map<THREE.Object3D, number>();
  bones.forEach((b, idx) => boneToId.set(b, idx));

  bones.forEach((b, idx) => {
    const parentId = b.parent && boneToId.has(b.parent) ? boneToId.get(b.parent)! : -1;
    lines.push(`${idx} "${b.name}" ${parentId}`);
  });
  lines.push('end');

  // Bind-pose skeleton (Z-up, matched scale × 16 inches for Source Engine / SFM)
  const smdScale = 16;
  lines.push('skeleton');
  lines.push('time 0');
  bones.forEach((b, idx) => {
    const x = (b.position.x * smdScale).toFixed(6);
    const y = (-b.position.z * smdScale).toFixed(6);
    const z = (b.position.y * smdScale).toFixed(6);
    const rx = b.rotation.x.toFixed(6);
    const ry = b.rotation.y.toFixed(6);
    const rz = b.rotation.z.toFixed(6);
    lines.push(`${idx} ${x} ${y} ${z} ${rx} ${ry} ${rz}`);
  });
  lines.push('end');

  lines.push('triangles');
  const triVertCount = indexAttr ? indexAttr.count : posAttr.count;
  const maxTris = Math.min(triVertCount, 120000); // guard against huge text outputs

  for (let i = 0; i < maxTris; i += 3) {
    lines.push('material_main');
    for (let k = 0; k < 3; k += 1) {
      const vIdx = indexAttr ? indexAttr.getX(i + k) : i + k;
      // Convert Three.js Y-up to Source/SFM Z-up (scale × 16 inches feels natural in SFM!)
      const scale = 16;
      const vx = (posAttr.getX(vIdx) * scale).toFixed(5);
      const vy = (-posAttr.getZ(vIdx) * scale).toFixed(5);
      const vz = (posAttr.getY(vIdx) * scale).toFixed(5);

      const nx = (normAttr ? normAttr.getX(vIdx) : 0).toFixed(5);
      const ny = (normAttr ? -normAttr.getZ(vIdx) : -1).toFixed(5);
      const nz = (normAttr ? normAttr.getY(vIdx) : 0).toFixed(5);

      const u = (uvAttr ? uvAttr.getX(vIdx) : 0).toFixed(5);
      const v = (uvAttr ? uvAttr.getY(vIdx) : 0).toFixed(5);

      const links: string[] = [];
      let linkCount = 0;
      let primaryBone = 0;

      if (skinIdxAttr && skinWAttr) {
        primaryBone = skinIdxAttr.getX(vIdx);
        const ids = [
          skinIdxAttr.getX(vIdx),
          skinIdxAttr.getY(vIdx),
          skinIdxAttr.getZ(vIdx),
          skinIdxAttr.getW(vIdx),
        ];
        const ws = [
          skinWAttr.getX(vIdx),
          skinWAttr.getY(vIdx),
          skinWAttr.getZ(vIdx),
          skinWAttr.getW(vIdx),
        ];
        for (let m = 0; m < 4; m += 1) {
          if (ws[m] > 0.01) {
            links.push(`${ids[m]} ${ws[m].toFixed(4)}`);
            linkCount += 1;
          }
        }
      }

      const weightSuffix = linkCount > 0 ? `${linkCount} ${links.join(' ')}` : `1 0 1.0000`;
      lines.push(`${primaryBone} ${vx} ${vy} ${vz} ${nx} ${ny} ${nz} ${u} ${v} ${weightSuffix}`);
    }
  }
  lines.push('end');
  return lines.join('\n');
}

export function buildValveQCScript(slug: string): string {
  return `$modelname "addcat/${slug}.mdl"
$body "body" "${slug}.smd"
$cdmaterials "models/addcat/"
$surfaceprop "plastic"
$sequence "idle" "${slug}.smd" fps 24
`;
}
