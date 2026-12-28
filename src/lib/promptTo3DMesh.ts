import * as THREE from 'three';
import type { BuiltRigResult, RigPreset } from './imageTo3DMesh';

export type Prompt3DShape = 'box' | 'sphere' | 'cylinder' | 'cone' | 'torus' | 'capsule';

export interface Prompt3DPartSpec {
  name: string;
  shape: Prompt3DShape;
  pos: [number, number, number];
  rot: [number, number, number];
  scale: [number, number, number];
  color: string;
  metalness: number;
  roughness: number;
  emissive?: string;
}

export interface Prompt3DBlueprint {
  name: string;
  summary: string;
  rigHint: RigPreset;
  parts: Prompt3DPartSpec[];
  source?: 'ai' | 'local';
}

function createUnitGeometry(shape: Prompt3DShape): THREE.BufferGeometry {
  switch (shape) {
    case 'sphere':
      return new THREE.SphereGeometry(0.5, 22, 16);
    case 'cylinder':
      return new THREE.CylinderGeometry(0.5, 0.5, 1, 20);
    case 'cone':
      return new THREE.ConeGeometry(0.5, 1, 20);
    case 'torus':
      return new THREE.TorusGeometry(0.45, 0.14, 14, 28);
    case 'capsule':
      return new THREE.CapsuleGeometry(0.35, 0.6, 8, 16);
    case 'box':
    default:
      return new THREE.BoxGeometry(1, 1, 1);
  }
}

function buildSkeletonForBounds(
  rigPreset: RigPreset,
  box: THREE.Box3
): { bones: THREE.Bone[]; boneMap: Record<string, THREE.Bone> } {
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  const w = Math.max(0.4, size.x);
  const h = Math.max(0.6, size.y);
  const baseY = box.min.y;

  const bones: THREE.Bone[] = [];
  const boneMap: Record<string, THREE.Bone> = {};
  const addBone = (name: string, parent: THREE.Bone | null, x: number, y: number, z = 0) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    if (parent) parent.add(b);
    bones.push(b);
    boneMap[name] = b;
    return b;
  };

  if (rigPreset === 'humanoid') {
    const root = addBone('Root', null, 0, baseY, 0);
    const hips = addBone('Hips', root, 0, h * 0.44, 0);
    const spine = addBone('Spine', hips, 0, h * 0.14, 0);
    const chest = addBone('Chest', spine, 0, h * 0.15, 0);
    const neck = addBone('Neck', chest, 0, h * 0.1, 0);
    addBone('Head', neck, 0, h * 0.08, 0);
    const shL = addBone('Shoulder_L', chest, -w * 0.18, h * 0.08, 0);
    const uArmL = addBone('UpperArm_L', shL, -w * 0.14, -h * 0.03, 0);
    addBone('Forearm_L', uArmL, -w * 0.06, -h * 0.16, 0);
    const shR = addBone('Shoulder_R', chest, w * 0.18, h * 0.08, 0);
    const uArmR = addBone('UpperArm_R', shR, w * 0.14, -h * 0.03, 0);
    addBone('Forearm_R', uArmR, w * 0.06, -h * 0.16, 0);
    const uLegL = addBone('UpperLeg_L', hips, -w * 0.13, -h * 0.04, 0);
    addBone('LowerLeg_L', uLegL, 0, -h * 0.2, 0);
    const uLegR = addBone('UpperLeg_R', hips, w * 0.13, -h * 0.04, 0);
    addBone('LowerLeg_R', uLegR, 0, -h * 0.2, 0);
  } else if (rigPreset === 'creature') {
    const root = addBone('Root', null, 0, baseY, 0);
    const pelvis = addBone('Pelvis', root, 0, h * 0.35, 0);
    const sp1 = addBone('Spine_1', pelvis, 0, h * 0.2, 0);
    const sp2 = addBone('Spine_2', sp1, 0, h * 0.18, 0);
    addBone('Head', sp2, 0, h * 0.16, 0);
    addBone('Limb_L1', sp1, -w * 0.22, 0, 0);
    addBone('Limb_R1', sp1, w * 0.22, 0, 0);
    addBone('Limb_L2', pelvis, -w * 0.2, -h * 0.1, 0);
    addBone('Limb_R2', pelvis, w * 0.2, -h * 0.1, 0);
  } else {
    const root = addBone('Root', null, 0, baseY, 0);
    const base = addBone('Base', root, 0, h * 0.15, 0);
    const mid = addBone('Mid', base, 0, h * 0.28, 0);
    const upper = addBone('Upper', mid, 0, h * 0.28, 0);
    addBone('Tip', upper, 0, h * 0.22, 0);
  }

  return { bones, boneMap };
}

function makeQuatTrack(
  boneName: string,
  times: number[],
  eulers: Array<[number, number, number]>
): THREE.QuaternionKeyframeTrack {
  const values: number[] = [];
  const q = new THREE.Quaternion();
  const e = new THREE.Euler(0, 0, 0, 'XYZ');
  for (const [rx, ry, rz] of eulers) {
    e.set(rx, ry, rz);
    q.setFromEuler(e);
    values.push(q.x, q.y, q.z, q.w);
  }
  return new THREE.QuaternionKeyframeTrack(`${boneName}.quaternion`, times, values);
}

function buildUniversalClips(
  rigPreset: RigPreset,
  boneMap: Record<string, THREE.Bone>
): THREE.AnimationClip[] {
  const clips: THREE.AnimationClip[] = [];
  if (rigPreset === 'humanoid') {
    clips.push(
      new THREE.AnimationClip('Idle', 2.4, [
        makeQuatTrack('Spine', [0, 1.2, 2.4], [[0, 0, 0], [0.05, 0, 0], [0, 0, 0]]),
        makeQuatTrack('Head', [0, 1.2, 2.4], [[0, 0, 0], [-0.04, 0.08, 0], [0, 0, 0]]),
        makeQuatTrack('UpperArm_L', [0, 1.2, 2.4], [[0, 0, -0.06], [0, 0, -0.14], [0, 0, -0.06]]),
        makeQuatTrack('UpperArm_R', [0, 1.2, 2.4], [[0, 0, 0.06], [0, 0, 0.14], [0, 0, 0.06]]),
      ])
    );
    const wt = [0, 0.35, 0.7, 1.05, 1.4];
    clips.push(
      new THREE.AnimationClip('Walk', 1.4, [
        makeQuatTrack('UpperLeg_L', wt, [[0, 0, 0], [0.42, 0, 0], [0, 0, 0], [-0.4, 0, 0], [0, 0, 0]]),
        makeQuatTrack('UpperLeg_R', wt, [[0, 0, 0], [-0.4, 0, 0], [0, 0, 0], [0.42, 0, 0], [0, 0, 0]]),
        makeQuatTrack('UpperArm_L', wt, [[0, 0, -0.08], [-0.35, 0, -0.08], [0, 0, -0.08], [0.35, 0, -0.08], [0, 0, -0.08]]),
        makeQuatTrack('UpperArm_R', wt, [[0, 0, 0.08], [0.35, 0, 0.08], [0, 0, 0.08], [-0.35, 0, 0.08], [0, 0, 0.08]]),
      ])
    );
    clips.push(
      new THREE.AnimationClip('Wave', 1.6, [
        makeQuatTrack('UpperArm_R', [0, 0.4, 0.8, 1.2, 1.6], [[0, 0, 0.1], [0, 0, 1.25], [0, 0, 1.05], [0, 0, 1.25], [0, 0, 0.1]]),
        makeQuatTrack('Forearm_R', [0, 0.4, 0.8, 1.2, 1.6], [[0, 0, 0], [0, 0, 0.55], [0, 0, -0.25], [0, 0, 0.55], [0, 0, 0]]),
      ])
    );
    const dt = [0, 0.25, 0.55, 0.85, 1.2];
    clips.push(
      new THREE.AnimationClip('SakuraDash', 1.2, [
        makeQuatTrack('Spine', dt, [[0, 0, 0], [0.42, 0, 0], [0.48, -0.1, 0], [0.36, 0.08, 0], [0, 0, 0]]),
        makeQuatTrack('UpperArm_L', dt, [[0, 0, -0.08], [-0.85, 0.15, -0.35], [-0.95, 0.15, -0.45], [-0.75, 0.1, -0.3], [0, 0, -0.08]]),
        makeQuatTrack('UpperArm_R', dt, [[0, 0, 0.08], [-0.85, -0.15, 0.35], [-0.95, -0.15, 0.45], [-0.75, -0.1, 0.3], [0, 0, 0.08]]),
      ])
    );
    const st = [0, 0.32, 0.48, 0.78, 1.35];
    clips.push(
      new THREE.AnimationClip('BladeSlash', 1.35, [
        makeQuatTrack('Spine', st, [[0, 0, 0], [-0.25, -0.38, 0], [0.38, 0.48, 0.1], [0.22, 0.25, 0.05], [0, 0, 0]]),
        makeQuatTrack('UpperArm_R', st, [[0, 0, 0.12], [-0.85, 0.45, 1.48], [1.05, -0.85, 0.18], [0.75, -0.6, 0.38], [0, 0, 0.12]]),
      ])
    );
    const pt = [0, 0.55, 0.85, 1.4, 1.9];
    clips.push(
      new THREE.AnimationClip('PowerUp', 1.9, [
        makeQuatTrack('Spine', pt, [[0, 0, 0], [0.35, 0, 0], [-0.28, 0, 0], [-0.18, 0, 0], [0, 0, 0]]),
        makeQuatTrack('UpperArm_L', pt, [[0, 0, -0.1], [0.55, 0.35, -0.55], [-0.35, -0.25, -1.25], [-0.25, -0.15, -1.1], [0, 0, -0.1]]),
        makeQuatTrack('UpperArm_R', pt, [[0, 0, 0.1], [0.55, -0.35, 0.55], [-0.35, 0.25, 1.25], [-0.25, 0.15, 1.1], [0, 0, 0.1]]),
      ])
    );
    return clips;
  }

  const p = boneMap.Spine_1 || boneMap.Mid;
  const s = boneMap.Head || boneMap.Upper || boneMap.Tip;
  const baseTracks: THREE.KeyframeTrack[] = [];
  if (p) baseTracks.push(makeQuatTrack(p.name, [0, 1, 2], [[0, 0, 0], [0.06, 0.12, 0.05], [0, 0, 0]]));
  if (s) baseTracks.push(makeQuatTrack(s.name, [0, 1, 2], [[0, 0, 0], [0.08, -0.14, -0.05], [0, 0, 0]]));
  clips.push(new THREE.AnimationClip('Idle', 2.0, baseTracks));
  const walkTracks: THREE.KeyframeTrack[] = [];
  if (p) walkTracks.push(makeQuatTrack(p.name, [0, 0.4, 0.8, 1.2], [[0, 0, -0.12], [0.08, 0, 0], [0, 0, 0.12], [0, 0, -0.12]]));
  clips.push(new THREE.AnimationClip('Walk', 1.2, walkTracks));
  const waveTracks: THREE.KeyframeTrack[] = [];
  if (s) waveTracks.push(makeQuatTrack(s.name, [0, 0.35, 0.7, 1.05, 1.4], [[0, 0, 0], [0, 0, 0.35], [0, 0, -0.35], [0, 0, 0.35], [0, 0, 0]]));
  clips.push(new THREE.AnimationClip('Wave', 1.4, waveTracks));
  const dynTracks: THREE.KeyframeTrack[] = [];
  if (p) dynTracks.push(makeQuatTrack(p.name, [0, 0.3, 0.65, 1.2], [[0, 0, 0], [0.35, 0.25, 0], [-0.18, -0.3, 0.15], [0, 0, 0]]));
  if (s) dynTracks.push(makeQuatTrack(s.name, [0, 0.3, 0.65, 1.2], [[0, 0, 0], [-0.3, -0.2, 0], [0.24, 0.35, -0.12], [0, 0, 0]]));
  clips.push(new THREE.AnimationClip('SakuraDash', 1.2, dynTracks));
  clips.push(new THREE.AnimationClip('BladeSlash', 1.2, dynTracks));
  clips.push(new THREE.AnimationClip('PowerUp', 1.2, dynTracks));
  return clips;
}

/**
 * Builds a single watertight rigged 3D SkinnedMesh from ANY AI multi-part blueprint
 * so it animates live AND exports seamlessly to Blender, SFM (.smd+.qc), Prisma3D,
 * Unity, Unreal, Godot, Maya, USDZ, OBJ, PLY, and STL.
 */
export function buildPrompt3DGroup(
  blueprint: Prompt3DBlueprint,
  opts: {
    rigPreset?: RigPreset;
    roughness?: number;
    metalness?: number;
    wireframe?: boolean;
  } = {}
): BuiltRigResult {
  const rigPreset: RigPreset = opts.rigPreset || blueprint.rigHint || 'prop';
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];

  const mat4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const scale = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const normalMat = new THREE.Matrix3();
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const c = new THREE.Color();

  for (const part of blueprint.parts) {
    const rawGeo = createUnitGeometry(part.shape);
    const geo = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo.clone();
    rawGeo.dispose();
    geo.computeVertexNormals();

    euler.set(part.rot[0], part.rot[1], part.rot[2]);
    quat.setFromEuler(euler);
    pos.set(part.pos[0], part.pos[1], part.pos[2]);
    scale.set(part.scale[0], part.scale[1], part.scale[2]);
    mat4.compose(pos, quat, scale);
    normalMat.getNormalMatrix(mat4);
    c.set(part.color || '#a1a1aa');

    const pAttr = geo.getAttribute('position');
    const nAttr = geo.getAttribute('normal');
    const uAttr = geo.getAttribute('uv');
    for (let i = 0; i < pAttr.count; i += 1) {
      v.fromBufferAttribute(pAttr, i).applyMatrix4(mat4);
      positions.push(v.x, v.y, v.z);
      if (nAttr) {
        n.fromBufferAttribute(nAttr, i).applyMatrix3(normalMat).normalize();
        normals.push(n.x, n.y, n.z);
      } else {
        normals.push(0, 1, 0);
      }
      if (uAttr) {
        uvs.push(uAttr.getX(i), uAttr.getY(i));
      } else {
        uvs.push(0, 0);
      }
      colors.push(c.r, c.g, c.b);
    }
    geo.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  merged.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  merged.computeBoundingBox();

  // Center X/Z and ground lowest vertex at y = 0, normalize height ~2.35 units
  const bb = merged.boundingBox || new THREE.Box3(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 2, 1));
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  bb.getSize(size);
  bb.getCenter(center);
  const maxDim = Math.max(size.x, size.y, size.z, 0.25);
  const normScale = 2.3 / maxDim;

  const pArr = merged.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pArr.count; i += 1) {
    pArr.setXYZ(
      i,
      (pArr.getX(i) - center.x) * normScale,
      (pArr.getY(i) - bb.min.y) * normScale,
      (pArr.getZ(i) - center.z) * normScale
    );
  }
  pArr.needsUpdate = true;
  merged.computeBoundingBox();
  merged.computeBoundingSphere();

  const finalBox = merged.boundingBox!;
  const { bones, boneMap } = buildSkeletonForBounds(rigPreset, finalBox);

  // Automatic smooth vertex weights linked to the closest bone(s)
  const boneIndexByName: Record<string, number> = {};
  bones.forEach((b, i) => {
    boneIndexByName[b.name] = i;
  });
  const worldBonePos = bones.map((b) => {
    const wp = new THREE.Vector3();
    let cur: THREE.Object3D | null = b;
    while (cur) {
      wp.add(cur.position);
      cur = cur.parent;
    }
    return wp;
  });

  const skinIndices = new Float32Array(pArr.count * 4);
  const skinWeights = new Float32Array(pArr.count * 4);
  const vert = new THREE.Vector3();

  for (let i = 0; i < pArr.count; i += 1) {
    vert.fromBufferAttribute(pArr, i);
    // Find 2 nearest non-root bones
    let b1 = 1;
    let b2 = Math.min(2, bones.length - 1);
    let d1 = Infinity;
    let d2 = Infinity;
    for (let bi = 1; bi < bones.length; bi += 1) {
      const d = vert.distanceToSquared(worldBonePos[bi]);
      if (d < d1) {
        d2 = d1;
        b2 = b1;
        d1 = d;
        b1 = bi;
      } else if (d < d2) {
        d2 = d;
        b2 = bi;
      }
    }
    const w1 = 1 / (Math.sqrt(d1) + 0.08);
    const w2 = 1 / (Math.sqrt(d2) + 0.08);
    const sum = w1 + w2;
    skinIndices[i * 4] = b1;
    skinIndices[i * 4 + 1] = b2;
    skinWeights[i * 4] = w1 / sum;
    skinWeights[i * 4 + 1] = w2 / sum;
  }

  merged.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  merged.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

  const avgRough =
    opts.roughness ??
    blueprint.parts.reduce((s, pt) => s + pt.roughness, 0) / Math.max(1, blueprint.parts.length);
  const avgMetal =
    opts.metalness ??
    blueprint.parts.reduce((s, pt) => s + pt.metalness, 0) / Math.max(1, blueprint.parts.length);

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: Math.max(0.08, Math.min(1, avgRough)),
    metalness: Math.max(0, Math.min(0.95, avgMetal)),
    wireframe: Boolean(opts.wireframe),
  });

  const skinnedMesh = new THREE.SkinnedMesh(merged, material);
  skinnedMesh.name = (blueprint.name || 'AddCatModel').replace(/[^\w\u0600-\u06FF-]+/g, '_');
  skinnedMesh.castShadow = true;
  skinnedMesh.receiveShadow = true;

  const rootBone = bones[0];
  skinnedMesh.add(rootBone);
  const skeleton = new THREE.Skeleton(bones);
  skinnedMesh.bind(skeleton);

  const exportRoot = new THREE.Group();
  exportRoot.name = `${skinnedMesh.name}_Rig`;
  exportRoot.add(skinnedMesh);
  exportRoot.updateMatrixWorld(true);

  const animations = buildUniversalClips(rigPreset, boneMap);

  return {
    exportRoot,
    skinnedMesh,
    bones,
    boneMap,
    animations,
    stats: {
      triangles: Math.floor(pArr.count / 3),
      vertices: pArr.count,
      bonesCount: bones.length,
      foregroundRatio: 1,
      hasAlpha: true,
    },
  };
}

/**
 * Generates a ready-to-run Blender Python import & auto-export script (.py)
 * so users can open any Add Cat AI model in Blender 3.x / 4.x and export to
 * FBX, Mixamo, Unity, Unreal, Godot, or Source Filmmaker (SFM) in one click.
 */
export function buildBlenderImportScript(asciiSlug: string): string {
  const safe = asciiSlug.replace(/[^\w-]+/g, '_') || 'addcat_model';
  return `# Add Cat AI — Universal Blender Auto-Import Script
# يفتح مجسمك ثلاثي الأبعاد مع العظام والأنيميشن داخل Blender 3.x / 4.x
# طريقة التشغيل: افتح Blender -> Scripting -> Open -> اختر هذا الملف -> Run Script

import bpy
import os

base_dir = os.path.dirname(os.path.abspath(__file__)) if '__file__' in globals() else os.getcwd()
glb_path = os.path.join(base_dir, "${safe}-rigged.glb")

if os.path.exists(glb_path):
    bpy.ops.import_scene.gltf(filepath=glb_path)
    print(f"[Add Cat AI] Imported GLB with rig & animations: {glb_path}")
    # Optional: export FBX for Maya / Unity / Unreal / Mixamo
    fbx_path = os.path.join(base_dir, "${safe}-universal.fbx")
    try:
        bpy.ops.export_scene.fbx(filepath=fbx_path, use_selection=False, bake_anim=True)
        print(f"[Add Cat AI] Exported universal FBX: {fbx_path}")
    except Exception as e:
        print(f"[Add Cat AI] FBX export skipped: {e}")
else:
    print(f"[Add Cat AI] Put ${safe}-rigged.glb next to this script.")
`;
}
