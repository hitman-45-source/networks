import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { THEME } from '../../theme/tokens';

/** Campus tree placements encircling the department building, walkways, and road */
const TREE_SPECS: Array<[number, number, number]> = [
  [-15.4, -7.4, 1.15],
  [-16.8, -3.2, 0.95],
  [-15.0, 2.8, 1.2],
  [-16.2, 7.6, 0.95],
  [-13.0, 11.4, 1.05],
  [-7.2, 11.8, 0.92],
  [-4.4, 14.2, 1.1],
  [4.4, 14.0, 1.05],
  [7.4, 11.6, 0.9],
  [13.0, 11.2, 1.12],
  [15.6, 6.2, 1.0],
  [15.2, 0.4, 1.18],
  [16.0, -5.6, 0.96],
  [14.2, -11.2, 1.08],
  [-5.2, -10.8, 1.12],
  [-10.4, -10.4, 0.96],
  [-18.8, -12.6, 1.25],
  [18.2, -13.0, 1.2],
  [-18.5, 11.5, 1.1],
  [18.5, 11.5, 1.05],
];

/** Trimmed hedges using a single InstancedMesh */
const HEDGE_SPECS: Array<{ x: number; z: number; w: number; d: number; h?: number }> = [
  { x: -7.5, z: 8.2, w: 6.8, d: 0.7 },
  { x: 7.5, z: 8.2, w: 6.8, d: 0.7 },
  { x: -6.8, z: -8.15, w: 7.0, d: 0.65 },
  { x: 7.2, z: -8.15, w: 6.4, d: 0.65 },
  { x: -13.1, z: -2.8, w: 0.65, d: 6.2 },
  { x: -13.1, z: 4.1, w: 0.65, d: 4.4 },
  { x: 13.1, z: -2.8, w: 0.65, d: 6.2 },
  { x: 13.1, z: 4.1, w: 0.65, d: 4.4 },
  // Flanking the entrance road south of the gate
  { x: -3.2, z: 14.5, w: 0.6, d: 3.8 },
  { x: 3.2, z: 14.5, w: 0.6, d: 3.8 },
];

/** Faded low-poly campus skyline buildings arranged far on the horizon */
const SKYLINE_BUILDINGS: Array<{ x: number; z: number; w: number; h: number; d: number; roof?: 'flat' | 'gable' }> = [
  // North academic skyline (behind ISP & Internet pads)
  { x: -30, z: -28, w: 9, h: 6.2, d: 5.5, roof: 'flat' },
  { x: -18, z: -31, w: 11, h: 8.5, d: 6, roof: 'flat' },
  { x: -5, z: -33, w: 8.5, h: 11.2, d: 5.8, roof: 'gable' }, // Library clock-block
  { x: 8, z: -31, w: 12, h: 7.4, d: 6, roof: 'flat' },
  { x: 22, z: -29, w: 10, h: 9.0, d: 5.5, roof: 'flat' },
  { x: 34, z: -26, w: 8, h: 5.6, d: 5.5, roof: 'gable' },
  // West distant campus blocks
  { x: -33, z: -12, w: 6.5, h: 5.2, d: 9 },
  { x: -34, z: 3, w: 6.0, h: 6.8, d: 10 },
  // East distant campus blocks
  { x: 33, z: -10, w: 6.5, h: 5.8, d: 9.5 },
  { x: 34, z: 5, w: 6.0, h: 4.9, d: 8.5 },
];

/** Soft low-poly clouds drifting slowly across the upper sky */
const CLOUD_SPECS: Array<{ x: number; y: number; z: number; scale: number; speed: number }> = [
  { x: -24, y: 16.5, z: -28, scale: 1.35, speed: 0.32 },
  { x: -4, y: 19.2, z: -32, scale: 1.65, speed: 0.24 },
  { x: 18, y: 17.4, z: -29, scale: 1.25, speed: 0.28 },
  { x: 32, y: 15.8, z: -24, scale: 1.1, speed: 0.2 },
  { x: -34, y: 14.8, z: -20, scale: 1.15, speed: 0.26 },
];

function InstancedCampusTrees() {
  const trunkRef = useRef<THREE.InstancedMesh | null>(null);
  const coneLowRef = useRef<THREE.InstancedMesh | null>(null);
  const coneHighRef = useRef<THREE.InstancedMesh | null>(null);

  useEffect(() => {
    const dummy = new THREE.Object3D();
    TREE_SPECS.forEach(([x, z, sc], i) => {
      dummy.position.set(x, -0.78 + 0.55 * sc, z);
      dummy.rotation.set(0, (i * 0.7) % (Math.PI * 2), 0);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      trunkRef.current?.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, -0.78 + 1.38 * sc, z);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      coneLowRef.current?.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, -0.78 + 2.22 * sc, z);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      coneHighRef.current?.setMatrixAt(i, dummy.matrix);
    });
    if (trunkRef.current) trunkRef.current.instanceMatrix.needsUpdate = true;
    if (coneLowRef.current) coneLowRef.current.instanceMatrix.needsUpdate = true;
    if (coneHighRef.current) coneHighRef.current.instanceMatrix.needsUpdate = true;
  }, []);

  return (
    <group>
      <instancedMesh ref={trunkRef} args={[undefined, undefined, TREE_SPECS.length]} castShadow>
        <cylinderGeometry args={[0.13, 0.19, 1.1, 6]} />
        <meshStandardMaterial color={THEME.treeTrunk} roughness={0.92} />
      </instancedMesh>
      <instancedMesh ref={coneLowRef} args={[undefined, undefined, TREE_SPECS.length]} castShadow receiveShadow>
        <coneGeometry args={[1.0, 1.5, 7]} />
        <meshStandardMaterial color={THEME.treeFoliageB} roughness={0.86} flatShading />
      </instancedMesh>
      <instancedMesh ref={coneHighRef} args={[undefined, undefined, TREE_SPECS.length]} castShadow receiveShadow>
        <coneGeometry args={[0.72, 1.25, 7]} />
        <meshStandardMaterial color={THEME.treeFoliageA} roughness={0.84} flatShading />
      </instancedMesh>
    </group>
  );
}

function InstancedHedges() {
  const ref = useRef<THREE.InstancedMesh | null>(null);

  useEffect(() => {
    const dummy = new THREE.Object3D();
    HEDGE_SPECS.forEach((hg, i) => {
      dummy.position.set(hg.x, -0.48, hg.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(hg.w, hg.h ?? 0.6, hg.d);
      dummy.updateMatrix();
      ref.current?.setMatrixAt(i, dummy.matrix);
    });
    if (ref.current) ref.current.instanceMatrix.needsUpdate = true;
  }, []);

  return (
    <instancedMesh ref={ref} args={[undefined, undefined, HEDGE_SPECS.length]} castShadow receiveShadow>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial color={THEME.hedge} roughness={0.88} metalness={0.01} />
    </instancedMesh>
  );
}

/** Entrance gate with crisp "Department of CSE" signboard generated onto a canvas texture */
function EntranceGate() {
  const signTexture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 192;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, 1024, 192);
      ctx.fillStyle = '#7AE6A7';
      ctx.fillRect(0, 0, 1024, 22);
      ctx.fillRect(0, 170, 1024, 22);
      ctx.fillStyle = '#0F2A1D';
      ctx.font = '700 72px "Space Grotesk", Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Department of CSE', 512, 98);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }, []);

  useEffect(() => {
    return () => {
      signTexture.dispose();
    };
  }, [signTexture]);

  return (
    <group position={[0, -0.78, 11.4]}>
      {/* Left concrete pillar */}
      <mesh position={[-2.55, 1.35, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.62, 2.7, 0.62]} />
        <meshStandardMaterial color="#E6ECE9" roughness={0.75} />
      </mesh>
      <mesh position={[-2.55, 2.75, 0]}>
        <boxGeometry args={[0.74, 0.14, 0.74]} />
        <meshStandardMaterial color={THEME.primary} roughness={0.4} />
      </mesh>

      {/* Right concrete pillar */}
      <mesh position={[2.55, 1.35, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.62, 2.7, 0.62]} />
        <meshStandardMaterial color="#E6ECE9" roughness={0.75} />
      </mesh>
      <mesh position={[2.55, 2.75, 0]}>
        <boxGeometry args={[0.74, 0.14, 0.74]} />
        <meshStandardMaterial color={THEME.primary} roughness={0.4} />
      </mesh>

      {/* Overhead crossbar lintel */}
      <mesh position={[0, 2.38, 0]} castShadow>
        <boxGeometry args={[5.72, 0.78, 0.36]} />
        <meshStandardMaterial color="#D6E3DC" roughness={0.6} />
      </mesh>

      {/* Front & back "Department of CSE" signboard */}
      <mesh position={[0, 2.38, 0.19]}>
        <planeGeometry args={[4.45, 0.84]} />
        <meshBasicMaterial map={signTexture} />
      </mesh>
      <mesh position={[0, 2.38, -0.19]} rotation={[0, Math.PI, 0]}>
        <planeGeometry args={[4.45, 0.84]} />
        <meshBasicMaterial map={signTexture} />
      </mesh>
    </group>
  );
}

/** Decorative ISP radio tower with gentle expanding signal rings near the Internet Cloud pad */
function IspTower({ reducedMotion }: { reducedMotion?: boolean }) {
  const ringRefs = useRef<Array<THREE.Mesh | null>>([]);
  const matRefs = useRef<Array<THREE.MeshBasicMaterial | null>>([]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    ringRefs.current.forEach((mesh, idx) => {
      const mat = matRefs.current[idx];
      if (!mesh || !mat) return;
      if (reducedMotion) {
        const s = 0.65 + idx * 0.55;
        mesh.scale.set(s, s, 1);
        mat.opacity = 0.25 - idx * 0.06;
        return;
      }
      const phase = (t * 0.36 + idx / 3) % 1;
      const scale = 0.35 + phase * 2.15;
      mesh.scale.set(scale, scale, 1);
      mat.opacity = (1 - phase) * 0.38;
    });
  });

  return (
    <group position={[11.6, -0.78, -11.6]}>
      {/* Base pad */}
      <mesh position={[0, 0.14, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.95, 1.15, 0.28, 6]} />
        <meshStandardMaterial color="#D5E2DC" roughness={0.7} />
      </mesh>
      {/* Tapered lattice mast */}
      <mesh position={[0, 3.05, 0]} castShadow>
        <cylinderGeometry args={[0.12, 0.42, 5.8, 4]} />
        <meshStandardMaterial color="#6D867B" roughness={0.5} metalness={0.3} />
      </mesh>
      {/* Cross arms */}
      <mesh position={[0, 4.9, 0]}>
        <boxGeometry args={[1.6, 0.1, 0.1]} />
        <meshStandardMaterial color="#476356" roughness={0.5} />
      </mesh>
      <mesh position={[0, 5.45, 0]}>
        <boxGeometry args={[1.1, 0.09, 0.09]} />
        <meshStandardMaterial color="#476356" roughness={0.5} />
      </mesh>
      {/* Antenna finial beacon */}
      <mesh position={[0, 6.1, 0]}>
        <sphereGeometry args={[0.2, 16, 16]} />
        <meshStandardMaterial color={THEME.voice} roughness={0.28} />
      </mesh>

      {/* Soft expanding horizontal signal rings */}
      {[0, 1, 2].map((idx) => (
        <mesh
          key={idx}
          ref={(el) => {
            ringRefs.current[idx] = el;
          }}
          position={[0, 6.1, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <ringGeometry args={[0.9, 1.02, 48]} />
          <meshBasicMaterial
            ref={(el) => {
              matRefs.current[idx] = el;
            }}
            color={THEME.voice}
            transparent
            opacity={0.3}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
      ))}
    </group>
  );
}

/** Soft slow-moving clouds floating across the upper mint sky */
function SoftClouds({ reducedMotion }: { reducedMotion?: boolean }) {
  const groupRefs = useRef<Array<THREE.Group | null>>([]);

  useFrame((state) => {
    if (reducedMotion) return;
    const t = state.clock.elapsedTime;
    CLOUD_SPECS.forEach((c, idx) => {
      const grp = groupRefs.current[idx];
      if (!grp) return;
      // Gentle wrap across [-48, +48]
      const span = 96;
      const rawX = ((c.x + t * c.speed + span / 2) % span) - span / 2;
      grp.position.x = rawX;
    });
  });

  return (
    <group>
      {CLOUD_SPECS.map((c, idx) => (
        <group
          key={idx}
          ref={(el) => {
            groupRefs.current[idx] = el;
          }}
          position={[c.x, c.y, c.z]}
          scale={c.scale}
        >
          <mesh position={[0, 0, 0]}>
            <sphereGeometry args={[1.65, 10, 8]} />
            <meshBasicMaterial color={THEME.cloud} transparent opacity={0.72} />
          </mesh>
          <mesh position={[-1.4, -0.25, 0.2]}>
            <sphereGeometry args={[1.2, 10, 8]} />
            <meshBasicMaterial color={THEME.cloud} transparent opacity={0.68} />
          </mesh>
          <mesh position={[1.45, -0.2, -0.15]}>
            <sphereGeometry args={[1.3, 10, 8]} />
            <meshBasicMaterial color={THEME.cloud} transparent opacity={0.68} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** Distant faded low-poly campus skyline buildings */
function CampusSkyline() {
  return (
    <group>
      {SKYLINE_BUILDINGS.map((b, idx) => (
        <group key={idx} position={[b.x, -0.78, b.z]}>
          <mesh position={[0, b.h / 2, 0]}>
            <boxGeometry args={[b.w, b.h, b.d]} />
            <meshStandardMaterial color={THEME.skylineWall} roughness={0.95} metalness={0} />
          </mesh>
          {b.roof === 'gable' ? (
            <mesh position={[0, b.h + 1.0, 0]} rotation={[0, Math.PI / 4, 0]}>
              <coneGeometry args={[Math.min(b.w, b.d) * 0.72, 2.0, 4]} />
              <meshStandardMaterial color={THEME.skylineRoof} roughness={0.92} flatShading />
            </mesh>
          ) : (
            <mesh position={[0, b.h + 0.16, 0]}>
              <boxGeometry args={[b.w + 0.3, 0.32, b.d + 0.3]} />
              <meshStandardMaterial color={THEME.skylineRoof} roughness={0.92} />
            </mesh>
          )}
        </group>
      ))}
    </group>
  );
}

interface CampusEnvironmentProps {
  lowGraphics?: boolean;
  reducedMotion?: boolean;
}

export function CampusEnvironment({
  lowGraphics = false,
  reducedMotion = false,
}: CampusEnvironmentProps) {
  const walkways = useMemo(
    () => [
      // Perimeter light-grey apron around building slab
      { x: 0, z: 0, w: 25.8, d: 16.2 },
      // South walkway connecting building to entrance gate
      { x: 0, z: 9.8, w: 4.2, d: 3.8 },
      // North connector path to ISP Gateway pad
      { x: 0, z: -9.1, w: 3.1, d: 3.4 },
      // Connector between ISP Gateway & Internet Cloud pads
      { x: 3.7, z: -10.8, w: 3.6, d: 1.85 },
      // West / East garden stubs
      { x: -14.1, z: 0, w: 2.0, d: 1.5 },
      { x: 14.1, z: 0, w: 2.0, d: 1.5 },
    ],
    []
  );

  return (
    <group>
      {/* #BFEBCF lawn plane catching soft shadows */}
      <mesh position={[0, -0.78, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[180, 180]} />
        <meshStandardMaterial color={THEME.ground} roughness={0.96} metalness={0} />
      </mesh>

      {/* Light grey walkways */}
      {walkways.map((wk, i) => (
        <mesh key={i} position={[wk.x, -0.766, wk.z]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[wk.w, wk.d]} />
          <meshStandardMaterial color={THEME.walkway} roughness={0.86} metalness={0.02} />
        </mesh>
      ))}

      {/* Small access road leading straight to the entrance gate */}
      <group>
        <mesh position={[0, -0.764, 18.2]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[4.4, 13.6]} />
          <meshStandardMaterial color={THEME.road} roughness={0.92} />
        </mesh>
        {/* Cross-road along the far front edge */}
        <mesh position={[0, -0.763, 25.0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[52, 4.2]} />
          <meshStandardMaterial color={THEME.road} roughness={0.92} />
        </mesh>
        {/* Soft dashed centreline */}
        {[12.6, 15.0, 17.4, 19.8, 22.2].map((z) => (
          <mesh key={z} position={[0, -0.758, z]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[0.16, 1.1]} />
            <meshBasicMaterial color={THEME.roadLine} transparent opacity={0.8} />
          </mesh>
        ))}
      </group>

      {/* Soft grounded shadow pads under the elevated white building & external pads */}
      <mesh position={[0, -0.752, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[25.4, 15.8]} />
        <meshBasicMaterial color="#0F2A1D" transparent opacity={0.14} />
      </mesh>
      <mesh position={[0, -0.752, -10.8]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[5.4, 3.6]} />
        <meshBasicMaterial color="#0F2A1D" transparent opacity={0.12} />
      </mesh>
      <mesh position={[7.4, -0.752, -10.8]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[5.4, 3.6]} />
        <meshBasicMaterial color="#0F2A1D" transparent opacity={0.12} />
      </mesh>

      {/* Decorative campus backdrop hidden in Low graphics mode */}
      {!lowGraphics && (
        <>
          <SoftClouds reducedMotion={reducedMotion} />
          <CampusSkyline />
          <InstancedCampusTrees />
          <InstancedHedges />
          <EntranceGate />
          <IspTower reducedMotion={reducedMotion} />
        </>
      )}
    </group>
  );
}
