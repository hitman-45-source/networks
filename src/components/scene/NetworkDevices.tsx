import { Html } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import * as THREE from 'three';
import { THEME } from '../../theme/tokens';
import { NODE_WORLD_POS } from './campusLayout';

interface NetworkDevicesProps {
  selectedNodeId: string | null;
  onSelectDevice: (nodeId: string) => void;
  reducedMotion?: boolean;
}

/** Dark #2F4F40 L3 router body with crisp #7AE6A7 mint status ring */
function RouterDevice({
  nodeId,
  label,
  position,
  selected,
  onClick,
  reducedMotion,
}: {
  nodeId: string;
  label: string;
  position: [number, number, number];
  selected: boolean;
  onClick: (id: string) => void;
  reducedMotion?: boolean;
}) {
  const ringRef = useRef<THREE.Mesh | null>(null);

  useFrame((state) => {
    if (!ringRef.current || reducedMotion) return;
    const s = 1 + Math.sin(state.clock.elapsedTime * 2.0) * 0.035;
    ringRef.current.scale.set(s, s, 1);
  });

  const ringColor = selected ? THEME.accentDark : THEME.primary;

  return (
    <group
      position={position}
      onClick={(e) => {
        e.stopPropagation();
        onClick(nodeId);
      }}
    >
      {/* Crisp #7AE6A7 mint status ring at base */}
      <mesh ref={ringRef} position={[0, 0.06, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.78, 0.98, 48]} />
        <meshStandardMaterial color={ringColor} roughness={0.32} side={THREE.DoubleSide} />
      </mesh>

      {/* Dark #2F4F40 base plinth */}
      <mesh position={[0, 0.12, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.72, 0.82, 0.22, 8]} />
        <meshStandardMaterial color={THEME.routerTrim} roughness={0.4} metalness={0.22} />
      </mesh>

      {/* Dark #2F4F40 upper router body */}
      <mesh position={[0, 0.34, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.58, 0.68, 0.26, 8]} />
        <meshStandardMaterial color={THEME.routerBody} roughness={0.35} metalness={0.24} />
      </mesh>

      {/* Top mint status ring */}
      <mesh position={[0, 0.48, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.18, 0.39, 32]} />
        <meshStandardMaterial color={ringColor} roughness={0.32} side={THREE.DoubleSide} />
      </mesh>

      {(nodeId === 'CORE' || nodeId === 'ISP') && (
        <Html position={[0, 1.08, 0]} center distanceFactor={22} zIndexRange={[20, 0]}>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClick(nodeId);
            }}
            className="cursor-pointer whitespace-nowrap rounded-md border px-2 py-0.5 font-mono text-[9.5px] font-semibold shadow-sm"
            style={{
              background: selected ? THEME.primary : 'rgba(255, 255, 255, 0.92)',
              borderColor: selected ? THEME.accentDark : THEME.border,
              color: THEME.textMain,
            }}
          >
            {label}
          </button>
        </Html>
      )}
    </group>
  );
}

/** White/grey L2 access switch placed near the room doorway */
function AccessSwitch({
  nodeId,
  position,
  selected,
  onClick,
}: {
  nodeId: string;
  position: [number, number, number];
  selected: boolean;
  onClick: (id: string) => void;
}) {
  return (
    <group
      position={position}
      onClick={(e) => {
        e.stopPropagation();
        onClick(nodeId);
      }}
    >
      <mesh position={[0, 0.14, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.88, 0.22, 0.56]} />
        <meshStandardMaterial color={THEME.switchBody} roughness={0.4} metalness={0.2} />
      </mesh>
      <mesh position={[0, 0.26, 0]}>
        <boxGeometry args={[0.68, 0.03, 0.09]} />
        <meshStandardMaterial color={selected ? THEME.accentDark : THEME.primary} roughness={0.35} />
      </mesh>
      <mesh position={[0, 0.14, -0.285]}>
        <boxGeometry args={[0.62, 0.05, 0.02]} />
        <meshStandardMaterial color={THEME.downloads} roughness={0.35} />
      </mesh>
    </group>
  );
}

/** White Wi-Fi AP emitting soft expanding violet ripples */
function WifiAccessPoint({
  position,
  selected,
  onClick,
  reducedMotion,
}: {
  position: [number, number, number];
  selected: boolean;
  onClick: () => void;
  reducedMotion?: boolean;
}) {
  const rippleRefs = useRef<Array<THREE.Mesh | null>>([]);
  const matRefs = useRef<Array<THREE.MeshBasicMaterial | null>>([]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    rippleRefs.current.forEach((mesh, idx) => {
      const mat = matRefs.current[idx];
      if (!mesh || !mat) return;
      if (reducedMotion) {
        const s = 0.7 + idx * 0.5;
        mesh.scale.set(s, s, 1);
        mat.opacity = 0.22 - idx * 0.05;
        return;
      }
      const phase = (t * 0.48 + idx / 3) % 1;
      const scale = 0.45 + phase * 1.95;
      mesh.scale.set(scale, scale, 1);
      mat.opacity = (1 - phase) * 0.34;
    });
  });

  return (
    <group
      position={position}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      <mesh position={[0, 0.34, 0]} castShadow>
        <cylinderGeometry args={[0.06, 0.1, 0.64, 16]} />
        <meshStandardMaterial color={THEME.deviceTrim} roughness={0.45} metalness={0.2} />
      </mesh>
      <mesh position={[0, 0.68, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.42, 0.48, 0.14, 32]} />
        <meshStandardMaterial color={THEME.surfaceWhite} roughness={0.32} metalness={0.08} />
      </mesh>
      <mesh position={[0, 0.76, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.14, 0.27, 32]} />
        <meshStandardMaterial
          color={selected ? THEME.accentDark : THEME.primary}
          side={THREE.DoubleSide}
        />
      </mesh>

      {[0, 1, 2].map((idx) => (
        <mesh
          key={idx}
          ref={(el) => {
            rippleRefs.current[idx] = el;
          }}
          position={[0, 0.76, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <ringGeometry args={[0.72, 0.8, 48]} />
          <meshBasicMaterial
            ref={(el) => {
              matRefs.current[idx] = el;
            }}
            color={THEME.web}
            transparent
            opacity={0.26}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
      ))}
    </group>
  );
}

const SWITCH_OFFSET_POS: Record<string, [number, number, number]> = {
  SW_LAB1: [-9.1, 0, 2.38],
  SW_LAB2: [-4.4, 0, 2.38],
  SW_SEM: [0.45, 0, 2.38],
  SW_FAC: [5.05, 0, 2.38],
  SW_HOD: [9.3, 0, 2.38],
};

export function NetworkDevices({
  selectedNodeId,
  onSelectDevice,
  reducedMotion,
}: NetworkDevicesProps) {
  return (
    <group>
      <RouterDevice
        nodeId="CORE"
        label="CORE"
        position={NODE_WORLD_POS.CORE}
        selected={selectedNodeId === 'CORE'}
        onClick={onSelectDevice}
        reducedMotion={reducedMotion}
      />
      <RouterDevice
        nodeId="R1"
        label="R1"
        position={NODE_WORLD_POS.R1}
        selected={selectedNodeId === 'R1'}
        onClick={onSelectDevice}
        reducedMotion={reducedMotion}
      />
      <RouterDevice
        nodeId="R2"
        label="R2"
        position={NODE_WORLD_POS.R2}
        selected={selectedNodeId === 'R2'}
        onClick={onSelectDevice}
        reducedMotion={reducedMotion}
      />
      <RouterDevice
        nodeId="ISP"
        label="ISP GW"
        position={NODE_WORLD_POS.ISP}
        selected={selectedNodeId === 'ISP'}
        onClick={onSelectDevice}
        reducedMotion={reducedMotion}
      />

      {Object.entries(SWITCH_OFFSET_POS).map(([nodeId, pos]) => (
        <AccessSwitch
          key={nodeId}
          nodeId={nodeId}
          position={pos}
          selected={selectedNodeId === nodeId}
          onClick={onSelectDevice}
        />
      ))}

      <WifiAccessPoint
        position={NODE_WORLD_POS.AP_WIFI}
        selected={selectedNodeId === 'AP_WIFI'}
        onClick={() => onSelectDevice('AP_WIFI')}
        reducedMotion={reducedMotion}
      />
    </group>
  );
}

export function getDeviceAnchorPos(nodeId: string): [number, number, number] {
  if (SWITCH_OFFSET_POS[nodeId]) return SWITCH_OFFSET_POS[nodeId];
  if (nodeId === 'LMS_SRV') return [-8.1, 0, -4.55];
  return NODE_WORLD_POS[nodeId] ?? [0, 0, 0];
}
