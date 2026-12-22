import { Grid, OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import type { SimSnapshot } from '../../engine/types';
import { THEME } from '../../theme/tokens';
import {
  DEFAULT_CAMERA_POS,
  DEFAULT_CAMERA_TARGET,
  TOP_VIEW_CAMERA_POS,
  type RoomSpec,
} from './campusLayout';
import { CampusCables } from './CampusCables';
import { CampusEnvironment } from './CampusEnvironment';
import { CampusFloor } from './CampusFloor';
import { CampusFurniture } from './CampusFurniture';
import { LiveTraffic3D } from './LiveTraffic3D';
import { NetworkDevices } from './NetworkDevices';

interface CameraRigProps {
  topView: boolean;
  resetToken: number;
  focusTarget: { pos: [number, number, number]; target: [number, number, number] } | null;
  idleDrift: boolean;
}

function CameraRig({ topView, resetToken, focusTarget, idleDrift }: CameraRigProps) {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const { camera } = useThree();
  const goalPos = useRef<THREE.Vector3 | null>(null);
  const goalTarget = useRef<THREE.Vector3 | null>(null);
  const lastInteractRef = useRef<number>(0);

  useEffect(() => {
    if (topView) {
      goalPos.current = new THREE.Vector3(...TOP_VIEW_CAMERA_POS);
      goalTarget.current = new THREE.Vector3(0, 0, -0.8);
    } else {
      goalPos.current = new THREE.Vector3(...DEFAULT_CAMERA_POS);
      goalTarget.current = new THREE.Vector3(...DEFAULT_CAMERA_TARGET);
    }
    lastInteractRef.current = performance.now();
  }, [topView, resetToken]);

  useEffect(() => {
    if (focusTarget) {
      goalPos.current = new THREE.Vector3(...focusTarget.pos);
      goalTarget.current = new THREE.Vector3(...focusTarget.target);
      lastInteractRef.current = performance.now();
    }
  }, [focusTarget]);

  useFrame((state, delta) => {
    const controls = controlsRef.current;
    if (!controls) return;

    if (goalPos.current && goalTarget.current) {
      const t = 1 - Math.exp(-delta * 5.2);
      camera.position.lerp(goalPos.current, t);
      controls.target.lerp(goalTarget.current, t);
      controls.update();

      if (
        camera.position.distanceTo(goalPos.current) < 0.06 &&
        controls.target.distanceTo(goalTarget.current) < 0.06
      ) {
        goalPos.current = null;
        goalTarget.current = null;
      }
      return;
    }

    if (idleDrift && !topView && performance.now() - lastInteractRef.current > 3500) {
      const baseX = DEFAULT_CAMERA_POS[0];
      const baseY = DEFAULT_CAMERA_POS[1];
      const baseZ = DEFAULT_CAMERA_POS[2];
      const sway = Math.sin(state.clock.elapsedTime * 0.14) * 2.1;
      const breath = Math.cos(state.clock.elapsedTime * 0.1) * 0.55;
      camera.position.x = THREE.MathUtils.lerp(camera.position.x, baseX + sway, delta * 0.45);
      camera.position.y = THREE.MathUtils.lerp(camera.position.y, baseY + breath, delta * 0.45);
      camera.position.z = THREE.MathUtils.lerp(camera.position.z, baseZ, delta * 0.25);
      controls.update();
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.08}
      minDistance={6}
      maxDistance={46}
      maxPolarAngle={Math.PI / 2.1}
      target={DEFAULT_CAMERA_TARGET}
      onStart={() => {
        goalPos.current = null;
        goalTarget.current = null;
        lastInteractRef.current = performance.now();
      }}
      onEnd={() => {
        lastInteractRef.current = performance.now();
      }}
    />
  );
}

interface NightCampusSceneProps {
  topView: boolean;
  resetToken: number;
  snapshot?: SimSnapshot | null;
  selectedNodeId?: string | null;
  selectedLinkId?: string | null;
  focusTarget: { pos: [number, number, number]; target: [number, number, number] } | null;
  onRoomClick?: (room: RoomSpec) => void;
  onSelectDevice?: (nodeId: string) => void;
  onClickLink?: (linkId: string) => void;
  reducedMotion?: boolean;
  lowGraphics?: boolean;
}

export function NightCampusScene({
  topView,
  resetToken,
  snapshot = null,
  selectedNodeId,
  selectedLinkId,
  focusTarget,
  onRoomClick,
  onSelectDevice,
  onClickLink,
  reducedMotion,
  lowGraphics = false,
}: NightCampusSceneProps) {
  return (
    <div
      className="h-full w-full"
      style={{
        background: `linear-gradient(180deg, ${THEME.skyTop} 0%, ${THEME.skyBottom} 100%)`,
      }}
    >
      <Canvas
        shadows={!lowGraphics}
        camera={{
          position: DEFAULT_CAMERA_POS,
          fov: 38,
          near: 0.1,
          far: 180,
        }}
        dpr={lowGraphics ? [1, 1] : [1, 1.8]}
        gl={{ antialias: !lowGraphics, powerPreference: 'high-performance', alpha: true }}
      >
        <fog attach="fog" args={[THEME.skyBottom, 34, 82]} />

        {/* Soft architectural daylight + crisp directional shadow contrast */}
        <ambientLight intensity={0.68} color="#FFFFFF" />
        <hemisphereLight args={[THEME.skyTop, '#A7D8BC', 0.6]} />
        <directionalLight
          position={[15, 26, 17]}
          intensity={1.18}
          color="#FFFFFF"
          castShadow={!lowGraphics}
          shadow-mapSize={[1024, 1024]}
          shadow-camera-left={-22}
          shadow-camera-right={22}
          shadow-camera-top={22}
          shadow-camera-bottom={-22}
          shadow-bias={-0.0005}
        />
        <directionalLight position={[-15, 10, -12]} intensity={0.32} color="#D8F6E5" />

        {/* Lawn (#BFEBCF), walkways, road, instanced trees/hedges, CSE gate, ISP tower & clouds */}
        <CampusEnvironment lowGraphics={lowGraphics} reducedMotion={reducedMotion} />

        {/* Soft grid across the mint ground */}
        <Grid
          position={[0, -0.77, 0]}
          args={[96, 96]}
          cellSize={2}
          cellThickness={0.5}
          cellColor={THEME.gridMinor}
          sectionSize={8}
          sectionThickness={0.85}
          sectionColor={THEME.gridMajor}
          fadeDistance={56}
          fadeStrength={1.6}
          infiniteGrid
        />

        <CampusFloor
          onRoomClick={onRoomClick}
          onSelectDevice={onSelectDevice}
          selectedNodeId={selectedNodeId}
        />
        <CampusCables
          liveLinks={snapshot?.links}
          selectedLinkId={selectedLinkId}
          onClickLink={onClickLink}
        />
        <CampusFurniture reducedMotion={reducedMotion} />
        <NetworkDevices
          selectedNodeId={selectedNodeId ?? null}
          onSelectDevice={(id) => onSelectDevice?.(id)}
          reducedMotion={reducedMotion}
        />
        <LiveTraffic3D snapshot={snapshot} lowGraphics={lowGraphics} />

        <CameraRig
          topView={topView}
          resetToken={resetToken}
          focusTarget={focusTarget}
          idleDrift={!reducedMotion && !lowGraphics}
        />
      </Canvas>
    </div>
  );
}
