import { useEffect, useRef, useState } from 'react';
import type { LinkSnapshot, NodeConfig, SimSnapshot, TrafficType } from '../../engine/types';

interface TopologyCanvasProps {
  nodes: NodeConfig[];
  snapshot: SimSnapshot | null;
  selectedNodeId: string | null;
  selectedLinkId: string | null;
  onSelectNode: (nodeId: string) => void;
  onClickLink: (link: LinkSnapshot, shiftKey: boolean) => void;
  onInspectLink: (linkId: string) => void;
}

const TRAFFIC_COLORS: Record<TrafficType, string> = {
  voice: '#22d3ee', // Cyan
  lms: '#34d399', // Emerald
  file: '#60a5fa', // Blue
  flood: '#fbbf24', // Amber
  control: '#a78bfa', // Violet
};

function utilizationColor(utilPct: number, isUp: boolean, isStandby: boolean): string {
  if (!isUp) return '#f87171';
  if (isStandby && utilPct < 1) return 'rgba(148, 163, 184, 0.28)';
  if (utilPct >= 88) return '#f87171';
  if (utilPct >= 62) return '#fbbf24';
  if (utilPct >= 20) return '#22d3ee';
  return 'rgba(56, 189, 248, 0.55)';
}

function pointToSegmentDist(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function TopologyCanvas({
  nodes,
  snapshot,
  selectedNodeId,
  selectedLinkId,
  onSelectNode,
  onClickLink,
  onInspectLink,
}: TopologyCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hoveredText, setHoveredText] = useState<string | null>(null);
  const hoveredLinkRef = useRef<string | null>(null);
  const hoveredNodeRef = useRef<string | null>(null);
  const sizeRef = useRef({ w: 960, h: 480 });

  // Build quick node map
  const nodeMapRef = useRef(new Map<string, NodeConfig>());
  nodeMapRef.current = new Map(nodes.map((n) => [n.id, n]));

  // Keep latest snapshot in ref for smooth 60fps canvas redraw without re-subscribing
  const snapRef = useRef<SimSnapshot | null>(snapshot);
  snapRef.current = snapshot;

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(320, rect.width);
      const h = Math.max(340, rect.height);
      sizeRef.current = { w, h };
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      const ctx = canvas.getContext('2d');
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let rafId = 0;

    const draw = (nowMs: number) => {
      const { w, h } = sizeRef.current;
      const snap = snapRef.current;
      const padX = 48;
      const padY = 44;
      const toX = (nx: number) => padX + nx * (w - padX * 2);
      const toY = (ny: number) => padY + ny * (h - padY * 2);

      ctx.clearRect(0, 0, w, h);

      // Draw subtle tier bands
      ctx.save();
      ctx.font = '500 10px Inter, sans-serif';
      ctx.fillStyle = 'rgba(148, 163, 184, 0.35)';
      ctx.textAlign = 'left';
      ctx.fillText('EDGE / SERVERS', 14, 22);
      ctx.fillText('DISTRIBUTION', 14, toY(0.5) - 24);
      ctx.fillText('ACCESS (L2 SWITCHES)', 14, toY(0.84) + 46);
      ctx.restore();

      const links = snap?.links ?? [];

      // 1. Draw links
      for (const link of links) {
        const na = nodeMapRef.current.get(link.a);
        const nb = nodeMapRef.current.get(link.b);
        if (!na || !nb) continue;

        const x1 = toX(na.x);
        const y1 = toY(na.y);
        const x2 = toX(nb.x);
        const y2 = toY(nb.y);
        const isHovered = hoveredLinkRef.current === link.id;
        const isSelected = selectedLinkId === link.id;

        const baseColor = utilizationColor(link.maxUtilization, link.isUp, link.isStandby);
        const lineWidth = !link.isUp
          ? 2.2
          : link.isBottleneck
            ? 3.2 + (link.maxUtilization / 100) * 3.8
            : link.isStandby && link.maxUtilization < 1
              ? 1.4
              : 1.8 + (link.maxUtilization / 100) * 2.6;

        ctx.save();
        ctx.beginPath();
        if (!link.isUp) {
          ctx.setLineDash([7, 6]);
        } else if (link.isStandby && link.maxUtilization < 1) {
          ctx.setLineDash([4, 6]);
        }
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.strokeStyle = isSelected ? '#ffffff' : baseColor;
        ctx.lineWidth = isHovered || isSelected ? lineWidth + 1.5 : lineWidth;

        if (!reducedMotion && (link.isBottleneck || link.maxUtilization >= 62 || isHovered || !link.isUp)) {
          ctx.shadowColor = baseColor;
          ctx.shadowBlur = isHovered ? 16 : 10;
        }
        ctx.stroke();
        ctx.restore();

        // Draw bottleneck / link label + failed X mark
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;

        if (!link.isUp) {
          ctx.save();
          ctx.fillStyle = '#0f172a';
          ctx.beginPath();
          ctx.arc(mx, my, 10, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#f87171';
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(mx - 4, my - 4);
          ctx.lineTo(mx + 4, my + 4);
          ctx.moveTo(mx + 4, my - 4);
          ctx.lineTo(mx - 4, my + 4);
          ctx.stroke();
          ctx.restore();
        } else if (link.isBottleneck || link.id === 'L_CORE_R1' || link.id === 'L_CORE_R2' || link.id === 'L_R1_R2') {
          ctx.save();
          const label = link.isBottleneck
            ? `${link.bandwidthMbps} Mbps · ${link.maxUtilization.toFixed(0)}%`
            : `${link.bandwidthMbps} Mbps`;
          ctx.font = '600 10px "JetBrains Mono", monospace';
          const tw = ctx.measureText(label).width + 10;
          ctx.fillStyle = link.isBottleneck ? 'rgba(15, 23, 42, 0.9)' : 'rgba(11, 16, 38, 0.72)';
          ctx.strokeStyle = link.isBottleneck
            ? 'rgba(34, 211, 238, 0.45)'
            : 'rgba(255, 255, 255, 0.1)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(mx - tw / 2, my - 9, tw, 18, 6);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = link.isBottleneck ? '#e2e8f0' : '#94a3b8';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, mx, my);
          ctx.restore();
        }

        // Draw router queue fill bars near egress ends (non-standby active links)
        if (link.isUp && !link.isStandby && (na.kind === 'router' || na.kind === 'isp')) {
          const fill = Math.min(1, link.queueFillAB);
          if (fill > 0.01 || link.isBottleneck) {
            const bx = x1 + (x2 - x1) * 0.22;
            const by = y1 + (y2 - y1) * 0.22;
            drawQueueBar(ctx, bx, by, fill);
          }
        }
        if (link.isUp && !link.isStandby && (nb.kind === 'router' || nb.kind === 'isp')) {
          const fill = Math.min(1, link.queueFillBA);
          if (fill > 0.01 || link.isBottleneck) {
            const bx = x2 + (x1 - x2) * 0.22;
            const by = y2 + (y1 - y2) * 0.22;
            drawQueueBar(ctx, bx, by, fill);
          }
        }
      }

      // 2. Draw glowing sampled packets moving along links
      if (snap && !reducedMotion) {
        const simNow = snap.simTimeSec;
        const maxDraw = 90;
        const step = Math.max(1, Math.ceil(snap.visualPackets.length / maxDraw));
        for (let i = 0; i < snap.visualPackets.length; i += step) {
          const pkt = snap.visualPackets[i];
          const na = nodeMapRef.current.get(pkt.from);
          const nb = nodeMapRef.current.get(pkt.to);
          if (!na || !nb) continue;
          const dur = Math.max(0.0005, pkt.endTime - pkt.startTime);
          const p = (simNow - pkt.startTime) / dur;
          if (p < 0 || p > 1) continue;

          const px = toX(na.x) + (toX(nb.x) - toX(na.x)) * p;
          const py = toY(na.y) + (toY(nb.y) - toY(na.y)) * p;
          const color = TRAFFIC_COLORS[pkt.trafficType];
          const r = pkt.isAck ? 2.4 : pkt.trafficType === 'control' ? 4.2 : 3.6;

          ctx.save();
          ctx.beginPath();
          ctx.arc(px, py, r, 0, Math.PI * 2);
          ctx.fillStyle = color;
          ctx.shadowColor = color;
          ctx.shadowBlur = pkt.isAck ? 4 : 10;
          ctx.fill();

          if (pkt.ce) {
            ctx.beginPath();
            ctx.arc(px, py, r + 2.5, 0, Math.PI * 2);
            ctx.strokeStyle = '#fbbf24';
            ctx.lineWidth = 1.4;
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      // 3. Draw drop burst rings
      if (snap) {
        const simNow = snap.simTimeSec;
        for (const burst of snap.dropBursts) {
          const node = nodeMapRef.current.get(burst.nodeId);
          if (!node) continue;
          const age = simNow - burst.timeSec;
          if (age < 0 || age > 0.75) continue;
          const progress = age / 0.75;
          const bx = toX(node.x);
          const by = toY(node.y);
          ctx.save();
          ctx.beginPath();
          ctx.arc(bx, by, 18 + progress * 24, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(248, 113, 113, ${(1 - progress) * 0.85})`;
          ctx.lineWidth = 2.2 * (1 - progress);
          ctx.stroke();
          ctx.restore();
        }
      }

      // 4. Draw nodes
      for (const node of nodes) {
        const x = toX(node.x);
        const y = toY(node.y);
        const isSelected = selectedNodeId === node.id;
        const isHovered = hoveredNodeRef.current === node.id;
        const isRouter = node.kind === 'router' || node.kind === 'isp';
        const r = isRouter ? 22 : node.kind === 'internet' || node.kind === 'server' ? 20 : 17;

        const accent =
          node.kind === 'router'
            ? '#22d3ee'
            : node.kind === 'isp'
              ? '#a78bfa'
              : node.kind === 'internet'
                ? '#60a5fa'
                : node.kind === 'server'
                  ? '#34d399'
                  : '#94a3b8';

        ctx.save();
        if (isSelected || isHovered) {
          const pulse = reducedMotion ? 1 : 1 + Math.sin(nowMs / 260) * 0.06;
          ctx.beginPath();
          ctx.arc(x, y, (r + 7) * pulse, 0, Math.PI * 2);
          ctx.fillStyle = `${accent}24`;
          ctx.fill();
        }

        // Glass circle body
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        const grad = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 2, x, y, r);
        grad.addColorStop(0, 'rgba(30, 41, 72, 0.96)');
        grad.addColorStop(1, 'rgba(9, 14, 34, 0.96)');
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.strokeStyle = isSelected ? '#ffffff' : accent;
        ctx.lineWidth = isSelected || isHovered ? 2.4 : 1.6;
        ctx.stroke();

        // Crisp node badge glyph
        ctx.fillStyle = accent;
        ctx.font = '700 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const glyph =
          node.kind === 'router'
            ? 'R'
            : node.kind === 'isp'
              ? 'ISP'
              : node.kind === 'internet'
                ? 'WEB'
                : node.kind === 'server'
                  ? 'LMS'
                  : node.id === 'AP_WIFI'
                    ? 'AP'
                    : 'SW';
        ctx.fillText(glyph, x, y);

        // Node label
        ctx.fillStyle = '#e2e8f0';
        ctx.font = '600 11px Inter, sans-serif';
        ctx.fillText(node.label, x, y + r + 14);
        if (node.subnet && node.kind === 'switch') {
          ctx.fillStyle = 'rgba(148, 163, 184, 0.72)';
          ctx.font = '400 9.5px "JetBrains Mono", monospace';
          ctx.fillText(node.subnet, x, y + r + 26);
        }
        ctx.restore();
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [nodes, selectedNodeId, selectedLinkId]);

  const hitTest = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    const snap = snapRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const { w, h } = sizeRef.current;
    const padX = 48;
    const padY = 44;
    const toX = (nx: number) => padX + nx * (w - padX * 2);
    const toY = (ny: number) => padY + ny * (h - padY * 2);

    // Check nodes first
    for (const node of nodes) {
      const dist = Math.hypot(px - toX(node.x), py - toY(node.y));
      if (dist <= 24) {
        return { kind: 'node' as const, node };
      }
    }

    // Check links
    if (snap) {
      let bestLink: LinkSnapshot | null = null;
      let bestDist = 11;
      for (const link of snap.links) {
        const na = nodeMapRef.current.get(link.a);
        const nb = nodeMapRef.current.get(link.b);
        if (!na || !nb) continue;
        const d = pointToSegmentDist(px, py, toX(na.x), toY(na.y), toX(nb.x), toY(nb.y));
        if (d < bestDist) {
          bestDist = d;
          bestLink = link;
        }
      }
      if (bestLink) {
        return { kind: 'link' as const, link: bestLink };
      }
    }
    return null;
  };

  return (
    <div ref={containerRef} className="relative h-[430px] w-full sm:h-[465px]">
      <canvas
        ref={canvasRef}
        className="h-full w-full cursor-pointer rounded-[18px]"
        onMouseMove={(e) => {
          const hit = hitTest(e.clientX, e.clientY);
          if (!hit) {
            hoveredLinkRef.current = null;
            hoveredNodeRef.current = null;
            setHoveredText(null);
            return;
          }
          if (hit.kind === 'node') {
            hoveredNodeRef.current = hit.node.id;
            hoveredLinkRef.current = null;
            const isR = hit.node.kind === 'router' || hit.node.kind === 'isp';
            setHoveredText(
              isR
                ? `${hit.node.label} — click to inspect routing table`
                : `${hit.node.label} (L2 — no routing table)`
            );
          } else {
            hoveredLinkRef.current = hit.link.id;
            hoveredNodeRef.current = null;
            setHoveredText(
              `${hit.link.id} (${hit.link.bandwidthMbps} Mbps, ${hit.link.propagationDelayMs} ms) — click to ${
                hit.link.isUp ? 'fail' : 'restore'
              } · Shift+click to edit`
            );
          }
        }}
        onMouseLeave={() => {
          hoveredLinkRef.current = null;
          hoveredNodeRef.current = null;
          setHoveredText(null);
        }}
        onClick={(e) => {
          const hit = hitTest(e.clientX, e.clientY);
          if (!hit) return;
          if (hit.kind === 'node') {
            onSelectNode(hit.node.id);
          } else {
            if (e.shiftKey) {
              onInspectLink(hit.link.id);
            } else {
              onClickLink(hit.link, e.shiftKey);
              onInspectLink(hit.link.id);
            }
          }
        }}
      />

      {/* Compact legend */}
      <div className="pointer-events-none absolute bottom-2.5 left-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-full border border-white/10 bg-[#070b1a]/80 px-3 py-1 text-[10px] text-slate-300 backdrop-blur-sm">
        <LegendDot color="#22d3ee" label="Voice" />
        <LegendDot color="#34d399" label="LMS/Web" />
        <LegendDot color="#60a5fa" label="File" />
        <LegendDot color="#fbbf24" label="Flood" />
        <LegendDot color="#a78bfa" label="RIP/OSPF" />
        <LegendDot color="#f87171" label="Drop/Failed" />
      </div>

      {/* Hover hint */}
      {hoveredText && (
        <div className="pointer-events-none absolute right-3 top-2.5 rounded-full border border-cyan-300/30 bg-[#070b1a]/90 px-3 py-1 text-[11px] text-cyan-100 shadow-lg">
          {hoveredText}
        </div>
      )}
    </div>
  );
}

function drawQueueBar(ctx: CanvasRenderingContext2D, cx: number, cy: number, fill: number) {
  const bw = 22;
  const bh = 5;
  ctx.save();
  ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 0.8;
  ctx.fillRect(cx - bw / 2, cy - bh / 2, bw, bh);
  ctx.fillStyle = fill > 0.78 ? '#f87171' : fill > 0.45 ? '#fbbf24' : '#22d3ee';
  ctx.fillRect(cx - bw / 2, cy - bh / 2, bw * Math.max(0.05, fill), bh);
  ctx.strokeRect(cx - bw / 2, cy - bh / 2, bw, bh);
  ctx.restore();
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1">
      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
      {label}
    </span>
  );
}
