# CampusFlow — Department Network Simulator (3D "Light Mint Campus")

A browser-based, discrete-event, packet-level simulator with a **React Three Fiber 3D "Night Campus"** cutaway diorama, built to evaluate routing and congestion-control mechanisms for a college department sharing a limited ISP uplink.

> **Problem Statement:** *Design and simulate a network for a college department with limited bandwidth, and identify suitable routing and congestion control mechanisms to reduce packet loss and delay.*

Every number on screen is computed directly by the pure TypeScript discrete-event engine running inside a Web Worker. No values are hardcoded, faked, or tuned to favor any scenario.

---

## Quick Start

Requires **Node.js 18+**. No backend, database, or environment variables are needed.

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (typically `http://localhost:5173`).

```bash
npm test        # Run all 27 unit & acceptance tests (Vitest)
npm run build   # Type-check with tsc and build production bundle + Web Worker
npm run preview # Preview the production build locally
```

---

## Architecture

- **`src/engine/`** — Pure TypeScript discrete-event simulation engine (zero React/DOM imports):
  - `eventQueue.ts` — Deterministic binary min-heap keyed by `(time, seq)`
  - `rng.ts` — Mulberry32 seeded PRNG (`same seed + settings = identical results`)
  - `topology.ts` — Hierarchical department graph, `/24` & `/30` VLAN/IP plan, `computeOspfCost`
  - `queue.ts` — `DropTail`, `RED`, `RED+ECN`, `FIFO`, and `Priority QoS` (high-class token-bucket cap + 3:1 WRR anti-starvation)
  - `routing/` — `rip.ts` (RIPv2), `ospf.ts` (single-area OSPF + Dijkstra SPF), `manager.ts` (real control-plane packet delivery & propagation-aware convergence timer)
  - `transport/` — `tcpBase.ts` (slow start, 3-dup-ACK fast retransmit/recovery, Jacobson/Karels RTO, RFC 3168 ECN), `tcpReno.ts`, `tcpCubic.ts`
  - `metrics.ts` — Exact formulas, warm-up discard, window-clipped utilization (`≤ 100%`), packet conservation (`sent === delivered + dropped + inFlight`)
  - `runner.ts` — Fair 5-seed multi-scenario batch runner (`mean`, `min`, `max`, plus per-class breakdown)
- **`src/worker/`** — Dedicated Web Worker (`engine.worker.ts`) keeping simulation fully off the UI thread.
- **`src/components/scene/`** — 3D "Night Campus" diorama built with React Three Fiber, drei, and postprocessing:
  - `campusLayout.ts` — Single source of truth mapping 7 rooms, Core NOC, R1/R2 spine pads, and ISP/Internet pads to engine node IDs
  - `CampusFloor.tsx` — Dark cutaway floor slab, frosted-glass walls with doorway openings, outer-edge room labels (keeping `Dist. R1` & `R2` unobstructed and clickable)
  - `CampusFurniture.tsx` — `InstancedMesh` desks/monitors/chairs, blinking Server Room racks, Internet monoliths, Wi-Fi lounge
  - `NetworkDevices.tsx` — L3 routers with pulsing status rings, L2 access switches, Wi-Fi AP emitting expanding ripples
  - `CampusCables.tsx` — Recessed glowing floor light-channels; failed cables go dark and alternate hops pulse sequentially one hop at a time
  - `LiveTraffic3D.tsx` — `InstancedMesh` glowing packet capsules (cyan=Voice, violet=Web/LMS, mint=Downloads, coral=Flood, amber tint=ECN CE), rising router queue columns, fading coral drop sparks
  - `hud/CampusHud.tsx` & `hud/DeviceDrawer.tsx` — Floating frosted-glass HUD (`white@6%`, `18px` blur, `24px` corners, `Space Grotesk` + `JetBrains Mono`): top-left brand/legend + whole-run counter, top-centre playback pill, left collapsible settings panel (incl. ISP bandwidth & High-Class QoS cap slider), bottom 5-tile metric dock (both ISP link directions shown; busier labeled), bottom-left collapsible event timeline, and right-side drawer opening only on device/link selection.
- **`src/pages/`** — Four screens: **Live Simulation (3D)**, **Compare** (5-seed table, per-class table, Recharts bar charts, CSV/PNG export), **Analysis** (data-driven recommendation & honest trade-offs), and **Design** (SVG diagram, IP plan, link specs, mechanism reference).

### 3D Performance & Accessibility
- `InstancedMesh` used for desks, monitors, chairs, packet capsules (capped at `96` / `42` low-graphics), and drop sparks.
- **Low graphics** toggle (gauge icon, top-right rail) disables bloom, antialiasing, drop sparks, and idle camera drift, and caps DPR to `1`.
- Respects `prefers-reduced-motion` (disables idle camera drift, LED blinking, ring pulsing, and AP ripple expansion).

---

## Metrics & Exact Formulas

All units follow **1 Mbps = 1,000,000 bit/s**. A 3 s warm-up period is discarded before measuring data-plane metrics (the top-left conservation counter is explicitly labeled as **whole run incl. warm-up**).

| Metric | Formula |
|---|---|
| **Packet loss (%)** | `dropped / (delivered + dropped) × 100` (data packets incl. retransmissions; excludes in-flight) |
| **Average delay (ms)** | `mean(recvTime − sendTime)` over delivered data packets (also reports Voice delay & p95) |
| **Throughput (Mbps)** | `unique payload bits delivered / measurement time` *(includes ALL delivered flows, including local `SW_LAB1 → LMS_SRV` traffic that does not cross the ISP uplink)* |
| **Convergence time (s)** | `t(every L3 router received failure info, reran route calc & holds optimal routes) − t(link failure)` — includes real LSA flooding propagation time (`"not measured"` if no failure occurred) |
| **Utilization (%)** | `bits transmitted one dir / (capacity × time) × 100` (both `CORE→ISP` and `ISP→CORE` shown on the 3D card, busier labeled; clipped to `≤ 100%`) |

Packet sizes: Data **1500 B** (1460 B payload + 40 B TCP/IP header), ACK **64 B**, Voice **200 B**, Flood **1500 B**, RIP update **`32 + 20 × entries` B**, OSPF Hello **64 B**, OSPF LSA **`44 + 12 × links` B**.

---

## Measured Results (5 Seeds: `101, 202, 303, 404, 505`, 20 Mbps ISP, Flood 12 Mbps, 40 s, 3 s Warm-Up)

### A. With Link Failure (`L_CORE_R1` fails at `10 s`, link-down signal)

| Scenario | Loss (%) ↓ | Avg Delay (ms) ↓ | Voice Delay (ms) ↓ | p95 Delay (ms) ↓ | Throughput (Mbps) ↑ | Conv. Time (s) ↓ | ISP Util (%) ↑ | ECN Marks | Retx |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **Baseline** (RIP + Reno + DropTail + FIFO) | 20.468 *(20.309–20.628)* | 26.253 *(25.659–26.603)* | 25.858 *(25.255–26.266)* | **34.566** *(34.124–34.912)* | 16.230 *(16.053–16.403)* | 20.0736 *(20.0734–20.0736)* | 84.19 | 0.0 | 189.8 |
| **Improved Routing** (OSPF + Reno + DropTail + FIFO) | **2.156** *(1.491–2.576)* | 29.077 *(27.876–29.980)* | 29.143 *(27.882–30.109)* | 35.053 *(34.713–35.204)* | **19.523** *(19.303–19.796)* | **0.0149** *(0.0147–0.0152)* | 98.14 | 0.0 | 320.2 |
| **Proposed** (OSPF + CUBIC + RED+ECN + QoS 35% cap) | 2.999 *(2.845–3.221)* | **25.943** *(25.750–26.117)* | **22.766** *(22.765–22.767)* | 39.616 *(38.362–40.633)* | 19.228 *(18.775–19.758)* | **0.0149** *(0.0147–0.0152)* | **99.09** | 702.0 | **82.4** |

### B. No Link Failure (`failureTimeSec = null`)

| Scenario | Loss (%) ↓ | Avg Delay (ms) ↓ | Voice Delay (ms) ↓ | p95 Delay (ms) ↓ | Throughput (Mbps) ↑ | Conv. Time (s) | ISP Util (%) ↑ | ECN Marks | Retx |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **Baseline** | **1.567** *(1.252–1.922)* | 27.423 *(26.291–28.425)* | 27.353 *(26.269–28.455)* | **34.058** *(33.882–34.242)* | 19.223 *(18.657–19.696)* | not measured | 96.49 | 0.0 | 343.2 |
| **Improved Routing** | 1.667 *(1.256–1.875)* | 27.721 *(26.834–28.076)* | 27.674 *(26.696–28.087)* | 34.147 *(33.880–34.282)* | 19.413 *(19.117–19.514)* | not measured | 97.43 | 0.0 | 359.6 |
| **Proposed** | 3.179 *(2.854–3.452)* | **25.397** *(25.176–25.755)* | **22.057** *(22.057–22.058)* | 39.816 *(38.194–40.842)* | **19.467** *(18.859–19.997)* | not measured | **99.30** | 763.2 | **162.6** |

*Key insight (honest trade-off):* When there is no link failure, **Proposed** actually has **higher total loss (`3.179%` vs `1.567%`)** because the single shared RED curve probabilistically drops **non-ECN UDP Voice (`3.50%`)** and **Flood (`3.45%`)** packets once the buffer EWMA rises, even while **File TCP hits `0.00%` loss** thanks to ECN. Meanwhile, Priority QoS cuts **Voice p95 delay from `33.25 ms` (Baseline) to `22.34 ms` (Proposed)**! Real-world networks solve this by excluding EF/VoIP traffic from RED or using per-class WRED.

### C. RIP Convergence Sensitivity Across the 30 s Update Cycle (60 s run, 5 seeds, Flood ON)

| Failure Time | Baseline (RIP) Conv. (s) | Baseline Loss (%) | Improved Routing (OSPF) Conv. (s) | OSPF Loss (%) |
|---|---:|---:|---:|---:|
| **`10 s`** | `20.0736` *(20.0734–20.0736)* | 13.89% | `0.0149` *(0.0147–0.0152)* | 2.34% |
| **`17 s`** | `13.0736` *(13.0733–13.0737)* | 9.62% | `0.0150` *(0.0147–0.0152)* | 2.31% |
| **`25 s`** | `5.0736` *(5.0735–5.0736)* | 4.79% | `0.0149` *(0.0147–0.0152)* | 2.15% |

---

## Protocol & System Simplifications (vs. Real-World Implementations)

1. **Layer 2 / Switching:** Access switches use simplified active/standby uplink failover (no RSTP/STP BPDUs, MAC address learning, or ARP).
2. **Addressing & Encapsulation:** Routing tables key off logical node/area IDs mapped to display CIDR subnets rather than longest-prefix-match bitmask lookups or 802.1Q VLAN headers.
3. **Control-Plane Queue Precedence:** RIP/OSPF packets incur real serialization, propagation, and processing delays on links, but bypass data-buffer drop limits so routing is not starved under extreme flood.
4. **RIPv2:** Hop count, 30 s periodic updates, triggered updates (0.1 s debounce), 180 s timeout, 120 s GC, infinity = 16, split horizon with poison reverse. Omits multicast `224.0.0.9`, auth, and Request/Response bootstrap handshake; initial peer adjacency routes are seeded at `t = 0` and refreshed on incoming neighbor updates.
5. **OSPF:** Single-area (Area 0) only; Hello 10 s, Dead 40 s, sequence-numbered LSA flooding, Dijkstra SPF (`cost = max(1, round(100 / bw))`). Omits DR/BDR election, DBD/LSR/LSU/LSAck handshake, and MaxAge aging; initial Router-LSAs flood at `t = 0`.
6. **TCP Reno & CUBIC:** Segment-indexed sequence numbers (fixed MSS = 1460 B payload / 1500 B wire), fixed `IW = 4` for both Reno and CUBIC, no 3-way SYN/FIN handshake, SACK, delayed ACKs, `rwnd`, hystart++, or PRR. ECN follows RFC 3168 (`ECT → CE → ECE → CWR`, once-per-RTT reduction) without AccECN.
7. **Shared RED Curve (No WRED):** Uses `w_q = 0.08`, `minTh = 25%`, `maxTh = 75%`, `maxP = 0.15` without Gentle RED or per-class WRED — meaning non-ECN UDP Voice packets are also subject to early RED drops when the aggregate queue rises.
8. **Priority QoS:** High-class token bucket (default 35% of link capacity, adjustable 15–75% in the 3D Settings panel, 24 kbit burst, work-conserving when lower classes are empty) plus 3:1 packet-count WRR between Medium and Low (not byte-accurate DRR).
9. **Warm-Up & Throughput Scope:** Fixed 3 s warm-up (`warmupSec: 3`) rather than dynamic post-convergence detection. Total `throughputMbps` includes local on-campus `SW_LAB1 → LMS_SRV` traffic that does not cross the ISP uplink.
10. **Silent Failure Scope:** Router-to-router links in `silent-failure` mode wait for protocol timers (OSPF 40 s dead / RIP 180 s timeout). Access-switch link cuts still perform immediate carrier failover.
11. **3D UI Differences vs. Unused 2D Drawer:** The 3D right-hand `DeviceDrawer` provides live queue bars, routing tables, link stats, and **Fail / Restore**, while inline per-link bandwidth/delay/queue/cost input boxes exist only in the legacy 2D `InspectorDrawer.tsx`. Packet capsules are a sampled subset (capped at `96` / `42` low-graphics) while the engine simulates 100% of packets.
12. **Guided Demo:** Switching between Baseline and Proposed resets the simulator to `t = 0` rather than hot-swapping protocols mid-stream; protocol timers stay at real simulated values throughout.
