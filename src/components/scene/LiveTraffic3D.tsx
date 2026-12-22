import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { createDefaultLinks } from '../../engine/topology';
import type { SimSnapshot } from '../../engine/types';
import { THEME, TRAFFIC_THEME_COLORS } from '../../theme/tokens';
import { buildLinkCurve } from './CampusCables';
import { NODE_WORLD_POS } from './campusLayout';

const MAX_PACKETS = 96;
const MAX_SPARKS = 120;
const SPARKS_PER_DROP = 6;
const SPARK_LIFETIME_SEC = 0.9;
const ROUTER_IDS = ['CORE', 'R1', 'R2', 'ISP'] as const;

interface Spark {
  active: boolean;
  ox: number;
  oy: number;
  oz: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
}

interface LiveTraffic3DProps {
  snapshot: SimSnapshot | null;
  lowGraphics?: boolean;
}

export function LiveTraffic3D({ snapshot, lowGraphics = false }: LiveTraffic3DProps) {
  const staticLinks = useMemo(() => createDefaultLinks(20), []);

  const curveMap = useMemo(() => {
    const map = new Map<string, THREE.CatmullRomCurve3>();
    for (const l of staticLinks) {
      map.set(`${l.id}:${l.a}->${l.b}`, buildLinkCurve(l));
      const rev = buildLinkCurve({ ...l, a: l.b, b: l.a });
      map.set(`${l.id}:${l.b}->${l.a}`, rev);
    }
    return map;
  }, [staticLinks]);

  const pktMeshRef = useRef<THREE.InstancedMesh | null>(null);
  const sparkMeshRef = useRef<THREE.InstancedMesh | null>(null);
  const colRefs = useRef<Record<string, THREE.Mesh | null>>({});
  const colCapRefs = useRef<Record<string, THREE.Mesh | null>>({});
  const colMatRefs = useRef<Record<string, THREE.MeshStandardMaterial | null>>({});

  const dummy = useMemo(() => new THREE.Object3D(), []);
  const posVec = useMemo(() => new THREE.Vector3(), []);
  const tanVec = useMemo(() => new THREE.Vector3(), []);
  const upVec = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  const colorObj = useMemo(() => new THREE.Color(), []);

  const seenDropsRef = useRef(new Set<number>());
  const sparksRef = useRef<Spark[]>(
    Array.from({ length: MAX_SPARKS }, () => ({
      active: false,
      ox: 0,
      oy: 0,
      oz: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 0,
    }))
  );
  const sparkCursorRef = useRef(0);

  const snapRef = useRef<SimSnapshot | null>(snapshot);
  snapRef.current = snapshot;

  useFrame((_state, delta) => {
    const snap = snapRef.current;

    const pktMesh = pktMeshRef.current;
    if (pktMesh) {
      let drawn = 0;
      const limit = lowGraphics ? 42 : MAX_PACKETS;

      if (snap && snap.visualPackets.length > 0) {
        const simNow = snap.simTimeSec;
        const step = Math.max(1, Math.ceil(snap.visualPackets.length / limit));

        for (let i = 0; i < snap.visualPackets.length && drawn < limit; i += step) {
          const vp = snap.visualPackets[i];
          const dur = Math.max(0.0005, vp.endTime - vp.startTime);
          const u = (simNow - vp.startTime) / dur;
          if (u < 0 || u > 1) continue;

          const curve = curveMap.get(`${vp.linkId}:${vp.from}->${vp.to}`);
          if (!curve) continue;

          curve.getPointAt(u, posVec);
          curve.getTangentAt(u, tanVec);

          dummy.position.set(posVec.x, posVec.y + 0.14, posVec.z);
          dummy.quaternion.setFromUnitVectors(upVec, tanVec.normalize());
          const scale = vp.isAck ? 0.56 : vp.trafficType === 'control' ? 1.1 : 0.94;
          dummy.scale.set(scale, scale, scale);
          dummy.updateMatrix();
          pktMesh.setMatrixAt(drawn, dummy.matrix);

          // ECN CE-marked capsules tint #B45309
          colorObj.set(vp.ce ? THEME.ecn : TRAFFIC_THEME_COLORS[vp.trafficType]);
          pktMesh.setColorAt(drawn, colorObj);
          drawn++;
        }
      }

      pktMesh.count = drawn;
      pktMesh.instanceMatrix.needsUpdate = true;
      if (pktMesh.instanceColor) pktMesh.instanceColor.needsUpdate = true;
    }

    for (const rId of ROUTER_IDS) {
      let maxFill = 0;
      if (snap) {
        for (const l of snap.links) {
          if (l.a === rId) maxFill = Math.max(maxFill, l.queueFillAB);
          if (l.b === rId) maxFill = Math.max(maxFill, l.queueFillBA);
        }
      }

      const mesh = colRefs.current[rId];
      const cap = colCapRefs.current[rId];
      const mat = colMatRefs.current[rId];
      if (!mesh || !cap || !mat) continue;

      const targetH = Math.max(0.02, maxFill * 2.75);
      const nextH = THREE.MathUtils.lerp(mesh.scale.y, targetH, Math.min(1, delta * 9));
      mesh.scale.y = nextH;
      mesh.position.y = 0.52 + nextH / 2;
      mesh.visible = nextH > 0.04;

      cap.position.y = 0.52 + nextH;
      cap.visible = nextH > 0.04;

      const fillColor = maxFill >= 0.72 ? THEME.flood : maxFill >= 0.4 ? THEME.ecn : THEME.downloads;
      mat.color.set(fillColor);
      mat.opacity = 0.28 + maxFill * 0.34;
    }

    if (snap && !lowGraphics) {
      for (const db of snap.dropBursts) {
        if (seenDropsRef.current.has(db.id)) continue;
        seenDropsRef.current.add(db.id);
        if (seenDropsRef.current.size > 400) {
          seenDropsRef.current.clear();
          seenDropsRef.current.add(db.id);
        }

        const origin = NODE_WORLD_POS[db.nodeId] ?? [0, 0, 0];
        for (let k = 0; k < SPARKS_PER_DROP; k++) {
          const sp = sparksRef.current[sparkCursorRef.current];
          sparkCursorRef.current = (sparkCursorRef.current + 1) % MAX_SPARKS;
          const angle = (k / SPARKS_PER_DROP) * Math.PI * 2 + (db.id % 7) * 0.4;
          const speed = 1.1 + (k % 3) * 0.45;
          sp.active = true;
          sp.ox = origin[0];
          sp.oy = 0.65;
          sp.oz = origin[2];
          sp.vx = Math.cos(angle) * speed;
          sp.vy = 1.8 + (k % 2) * 0.8;
          sp.vz = Math.sin(angle) * speed;
          sp.age = 0;
        }
      }
    }

    const sparkMesh = sparkMeshRef.current;
    if (sparkMesh) {
      let drawnSparks = 0;
      const sparks = sparksRef.current;
      for (let i = 0; i < sparks.length; i++) {
        const sp = sparks[i];
        if (!sp.active) continue;
        sp.age += delta;
        if (sp.age >= SPARK_LIFETIME_SEC) {
          sp.active = false;
          continue;
        }
        const t = sp.age;
        const fade = 1 - t / SPARK_LIFETIME_SEC;
        dummy.position.set(
          sp.ox + sp.vx * t,
          Math.max(0.08, sp.oy + sp.vy * t - 2.6 * t * t),
          sp.oz + sp.vz * t
        );
        dummy.rotation.set(t * 4, t * 5, 0);
        const s = 0.08 + fade * 0.09;
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        sparkMesh.setMatrixAt(drawnSparks, dummy.matrix);
        drawnSparks++;
      }
      sparkMesh.count = drawnSparks;
      sparkMesh.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group>
      <instancedMesh ref={pktMeshRef} args={[undefined, undefined, MAX_PACKETS]} frustumCulled={false}>
        <capsuleGeometry args={[0.078, 0.22, 4, 8]} />
        <meshStandardMaterial roughness={0.35} metalness={0.05} />
      </instancedMesh>

      <instancedMesh ref={sparkMeshRef} args={[undefined, undefined, MAX_SPARKS]} frustumCulled={false}>
        <octahedronGeometry args={[1, 0]} />
        <meshStandardMaterial color={THEME.flood} transparent opacity={0.88} roughness={0.4} />
      </instancedMesh>

      {ROUTER_IDS.map((rId) => {
        const pos = NODE_WORLD_POS[rId];
        if (!pos) return null;
        return (
          <group key={rId} position={[pos[0], 0, pos[2]]}>
            <mesh
              ref={(el) => {
                colRefs.current[rId] = el;
              }}
              position={[0, 0.52, 0]}
              visible={false}
            >
              <cylinderGeometry args={[0.36, 0.42, 1, 20]} />
              <meshStandardMaterial
                ref={(el) => {
                  colMatRefs.current[rId] = el;
                }}
                color={THEME.downloads}
                transparent
                opacity={0.35}
                depthWrite={false}
                roughness={0.3}
              />
            </mesh>
            <mesh
              ref={(el) => {
                colCapRefs.current[rId] = el;
              }}
              position={[0, 0.52, 0]}
              rotation={[-Math.PI / 2, 0, 0]}
              visible={false}
            >
              <ringGeometry args={[0.24, 0.4, 24]} />
              <meshBasicMaterial color={THEME.textMain} transparent opacity={0.45} side={THREE.DoubleSide} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}
