/**
 * Single source of truth for the Night Campus 3D cutaway floor plan.
 * Units are meters, Y-up. Maps directly to engine node IDs in src/engine/topology.ts.
 */
export interface RoomSpec {
  id: string;
  nodeId: string;
  name: string;
  subtitle: string;
  /** Center X, Z on the floor plane */
  cx: number;
  cz: number;
  /** Width (X) and Depth (Z) */
  w: number;
  d: number;
  /** Frosted glass wall height */
  wallH: number;
  /** Which side faces the central spine (doorway opening) */
  doorSide: 'north' | 'south' | 'east' | 'west' | 'none';
  /** Neon zone accent color */
  accent: string;
  /** Subtle floor tint */
  floorTint: string;
  /** Whether this pad sits outside the main building cutaway */
  isExternal?: boolean;
}

export const CAMPUS_FLOOR = {
  w: 24.4,
  d: 14.8,
  thickness: 0.48,
  cx: 0,
  cz: 0,
} as const;

export const CAMPUS_ROOMS: RoomSpec[] = [
  // North wing (inside main cutaway)
  {
    id: 'room-server',
    nodeId: 'LMS_SRV',
    name: 'Server Room',
    subtitle: 'VLAN 100 · LMS',
    cx: -8.1,
    cz: -4.5,
    w: 6.4,
    d: 4.5,
    wallH: 1.45,
    doorSide: 'south',
    accent: '#137A48',
    floorTint: '#D8F5E5', // Mint
  },
  {
    id: 'room-noc',
    nodeId: 'CORE',
    name: 'Core NOC',
    subtitle: 'CORE · Edge',
    cx: 0,
    cz: -4.4,
    w: 6.2,
    d: 4.2,
    wallH: 0.9,
    doorSide: 'south',
    accent: '#137A48',
    floorTint: '#D8F5E5', // Mint
  },
  {
    id: 'room-wifi',
    nodeId: 'AP_WIFI',
    name: 'Wi-Fi Corner',
    subtitle: 'VLAN 60 · AP',
    cx: 8.1,
    cz: -4.5,
    w: 6.4,
    d: 4.5,
    wallH: 1.15,
    doorSide: 'south',
    accent: '#6D28D9',
    floorTint: '#EFEAF9', // Soft pale lavender
  },

  // South wing (inside main cutaway)
  {
    id: 'room-lab1',
    nodeId: 'SW_LAB1',
    name: 'CS Lab 1',
    subtitle: 'VLAN 10',
    cx: -9.1,
    cz: 4.3,
    w: 4.4,
    d: 4.9,
    wallH: 1.3,
    doorSide: 'north',
    accent: '#0369A1',
    floorTint: '#DCEEFB', // Light blue
  },
  {
    id: 'room-lab2',
    nodeId: 'SW_LAB2',
    name: 'CS Lab 2',
    subtitle: 'VLAN 20',
    cx: -4.4,
    cz: 4.3,
    w: 4.4,
    d: 4.9,
    wallH: 1.3,
    doorSide: 'north',
    accent: '#0369A1',
    floorTint: '#DCEEFB', // Light blue
  },
  {
    id: 'room-sem',
    nodeId: 'SW_SEM',
    name: 'Seminar Hall',
    subtitle: 'VLAN 50',
    cx: 0.45,
    cz: 4.3,
    w: 4.7,
    d: 4.9,
    wallH: 1.4,
    doorSide: 'north',
    accent: '#0F766E',
    floorTint: '#D6F2EE', // Light teal
  },
  {
    id: 'room-fac',
    nodeId: 'SW_FAC',
    name: 'Faculty Room',
    subtitle: 'VLAN 30',
    cx: 5.05,
    cz: 4.3,
    w: 3.9,
    d: 4.9,
    wallH: 1.25,
    doorSide: 'north',
    accent: '#6D28D9',
    floorTint: '#EAE4F8', // Light lavender
  },
  {
    id: 'room-hod',
    nodeId: 'SW_HOD',
    name: 'HOD Office',
    subtitle: 'VLAN 40',
    cx: 9.3,
    cz: 4.3,
    w: 3.9,
    d: 4.9,
    wallH: 1.35,
    doorSide: 'north',
    accent: '#6D28D9',
    floorTint: '#EAE4F8', // Light lavender
  },

  // External Edge / WAN pads north of the department cutaway
  {
    id: 'pad-isp',
    nodeId: 'ISP',
    name: 'ISP Gateway',
    subtitle: '203.0.113.2 · Edge',
    cx: 0,
    cz: -10.8,
    w: 4.6,
    d: 2.9,
    wallH: 0.55,
    doorSide: 'none',
    accent: '#475569',
    floorTint: '#F4F8F6',
    isExternal: true,
  },
  {
    id: 'pad-inet',
    nodeId: 'INET',
    name: 'Internet Cloud',
    subtitle: '198.51.100.10 · Remote',
    cx: 7.4,
    cz: -10.8,
    w: 4.6,
    d: 2.9,
    wallH: 0.55,
    doorSide: 'none',
    accent: '#0369A1',
    floorTint: '#F0F7FC',
    isExternal: true,
  },
];

/** Exact world coordinates for every engine node ID (used by cables, devices & packets in Steps 2-3) */
export const NODE_WORLD_POS: Record<string, [number, number, number]> = {
  INET: [7.4, 0, -10.8],
  ISP: [0, 0, -10.8],
  CORE: [0, 0, -4.4],
  LMS_SRV: [-8.1, 0, -4.5],
  R1: [-5.4, 0, -0.15],
  R2: [5.4, 0, -0.15],
  SW_LAB1: [-9.1, 0, 4.3],
  SW_LAB2: [-4.4, 0, 4.3],
  SW_SEM: [0.45, 0, 4.3],
  SW_FAC: [5.05, 0, 4.3],
  SW_HOD: [9.3, 0, 4.3],
  AP_WIFI: [8.1, 0, -4.5],
};

// Slightly lower tilt so the #A9E4D7 -> #EAFBF1 sky, clouds, and campus skyline show clearly at load
export const DEFAULT_CAMERA_POS: [number, number, number] = [0, 12.2, 24.8];
export const DEFAULT_CAMERA_TARGET: [number, number, number] = [0.2, 0.9, -2.2];
export const TOP_VIEW_CAMERA_POS: [number, number, number] = [0, 29, 0.01];
