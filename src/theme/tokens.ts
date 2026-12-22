/**
 * Single source of truth for the Light Mint CampusFlow theme.
 * Shared across UI components, Three.js 3D scene, SVG diagrams, and Recharts charts.
 *
 * Contrast rule: `#7AE6A7` is ALWAYS a fill with `#0F2A1D` text on top —
 * never used as small text or thin lines on white/light backgrounds.
 */
export const THEME = {
  primary: '#7AE6A7',
  bgStart: '#F4FDF8',
  bgEnd: '#DDF8E9',
  textMain: '#0F2A1D',
  textMuted: '#476356',
  accentDark: '#137A48',
  border: '#BFEFD4',
  glassBg: 'rgba(255, 255, 255, 0.65)',
  glassSolid: '#F2FCF6',
  surfaceSubtle: 'rgba(255, 255, 255, 0.55)',
  surfaceWhite: '#FFFFFF',
  surfaceLight: '#ECF7F1',
  shadowSoft: '0 12px 36px rgba(15, 42, 29, 0.08)',

  // Packet & status semantic colors (WCAG AA compliant on light surfaces)
  voice: '#0369A1',
  web: '#6D28D9',
  downloads: '#137A48',
  flood: '#E11D48',
  routing: '#475569',
  ecn: '#B45309',
  warning: '#B45309',

  // 3D scene daylight materials (high depth & contrast mint campus backdrop)
  skyTop: '#A9E4D7',
  skyBottom: '#EAFBF1',
  ground: '#BFEBCF',
  walkway: '#E2E9E5',
  road: '#CFD9D4',
  roadLine: '#F5FAF7',
  skylineWall: '#CFE2DA',
  skylineRoof: '#B5CEC3',
  cloud: '#F7FEFA',
  treeFoliageA: '#68B28E',
  treeFoliageB: '#539E7A',
  treeTrunk: '#83918B',
  hedge: '#6FB893',
  sceneBg: '#EAFBF1',
  floorSlab: '#FFFFFF',
  floorPlinth: '#DCEEE4',
  floorRoom: '#F6FDFA',
  floorCorridor: '#F1F8F4',
  gridMinor: '#A8DCBE',
  gridMajor: '#8BCDA8',
  wallGlass: '#FFFFFF',
  wallTop: '#4FCB86',
  wallBase: '#B0C7BC',
  deskTop: '#9DB4C0',
  deskLeg: '#7892A0',
  chair: '#89A2B0',
  deviceBody: '#F4F8F6',
  deviceTrim: '#D3DFD9',
  routerBody: '#2F4F40',
  routerTrim: '#233C30',
  switchBody: '#3B5C4C',
  deviceDarkDetail: '#476356',
  cableIdle: '#6B8579',
  cableActive: '#137A48',
  cableStandby: '#94AEA2',
  cableFail: '#E11D48',
} as const;

export const TRAFFIC_THEME_COLORS = {
  voice: THEME.voice,
  lms: THEME.web,
  file: THEME.downloads,
  flood: THEME.flood,
  control: THEME.routing,
} as const;
