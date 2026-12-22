import { Line } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { createDefaultLinks } from '../../engine/topology';
import type { LinkConfig, LinkSnapshot } from '../../engine/types';
import { THEME } from '../../theme/tokens';
import { getDeviceAnchorPos } from './NetworkDevices';

const CABLE_Y = 0.055;

export function buildLinkCurve(
  link: Pick<LinkConfig, 'id' | 'a' | 'b' | 'isStandby'>
): THREE.CatmullRomCurve3 {
  const pa = getDeviceAnchorPos(link.a);
  const pb = getDeviceAnchorPos(link.b);
  const a = new THREE.Vector3(pa[0], CABLE_Y, pa[2]);
  const b = new THREE.Vector3(pb[0], CABLE_Y, pb[2]);

  const pts: THREE.Vector3[] = [a];
  if (link.id === 'L_CORE_LMS') {
    pts.push(new THREE.Vector3(-4.2, CABLE_Y, -4.45));
  } else if (link.id === 'L_CORE_R1') {
    pts.push(new THREE.Vector3(-3.2, CABLE_Y, -3.2));
  } else if (link.id === 'L_CORE_R2') {
    pts.push(new THREE.Vector3(3.2, CABLE_Y, -3.2));
  } else if (link.id === 'L_R1_R2') {
    pts.push(new THREE.Vector3(0, CABLE_Y, 0.35));
  } else if (link.isStandby) {
    const midX = (a.x + b.x) / 2;
    const midZ = (a.z + b.z) / 2 + (a.z > 0 ? 0.42 : -0.35);
    pts.push(new THREE.Vector3(midX, CABLE_Y - 0.015, midZ));
  } else if (Math.abs(a.x - b.x) > 0.6 && Math.abs(a.z - b.z) > 0.6) {
    const midZ = a.z < 0 && b.z < 0 ? (a.z + b.z) / 2 : -0.15;
    pts.push(new THREE.Vector3(a.x, CABLE_Y, midZ));
  }
  pts.push(b);

  return new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.25);
}

interface CampusCablesProps {
  liveLinks?: LinkSnapshot[];
  onClickLink?: (linkId: string) => void;
  selectedLinkId?: string | null;
}

export function CampusCables({ liveLinks, onClickLink, selectedLinkId }: CampusCablesProps) {
  const staticLinks = useMemo(() => createDefaultLinks(20), []);
  const coreMatRefs = useRef<Record<string, THREE.MeshStandardMaterial | null>>({});

  const prevUpRef = useRef<Map<string, boolean>>(new Map());
  const rerouteStartRef = useRef<number>(-10);
  const rerouteOrderRef = useRef<string[]>([]);

  useEffect(() => {
    if (!liveLinks) return;
    let newlyFailedId: string | null = null;
    for (const l of liveLinks) {
      const wasUp = prevUpRef.current.get(l.id);
      if (wasUp === true && !l.isUp) {
        newlyFailedId = l.id;
      }
      prevUpRef.current.set(l.id, l.isUp);
    }

    if (newlyFailedId) {
      rerouteStartRef.current = performance.now() / 1000;
      if (newlyFailedId === 'L_CORE_R1') {
        rerouteOrderRef.current = ['L_R1_R2', 'L_CORE_R2', 'L_CORE_ISP'];
      } else if (newlyFailedId === 'L_CORE_R2') {
        rerouteOrderRef.current = ['L_R1_R2', 'L_CORE_R1', 'L_CORE_ISP'];
      } else {
        rerouteOrderRef.current = liveLinks
          .filter((l) => l.isStandby && l.isUp && l.maxUtilization > 0.5)
          .map((l) => l.id);
      }
    }
  }, [liveLinks]);

  useFrame(() => {
    const order = rerouteOrderRef.current;
    if (order.length === 0) return;
    const elapsed = performance.now() / 1000 - rerouteStartRef.current;
    if (elapsed > 3.2) return;

    order.forEach((linkId, hopIdx) => {
      const mat = coreMatRefs.current[linkId];
      if (!mat) return;
      const hopStart = hopIdx * 0.45;
      const hopAge = elapsed - hopStart;
      if (hopAge >= 0 && hopAge <= 1.2) {
        const wave = Math.sin((hopAge / 1.2) * Math.PI);
        mat.color.set(wave > 0.35 ? THEME.accentDark : THEME.cableIdle);
      }
    });
  });

  const cableGeometries = useMemo(() => {
    return staticLinks.map((cfg) => {
      const curve = buildLinkCurve(cfg);
      const radius = cfg.isBottleneck ? 0.095 : cfg.isStandby ? 0.032 : 0.056;
      const geo = new THREE.TubeGeometry(curve, 24, radius, 8, false);
      const linePts = curve.getPoints(28).map((p) => [p.x, p.y + 0.025, p.z] as [number, number, number]);
      return { cfg, geo, linePts };
    });
  }, [staticLinks]);

  const liveMap = useMemo(
    () => new Map((liveLinks ?? []).map((l) => [l.id, l])),
    [liveLinks]
  );

  return (
    <group>
      {cableGeometries.map(({ cfg, geo, linePts }) => {
        const snap = liveMap.get(cfg.id);
        const isUp = snap ? snap.isUp : cfg.isUp;
        const util = snap ? snap.maxUtilization : 0;
        const isSelected = selectedLinkId === cfg.id;

        // Failed links render clearly as RED AND DASHED
        if (!isUp) {
          return (
            <group
              key={cfg.id}
              onClick={(e) => {
                e.stopPropagation();
                onClickLink?.(cfg.id);
              }}
            >
              <Line
                points={linePts}
                color={THEME.cableFail}
                lineWidth={3}
                dashed
                dashSize={0.45}
                gapSize={0.32}
              />
            </group>
          );
        }

        // Healthy cables: grey-green, shifting to dark green / amber / coral under load
        const color = isSelected
          ? THEME.textMain
          : cfg.isStandby && util < 1
            ? THEME.cableStandby
            : util >= 88
              ? THEME.flood
              : util >= 62
                ? THEME.ecn
                : cfg.isBottleneck
                  ? THEME.accentDark
                  : THEME.cableIdle;

        return (
          <mesh
            key={cfg.id}
            geometry={geo}
            onClick={(e) => {
              e.stopPropagation();
              onClickLink?.(cfg.id);
            }}
          >
            <meshStandardMaterial
              ref={(el) => {
                coreMatRefs.current[cfg.id] = el;
              }}
              color={color}
              transparent
              opacity={cfg.isStandby && util < 1 ? 0.42 : 0.92}
              roughness={0.48}
              metalness={0.08}
            />
          </mesh>
        );
      })}
    </group>
  );
}
