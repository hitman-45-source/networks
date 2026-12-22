import { Html } from '@react-three/drei';
import { THEME } from '../../theme/tokens';
import { CAMPUS_FLOOR, CAMPUS_ROOMS, type RoomSpec } from './campusLayout';

interface CampusFloorProps {
  onRoomClick?: (room: RoomSpec) => void;
  onSelectDevice?: (nodeId: string) => void;
  selectedNodeId?: string | null;
}

const WALL_THICKNESS = 0.12;
const DOOR_WIDTH = 1.45;

/** Highly transparent frosted-glass cutaway wall with crisp solid `#4FCB86` top edge */
function FrostedWallSegment({
  position,
  size,
}: {
  position: [number, number, number];
  size: [number, number, number];
}) {
  const [w, h, d] = size;
  return (
    <group position={position}>
      {/* More transparent white frosted glass body */}
      <mesh receiveShadow>
        <boxGeometry args={[w, h, d]} />
        <meshPhysicalMaterial
          color={THEME.wallGlass}
          transparent
          opacity={0.34}
          roughness={0.22}
          metalness={0.02}
          reflectivity={0.45}
          depthWrite={false}
        />
      </mesh>
      {/* Solid #4FCB86 green top edge cap */}
      <mesh position={[0, h / 2 + 0.025, 0]}>
        <boxGeometry args={[w + 0.012, 0.055, d + 0.012]} />
        <meshStandardMaterial color={THEME.wallTop} roughness={0.32} metalness={0.06} />
      </mesh>
      {/* Subtle architectural baseboard */}
      <mesh position={[0, -h / 2 + 0.035, 0]}>
        <boxGeometry args={[w + 0.015, 0.07, d + 0.015]} />
        <meshStandardMaterial color={THEME.wallBase} roughness={0.65} metalness={0.05} />
      </mesh>
    </group>
  );
}

function RoomCutaway({
  room,
  selected,
  onClick,
}: {
  room: RoomSpec;
  selected: boolean;
  onClick?: (room: RoomSpec) => void;
}) {
  const { cx, cz, w, d, wallH, doorSide, accent, floorTint, isExternal } = room;
  const hw = w / 2;
  const hd = d / 2;
  const yWall = wallH / 2 + 0.02;

  const sideSegment = (totalLen: number) => Math.max(0.25, (totalLen - DOOR_WIDTH) / 2);

  return (
    <group position={[cx, 0, cz]}>
      {/* External detached pad plinth (ISP / Internet) */}
      {isExternal && (
        <group>
          <mesh position={[0, -0.22, 0]} receiveShadow castShadow>
            <boxGeometry args={[w + 0.3, 0.44, d + 0.3]} />
            <meshStandardMaterial color={THEME.floorPlinth} roughness={0.68} metalness={0.05} />
          </mesh>
          <mesh position={[0, 0.012, 0]}>
            <boxGeometry args={[w + 0.34, 0.03, d + 0.34]} />
            <meshStandardMaterial color={THEME.primary} roughness={0.4} />
          </mesh>
        </group>
      )}

      {/* Room floor inset plate */}
      <mesh
        position={[0, 0.02, 0]}
        receiveShadow
        onClick={(e) => {
          e.stopPropagation();
          onClick?.(room);
        }}
      >
        <boxGeometry args={[w - 0.08, 0.04, d - 0.08]} />
        <meshStandardMaterial
          color={selected ? '#D7F5E5' : floorTint}
          roughness={0.65}
          metalness={0.03}
        />
      </mesh>

      {/* Crisp mint inner floor outline */}
      <mesh position={[0, 0.042, -hd + 0.05]}>
        <boxGeometry args={[w - 0.08, 0.008, 0.045]} />
        <meshBasicMaterial color={selected ? THEME.accentDark : THEME.primary} />
      </mesh>
      <mesh position={[0, 0.042, hd - 0.05]}>
        <boxGeometry args={[w - 0.08, 0.008, 0.045]} />
        <meshBasicMaterial color={selected ? THEME.accentDark : THEME.primary} />
      </mesh>
      <mesh position={[-hw + 0.05, 0.042, 0]}>
        <boxGeometry args={[0.045, 0.008, d - 0.08]} />
        <meshBasicMaterial color={selected ? THEME.accentDark : THEME.primary} />
      </mesh>
      <mesh position={[hw - 0.05, 0.042, 0]}>
        <boxGeometry args={[0.045, 0.008, d - 0.08]} />
        <meshBasicMaterial color={selected ? THEME.accentDark : THEME.primary} />
      </mesh>

      {/* North wall */}
      {doorSide === 'north' ? (
        <>
          <FrostedWallSegment
            position={[-(DOOR_WIDTH / 2 + sideSegment(w) / 2), yWall, -hd]}
            size={[sideSegment(w), wallH, WALL_THICKNESS]}
          />
          <FrostedWallSegment
            position={[DOOR_WIDTH / 2 + sideSegment(w) / 2, yWall, -hd]}
            size={[sideSegment(w), wallH, WALL_THICKNESS]}
          />
        </>
      ) : (
        <FrostedWallSegment position={[0, yWall, -hd]} size={[w, wallH, WALL_THICKNESS]} />
      )}

      {/* South wall */}
      {doorSide === 'south' ? (
        <>
          <FrostedWallSegment
            position={[-(DOOR_WIDTH / 2 + sideSegment(w) / 2), yWall, hd]}
            size={[sideSegment(w), wallH, WALL_THICKNESS]}
          />
          <FrostedWallSegment
            position={[DOOR_WIDTH / 2 + sideSegment(w) / 2, yWall, hd]}
            size={[sideSegment(w), wallH, WALL_THICKNESS]}
          />
        </>
      ) : (
        <FrostedWallSegment position={[0, yWall, hd]} size={[w, wallH, WALL_THICKNESS]} />
      )}

      {/* West & East walls */}
      <FrostedWallSegment position={[-hw, yWall, 0]} size={[WALL_THICKNESS, wallH, d]} />
      <FrostedWallSegment position={[hw, yWall, 0]} size={[WALL_THICKNESS, wallH, d]} />

      {/* Smaller crisp room labels positioned outside walls — completely off desks & routers */}
      <Html
        position={[
          0,
          isExternal ? wallH + 0.5 : wallH + 0.25,
          isExternal ? -hd - 0.55 : cz > 0 ? hd + 0.42 : -hd - 0.42,
        ]}
        center
        distanceFactor={20}
        zIndexRange={[10, 0]}
        style={{ pointerEvents: 'none' }}
      >
        <div
          className="select-none whitespace-nowrap rounded-md border px-1.5 py-0.5 text-center shadow-sm"
          style={{
            background: selected ? THEME.primary : 'rgba(255, 255, 255, 0.9)',
            borderColor: selected ? THEME.accentDark : THEME.border,
          }}
        >
          <div
            className="font-heading text-[8.5px] font-semibold leading-none tracking-tight"
            style={{ color: THEME.textMain }}
          >
            {room.name}
          </div>
          <div
            className="mt-0.5 font-mono text-[6.5px] font-medium leading-none"
            style={{ color: selected ? THEME.textMain : accent }}
          >
            {room.subtitle}
          </div>
        </div>
      </Html>
    </group>
  );
}

/** Architectural distribution hub floor pads for R1 and R2 (fully clickable) */
function SpinePad({
  nodeId,
  x,
  z,
  label,
  selected,
  onClick,
}: {
  nodeId: string;
  x: number;
  z: number;
  label: string;
  selected: boolean;
  onClick?: (nodeId: string) => void;
}) {
  return (
    <group
      position={[x, 0.03, z]}
      onClick={(e) => {
        e.stopPropagation();
        onClick?.(nodeId);
      }}
    >
      <mesh receiveShadow>
        <cylinderGeometry args={[1.1, 1.25, 0.08, 32]} />
        <meshStandardMaterial color={THEME.surfaceWhite} roughness={0.48} metalness={0.05} />
      </mesh>
      <mesh position={[0, 0.046, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[1.02, 1.2, 48]} />
        <meshStandardMaterial
          color={selected ? THEME.accentDark : THEME.primary}
          roughness={0.35}
          side={2}
        />
      </mesh>
      <Html position={[0, 1.18, 0]} center distanceFactor={22} zIndexRange={[20, 0]}>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onClick?.(nodeId);
          }}
          className="cursor-pointer whitespace-nowrap rounded-md border px-2 py-0.5 font-mono text-[9.5px] font-semibold shadow-sm transition hover:brightness-95"
          style={{
            background: selected ? THEME.primary : 'rgba(255, 255, 255, 0.92)',
            borderColor: selected ? THEME.accentDark : THEME.border,
            color: THEME.textMain,
          }}
        >
          {label}
        </button>
      </Html>
    </group>
  );
}

export function CampusFloor({ onRoomClick, onSelectDevice, selectedNodeId }: CampusFloorProps) {
  const { w, d, thickness, cx, cz } = CAMPUS_FLOOR;

  return (
    <group>
      {/* Very pale mint architectural floor slab */}
      <group position={[cx, 0, cz]}>
        <mesh position={[0, -thickness / 2, 0]} receiveShadow castShadow>
          <boxGeometry args={[w, thickness, d]} />
          <meshStandardMaterial color={THEME.floorSlab} roughness={0.72} metalness={0.02} />
        </mesh>

        {/* Soft lower plinth */}
        <mesh position={[0, -thickness - 0.14, 0]} receiveShadow>
          <boxGeometry args={[w - 0.5, 0.28, d - 0.5]} />
          <meshStandardMaterial color={THEME.floorPlinth} roughness={0.78} metalness={0.02} />
        </mesh>

        {/* Mint perimeter edge trim (#7AE6A7) */}
        <mesh position={[0, -0.005, -d / 2 - 0.015]}>
          <boxGeometry args={[w + 0.06, 0.055, 0.05]} />
          <meshStandardMaterial color={THEME.primary} roughness={0.35} />
        </mesh>
        <mesh position={[0, -0.005, d / 2 + 0.015]}>
          <boxGeometry args={[w + 0.06, 0.055, 0.05]} />
          <meshStandardMaterial color={THEME.primary} roughness={0.35} />
        </mesh>
        <mesh position={[-w / 2 - 0.015, -0.005, 0]}>
          <boxGeometry args={[0.05, 0.055, d + 0.06]} />
          <meshStandardMaterial color={THEME.primary} roughness={0.35} />
        </mesh>
        <mesh position={[w / 2 + 0.015, -0.005, 0]}>
          <boxGeometry args={[0.05, 0.055, d + 0.06]} />
          <meshStandardMaterial color={THEME.primary} roughness={0.35} />
        </mesh>

        {/* Subtle central spine corridor strip */}
        <mesh position={[0, 0.008, -0.15]} receiveShadow>
          <boxGeometry args={[w - 1.2, 0.016, 3.0]} />
          <meshStandardMaterial color={THEME.floorCorridor} roughness={0.7} metalness={0.02} />
        </mesh>

        {/* Faint grid across the floor slab */}
        <gridHelper
          args={[24, 24, THEME.gridMajor, THEME.gridMinor]}
          position={[0, 0.021, 0]}
          scale={[1, 1, d / w]}
        />
      </group>

      {/* Distribution router pads (fully clickable) */}
      <SpinePad
        nodeId="R1"
        x={-5.4}
        z={-0.15}
        label="Dist. R1"
        selected={selectedNodeId === 'R1'}
        onClick={onSelectDevice}
      />
      <SpinePad
        nodeId="R2"
        x={5.4}
        z={-0.15}
        label="Dist. R2"
        selected={selectedNodeId === 'R2'}
        onClick={onSelectDevice}
      />

      {/* All department rooms + Core NOC + external ISP / Internet pads */}
      {CAMPUS_ROOMS.map((room) => (
        <RoomCutaway
          key={room.id}
          room={room}
          selected={selectedNodeId === room.nodeId}
          onClick={onRoomClick}
        />
      ))}
    </group>
  );
}
