import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { THEME } from '../../theme/tokens';

interface DeskPlacement {
  x: number;
  z: number;
  w: number;
  d: number;
  rotY: number;
  screenColor: string;
}

function buildDeskPlacements(): DeskPlacement[] {
  const list: DeskPlacement[] = [];

  for (const row of [3.5, 5.4]) {
    for (const col of [-10.35, -9.1, -7.85]) {
      list.push({ x: col, z: row, w: 0.96, d: 0.52, rotY: 0, screenColor: THEME.voice });
    }
  }
  for (const row of [3.5, 5.4]) {
    for (const col of [-5.65, -4.4, -3.15]) {
      list.push({ x: col, z: row, w: 0.96, d: 0.52, rotY: 0, screenColor: THEME.voice });
    }
  }

  list.push({ x: 0.45, z: 3.15, w: 1.55, d: 0.55, rotY: Math.PI, screenColor: THEME.voice });
  for (const row of [4.4, 5.65]) {
    for (const col of [-0.95, 0.45, 1.85]) {
      list.push({ x: col, z: row, w: 1.15, d: 0.46, rotY: 0, screenColor: THEME.voice });
    }
  }

  list.push({ x: 4.1, z: 3.6, w: 1.15, d: 0.58, rotY: Math.PI / 2, screenColor: THEME.web });
  list.push({ x: 6.0, z: 3.6, w: 1.15, d: 0.58, rotY: -Math.PI / 2, screenColor: THEME.web });
  list.push({ x: 5.05, z: 5.6, w: 1.4, d: 0.58, rotY: 0, screenColor: THEME.web });

  list.push({ x: 9.3, z: 5.25, w: 1.9, d: 0.72, rotY: Math.PI, screenColor: THEME.web });

  return list;
}

function InstancedDesks() {
  const desks = useMemo(() => buildDeskPlacements(), []);
  const topRef = useRef<THREE.InstancedMesh | null>(null);
  const legRef = useRef<THREE.InstancedMesh | null>(null);
  const screenRef = useRef<THREE.InstancedMesh | null>(null);
  const chairRef = useRef<THREE.InstancedMesh | null>(null);

  useEffect(() => {
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    desks.forEach((dk, i) => {
      dummy.position.set(dk.x, 0.36, dk.z);
      dummy.rotation.set(0, dk.rotY, 0);
      dummy.scale.set(dk.w, 0.055, dk.d);
      dummy.updateMatrix();
      topRef.current?.setMatrixAt(i, dummy.matrix);

      dummy.position.set(dk.x, 0.18, dk.z);
      dummy.rotation.set(0, dk.rotY, 0);
      dummy.scale.set(dk.w * 0.88, 0.34, dk.d * 0.78);
      dummy.updateMatrix();
      legRef.current?.setMatrixAt(i, dummy.matrix);

      const forwardX = Math.sin(dk.rotY) * (-dk.d * 0.2);
      const forwardZ = Math.cos(dk.rotY) * (-dk.d * 0.2);
      dummy.position.set(dk.x + forwardX, 0.56, dk.z + forwardZ);
      dummy.rotation.set(0, dk.rotY, 0);
      dummy.scale.set(Math.min(0.62, dk.w * 0.52), 0.26, 0.04);
      dummy.updateMatrix();
      screenRef.current?.setMatrixAt(i, dummy.matrix);
      color.set(dk.screenColor);
      screenRef.current?.setColorAt(i, color);

      const backX = Math.sin(dk.rotY) * (dk.d * 0.72);
      const backZ = Math.cos(dk.rotY) * (dk.d * 0.72);
      dummy.position.set(dk.x + backX, 0.22, dk.z + backZ);
      dummy.rotation.set(0, dk.rotY, 0);
      dummy.scale.set(0.28, 0.06, 0.28);
      dummy.updateMatrix();
      chairRef.current?.setMatrixAt(i, dummy.matrix);
    });

    if (topRef.current) topRef.current.instanceMatrix.needsUpdate = true;
    if (legRef.current) legRef.current.instanceMatrix.needsUpdate = true;
    if (screenRef.current) {
      screenRef.current.instanceMatrix.needsUpdate = true;
      if (screenRef.current.instanceColor) screenRef.current.instanceColor.needsUpdate = true;
    }
    if (chairRef.current) chairRef.current.instanceMatrix.needsUpdate = true;
  }, [desks]);

  return (
    <group>
      <instancedMesh ref={topRef} args={[undefined, undefined, desks.length]} castShadow receiveShadow>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color={THEME.deskTop} roughness={0.45} metalness={0.04} />
      </instancedMesh>
      <instancedMesh ref={legRef} args={[undefined, undefined, desks.length]} receiveShadow>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color={THEME.deskLeg} roughness={0.6} metalness={0.08} />
      </instancedMesh>
      <instancedMesh ref={screenRef} args={[undefined, undefined, desks.length]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial roughness={0.25} metalness={0.15} />
      </instancedMesh>
      <instancedMesh ref={chairRef} args={[undefined, undefined, desks.length]} receiveShadow>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color={THEME.chair} roughness={0.72} metalness={0.03} />
      </instancedMesh>
    </group>
  );
}

/** White/light-grey server racks with subtle mint & green blinking LED bars */
function ServerRacks({ reducedMotion }: { reducedMotion?: boolean }) {
  const ledRefs = useRef<Array<THREE.MeshStandardMaterial | null>>([]);
  const rackX = [-10.05, -8.75, -7.45, -6.15];

  useFrame((state) => {
    if (reducedMotion) return;
    const t = state.clock.elapsedTime;
    ledRefs.current.forEach((mat, i) => {
      if (!mat) return;
      const pulse = 0.5 + 0.5 * Math.sin(t * (2.2 + (i % 3) * 0.8) + i * 1.7);
      mat.opacity = 0.45 + pulse * 0.55;
    });
  });

  return (
    <group position={[0, 0, -5.2]}>
      {rackX.map((x, idx) => (
        <group key={x} position={[x, 0, 0]}>
          <mesh position={[0, 0.72, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.88, 1.4, 0.96]} />
            <meshStandardMaterial color={THEME.deviceBody} roughness={0.38} metalness={0.12} />
          </mesh>
          <mesh position={[0, 1.44, 0]}>
            <boxGeometry args={[0.92, 0.055, 1.0]} />
            <meshStandardMaterial color={THEME.primary} roughness={0.4} metalness={0.08} />
          </mesh>
          {[0.38, 0.72, 1.06].map((y, rowIdx) => {
            const refIndex = idx * 3 + rowIdx;
            const color = rowIdx === 1 ? THEME.voice : THEME.downloads;
            return (
              <mesh key={y} position={[0, y, 0.49]}>
                <boxGeometry args={[0.64, 0.05, 0.025]} />
                <meshStandardMaterial
                  ref={(el) => {
                    ledRefs.current[refIndex] = el;
                  }}
                  color={color}
                  transparent
                  opacity={0.85}
                  roughness={0.3}
                />
              </mesh>
            );
          })}
        </group>
      ))}
    </group>
  );
}

/** Light-grey Internet Cloud monoliths on the external INET pad */
function InternetMonoliths() {
  const towers = [
    { x: 6.45, z: -10.85, h: 1.45, cap: THEME.voice },
    { x: 7.4, z: -10.75, h: 1.95, cap: THEME.primary },
    { x: 8.35, z: -10.85, h: 1.3, cap: THEME.web },
  ];
  return (
    <group>
      {towers.map((t) => (
        <group key={t.x} position={[t.x, 0, t.z]}>
          <mesh position={[0, t.h / 2 + 0.04, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.72, t.h, 0.72]} />
            <meshStandardMaterial color={THEME.deviceBody} roughness={0.42} metalness={0.12} />
          </mesh>
          <mesh position={[0, t.h + 0.065, 0]}>
            <boxGeometry args={[0.76, 0.06, 0.76]} />
            <meshStandardMaterial color={t.cap} roughness={0.35} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function LoungeAndMeetingProps() {
  return (
    <group>
      <mesh position={[8.1, 0.045, -4.5]} receiveShadow>
        <cylinderGeometry args={[1.65, 1.65, 0.015, 32]} />
        <meshStandardMaterial color="#E6E0F8" roughness={0.9} metalness={0.01} />
      </mesh>
      <mesh position={[6.25, 0.19, -5.75]} castShadow receiveShadow>
        <boxGeometry args={[1.8, 0.34, 0.62]} />
        <meshStandardMaterial color="#E2ECE7" roughness={0.78} metalness={0.02} />
      </mesh>
      <mesh position={[9.95, 0.19, -5.75]} castShadow receiveShadow>
        <boxGeometry args={[1.8, 0.34, 0.62]} />
        <meshStandardMaterial color="#E2ECE7" roughness={0.78} metalness={0.02} />
      </mesh>

      <mesh position={[9.3, 0.28, 3.45]} castShadow receiveShadow>
        <cylinderGeometry args={[0.62, 0.62, 0.05, 24]} />
        <meshStandardMaterial color={THEME.deskTop} roughness={0.45} metalness={0.05} />
      </mesh>
      <mesh position={[9.3, 0.14, 3.45]} castShadow>
        <cylinderGeometry args={[0.14, 0.22, 0.28, 16]} />
        <meshStandardMaterial color={THEME.deskLeg} roughness={0.6} metalness={0.12} />
      </mesh>
    </group>
  );
}

export function CampusFurniture({ reducedMotion }: { reducedMotion?: boolean }) {
  return (
    <group>
      <InstancedDesks />
      <ServerRacks reducedMotion={reducedMotion} />
      <InternetMonoliths />
      <LoungeAndMeetingProps />
    </group>
  );
}
