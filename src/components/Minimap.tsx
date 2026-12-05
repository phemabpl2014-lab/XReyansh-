import React, { useEffect, useRef } from 'react';
import { Compass, Crosshair, MapPin, Navigation, Shield, Sparkles, Trash2, X } from 'lucide-react';
import type { MapBuildingBlip, MinimapSnapshot } from '../game/types';

interface MinimapProps {
  buildings: MapBuildingBlip[];
  data: MinimapSnapshot;
  inBase: boolean;
  expanded: boolean;
  rotatedLandscape: boolean;
  onToggleExpand: (open?: boolean) => void;
  onSetWaypoint: (x: number, z: number) => void;
  onClearWaypoint: () => void;
  onFastTravel: (x: number, z: number) => void;
  onToggleSecretBase: () => void;
}

const DISTRICT_FILL: Record<MapBuildingBlip['district'], string> = {
  midtown: '#475569',
  financial: '#64748b',
  historic: '#57534e',
  waterfront: '#3b82f6',
  park: '#15803d',
};

const LANDMARKS = [
  { label: 'Mountain Summit (Spider-Jet)', x: 0, z: -530, tag: 'Peak · 85m' },
  { label: 'Mountain Base & Spider-Car', x: 0, z: -454, tag: 'North Bridge' },
  { label: 'Midtown Spire', x: 0, z: 0, tag: 'City Center' },
  { label: 'Central Park', x: -102, z: 136, tag: 'Greenway' },
];

const MAP_CENTER_X = 0;
const MAP_CENTER_Z = -115;

export const Minimap: React.FC<MinimapProps> = ({
  buildings,
  data,
  inBase,
  expanded,
  rotatedLandscape,
  onToggleExpand,
  onSetWaypoint,
  onClearWaypoint,
  onFastTravel,
  onToggleSecretBase,
}) => {
  const miniCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fullCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const mapHalfSpan = Math.max(545, data.worldHalfSize + 135);

  const drawMap = (canvas: HTMLCanvasElement | null, sizePx: number, detailed: boolean) => {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const toPx = (wx: number, wz: number) => ({
      px: ((wx - MAP_CENTER_X + mapHalfSpan) / (mapHalfSpan * 2)) * sizePx,
      py: ((wz - MAP_CENTER_Z + mapHalfSpan) / (mapHalfSpan * 2)) * sizePx,
    });
    const scale = sizePx / (mapHalfSpan * 2);

    // Water & Island Frame
    ctx.fillStyle = '#071222';
    ctx.fillRect(0, 0, sizePx, sizePx);

    const islandMin = toPx(-data.worldHalfSize, -data.worldHalfSize);
    const islandMax = toPx(data.worldHalfSize, data.worldHalfSize);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(
      islandMin.px,
      islandMin.py,
      islandMax.px - islandMin.px,
      islandMax.py - islandMin.py
    );

    // North Causeway Bridge connecting NYC to Spider-Mountain
    const brTL = toPx(-12, -464);
    const brBR = toPx(12, -396);
    ctx.fillStyle = '#475569';
    ctx.fillRect(brTL.px, brTL.py, brBR.px - brTL.px, brBR.py - brTL.py);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.5)';
    ctx.lineWidth = 1;
    ctx.strokeRect(brTL.px, brTL.py, brBR.px - brTL.px, brBR.py - brTL.py);

    // Spider-Mountain Massif & Snow Summit Deck
    const mtCenter = toPx(data.mountainSummitX, data.mountainSummitZ);
    const mtOuterR = 96 * scale;
    const mtMidR = 54 * scale;
    const mtSummitR = 20 * scale;

    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.arc(mtCenter.px, mtCenter.py, mtOuterR, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#475569';
    ctx.beginPath();
    ctx.arc(mtCenter.px, mtCenter.py, mtMidR, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#cbd5e1';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(mtCenter.px, mtCenter.py, Math.max(3.5, mtSummitR), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (detailed) {
      ctx.fillStyle = '#bae6fd';
      ctx.font = '700 9px sans-serif';
      ctx.fillText('MT. SUMMIT', mtCenter.px + Math.max(5, mtSummitR) + 4, mtCenter.py + 3);
    }

    // Park green zone highlight
    const parkTL = toPx(-170, 34);
    const parkBR = toPx(-34, 238);
    ctx.fillStyle = 'rgba(22, 101, 52, 0.55)';
    ctx.fillRect(parkTL.px, parkTL.py, parkBR.px - parkTL.px, parkBR.py - parkTL.py);

    // Grid streets subtle lines
    if (detailed) {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.lineWidth = 1;
      for (let g = -340; g <= 340; g += 68) {
        const pxLine = toPx(g, 0);
        ctx.beginPath();
        ctx.moveTo(pxLine.px, islandMin.py);
        ctx.lineTo(pxLine.px, islandMax.py);
        ctx.stroke();

        const pzLine = toPx(0, g);
        ctx.beginPath();
        ctx.moveTo(islandMin.px, pzLine.py);
        ctx.lineTo(islandMax.px, pzLine.py);
        ctx.stroke();
      }
    }

    // Buildings footprint
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      const p = toPx(b.x, b.z);
      const w = Math.max(1.8, b.width * scale);
      const d = Math.max(1.8, b.depth * scale);
      ctx.fillStyle = DISTRICT_FILL[b.district] || '#475569';
      ctx.fillRect(p.px - w / 2, p.py - d / 2, w, d);
    }

    // Emblems
    ctx.fillStyle = '#fbbf24';
    for (let i = 0; i < data.tokens.length; i++) {
      const t = toPx(data.tokens[i].x, data.tokens[i].z);
      ctx.beginPath();
      ctx.arc(t.px, t.py, detailed ? 2.6 : 1.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Mountain Base Gate
    const sb = toPx(data.secretBaseX, data.secretBaseZ);
    ctx.fillStyle = '#06b6d4';
    ctx.strokeStyle = '#ecfeff';
    ctx.lineWidth = 1.4;
    const sbR = detailed ? 5 : 3;
    ctx.fillRect(sb.px - sbR, sb.py - sbR, sbR * 2, sbR * 2);
    ctx.strokeRect(sb.px - sbR, sb.py - sbR, sbR * 2, sbR * 2);
    if (detailed) {
      ctx.fillStyle = '#a5f3fc';
      ctx.font = '600 9px sans-serif';
      ctx.fillText('BASE GATE', sb.px + 7, sb.py + 3);
    }

    // Spider-Jet Blip
    if (data.jetPos) {
      const jp = toPx(data.jetPos.x, data.jetPos.z);
      ctx.fillStyle = '#38bdf8';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      const jr = detailed ? 5.5 : 3.2;
      ctx.moveTo(jp.px, jp.py - jr);
      ctx.lineTo(jp.px + jr * 0.85, jp.py + jr * 0.75);
      ctx.lineTo(jp.px - jr * 0.85, jp.py + jr * 0.75);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      if (detailed) {
        ctx.fillStyle = '#7dd3fc';
        ctx.font = '600 9px sans-serif';
        ctx.fillText('JET', jp.px + 7, jp.py - 3);
      }
    }

    // Spider-Car Blip (outdoors in NYC / bridge)
    if (!inBase && data.carPos) {
      const cp = toPx(data.carPos.x, data.carPos.z);
      ctx.fillStyle = '#f97316';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      const cr = detailed ? 4.5 : 2.6;
      ctx.fillRect(cp.px - cr, cp.py - cr * 0.7, cr * 2, cr * 1.4);
      ctx.strokeRect(cp.px - cr, cp.py - cr * 0.7, cr * 2, cr * 1.4);
      if (detailed) {
        ctx.fillStyle = '#fdba74';
        ctx.font = '600 9px sans-serif';
        ctx.fillText('CAR', cp.px + 7, cp.py + 3);
      }
    }

    // Active Challenge Ring
    if (data.activeRing) {
      const rp = toPx(data.activeRing.x, data.activeRing.z);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(rp.px, rp.py, detailed ? 6 : 3.6, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Shared Signal Beacon
    if (data.beacon) {
      const bp = toPx(data.beacon.x, data.beacon.z);
      ctx.fillStyle = '#ef4444';
      ctx.strokeStyle = '#fecaca';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(bp.px, bp.py, detailed ? 6 : 3.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (detailed) {
        ctx.fillStyle = '#fca5a5';
        ctx.font = '700 9px sans-serif';
        ctx.fillText('SIGNAL', bp.px + 8, bp.py + 3);
      }
    }

    // Remote Players
    for (let i = 0; i < data.remotes.length; i++) {
      const r = data.remotes[i];
      const rx = r.inBase ? data.secretBaseX : r.x;
      const rz = r.inBase ? data.secretBaseZ : r.z;
      const rp = toPx(rx, rz);
      ctx.fillStyle =
        r.vehicle === 'jet' ? '#38bdf8' : r.vehicle === 'car' ? '#fb923c' : r.hero === 'miles' ? '#fb7185' : '#34d399';
      ctx.beginPath();
      ctx.arc(rp.px, rp.py, detailed ? 4.2 : 2.6, 0, Math.PI * 2);
      ctx.fill();
      if (detailed) {
        const tag = r.vehicle === 'jet' ? ' [Jet]' : r.vehicle === 'car' ? ' [Car]' : r.inBase ? ' [Base]' : '';
        ctx.fillStyle = '#e2e8f0';
        ctx.font = '600 9px sans-serif';
        ctx.fillText(`${r.name.slice(0, 10)}${tag}`, rp.px + 6, rp.py + 3);
      }
    }

    // Player Position + Path Line to Custom Waypoint
    const pl = toPx(data.playerX, data.playerZ);

    if (data.waypoint) {
      const wp = toPx(data.waypoint.x, data.waypoint.z);
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.85)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(pl.px, pl.py);
      ctx.lineTo(wp.px, wp.py);
      ctx.stroke();
      ctx.restore();

      // Waypoint Diamond
      ctx.save();
      ctx.translate(wp.px, wp.py);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#22d3ee';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      const wr = detailed ? 6 : 3.8;
      ctx.fillRect(-wr / 2, -wr / 2, wr, wr);
      ctx.strokeRect(-wr / 2, -wr / 2, wr, wr);
      ctx.restore();
    }

    // Local Player Directional Arrow
    const dirX = -Math.sin(data.playerYaw);
    const dirZ = -Math.cos(data.playerYaw);
    const angle = Math.atan2(dirZ, dirX);

    ctx.save();
    ctx.translate(pl.px, pl.py);
    ctx.rotate(angle);
    ctx.fillStyle = '#ef4444';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    const s = detailed ? 8 : 5.5;
    ctx.moveTo(s, 0);
    ctx.lineTo(-s * 0.7, -s * 0.65);
    ctx.lineTo(-s * 0.35, 0);
    ctx.lineTo(-s * 0.7, s * 0.65);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  };

  useEffect(() => {
    drawMap(miniCanvasRef.current, 128, false);
    if (expanded) {
      drawMap(fullCanvasRef.current, 320, true);
    }
  });

  const handleFullMapClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = fullCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const u = rotatedLandscape
      ? (e.clientY - rect.top) / rect.height
      : (e.clientX - rect.left) / rect.width;
    const v = rotatedLandscape
      ? 1 - (e.clientX - rect.left) / rect.width
      : (e.clientY - rect.top) / rect.height;

    const rawWx = MAP_CENTER_X + (u * 2 - 1) * mapHalfSpan;
    const rawWz = MAP_CENTER_Z + (v * 2 - 1) * mapHalfSpan;
    const wx = Math.max(-data.worldHalfSize, Math.min(data.worldHalfSize, rawWx));
    const wz = Math.max(-630, Math.min(data.worldHalfSize, rawWz));
    onSetWaypoint(wx, wz);
  };

  return (
    <>
      {/* Compact Interactive Corner Minimap */}
      <div className="pointer-events-auto absolute left-4 top-[98px] z-20 flex flex-col items-start gap-1 sm:top-[106px]">
        <button
          type="button"
          onClick={() => onToggleExpand(true)}
          title="Open Tactical Midtown & Mountain Map (M)"
          className="group relative overflow-hidden rounded-xl border border-white/20 bg-slate-950/92 p-1 shadow-xl transition-colors hover:border-cyan-400/70"
        >
          <canvas
            ref={miniCanvasRef}
            width={128}
            height={128}
            className="block h-22 w-22 rounded-lg sm:h-28 sm:w-28"
          />
          <div className="pointer-events-none absolute left-1.5 top-1.5 rounded bg-slate-950/85 px-1 py-0.2 text-[9px] font-bold text-slate-300">
            N
          </div>
          <div className="mt-1 flex items-center justify-between px-1 text-[10px] font-medium text-slate-300">
            <span className="flex items-center gap-1 text-cyan-300">
              <Compass className="h-3 w-3" />
              <span>Map (M)</span>
            </span>
            {data.waypoint ? (
              <span className="font-mono-hud text-cyan-200">{data.waypointDistM}m</span>
            ) : (
              <span className="text-[9px] text-slate-400">{inBase ? 'Mt. Base' : 'Tap Pin'}</span>
            )}
          </div>
        </button>
      </div>

      {/* Expanded Interactive Tactical Map & Fast Travel Modal */}
      {expanded && (
        <div
          className="pointer-events-auto absolute inset-0 z-40 flex items-center justify-center bg-slate-950/82 p-3"
          onClick={() => onToggleExpand(false)}
        >
          <div
            className="w-full max-w-2xl rounded-2xl border border-white/15 bg-slate-950 p-3.5 shadow-2xl sm:p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cyan-500/20 text-cyan-300">
                  <MapPin className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold text-white">
                    Midtown & Spider-Mountain Map
                  </h2>
                  <p className="text-[11px] text-slate-400">
                    Click anywhere to drop a 3D Waypoint or Web-Warp to NYC or Spider-Mountain
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onToggleExpand(false)}
                aria-label="Close tactical map"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-[auto_1fr]">
              {/* Interactive Clickable Map Canvas */}
              <div className="flex flex-col items-center">
                <canvas
                  ref={fullCanvasRef}
                  width={320}
                  height={320}
                  onClick={handleFullMapClick}
                  className="h-64 w-64 cursor-crosshair rounded-xl border border-white/15 shadow-inner sm:h-72 sm:w-72"
                />
                <div className="mt-2 flex flex-wrap items-center justify-center gap-2.5 text-[10px] text-slate-400">
                  <span className="flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-red-500" /> You
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-emerald-400" /> Squad
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="h-2 w-2 bg-sky-400" /> Jet
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="h-2 w-2 bg-orange-400" /> Car
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="h-2 w-2 bg-cyan-400" /> Base / Pin
                  </span>
                </div>
              </div>

              {/* Waypoint Controls & Landmarks */}
              <div className="flex flex-col justify-between gap-2.5">
                <div className="space-y-2">
                  <div className="rounded-xl border border-white/10 bg-slate-900/90 p-2.5">
                    <div className="flex items-center justify-between text-xs font-semibold text-white">
                      <span className="flex items-center gap-1.5">
                        <Crosshair className="h-3.5 w-3.5 text-cyan-400" />
                        <span>Active Waypoint</span>
                      </span>
                      <span className="font-mono-hud text-cyan-300">
                        {data.waypoint ? `${data.waypointDistM}m away` : 'None Set'}
                      </span>
                    </div>
                    {data.waypoint && (
                      <div className="mt-2 flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (data.waypoint) {
                              onFastTravel(data.waypoint.x, data.waypoint.z);
                              onToggleExpand(false);
                            }
                          }}
                          className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-cyan-600 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500"
                        >
                          <Navigation className="h-3.5 w-3.5" />
                          <span>Web-Warp to Pin</span>
                        </button>
                        <button
                          type="button"
                          onClick={onClearWaypoint}
                          className="flex items-center justify-center gap-1 rounded-lg border border-white/15 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-700 hover:text-white"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Clear</span>
                        </button>
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="mb-1.5 text-[11px] font-medium text-slate-400">
                      Landmarks & Fast Travel
                    </div>
                    <div className="space-y-1.5">
                      {data.beacon && (
                        <div className="flex items-center justify-between rounded-lg border border-red-500/35 bg-red-950/35 px-2.5 py-1.5 text-xs">
                          <div>
                            <div className="font-semibold text-red-300">Shared Signal Alert</div>
                            <div className="text-[10px] text-red-200/70">Active Rooftop Event</div>
                          </div>
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => data.beacon && onSetWaypoint(data.beacon.x, data.beacon.z)}
                              className="rounded bg-slate-800 px-2 py-1 text-[10px] font-medium text-white hover:bg-slate-700"
                            >
                              Pin
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (data.beacon) {
                                  onFastTravel(data.beacon.x + 14, data.beacon.z + 14);
                                  onToggleExpand(false);
                                }
                              }}
                              className="rounded bg-red-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-red-500"
                            >
                              Warp Near
                            </button>
                          </div>
                        </div>
                      )}

                      {LANDMARKS.map((lm) => (
                        <div
                          key={lm.label}
                          className="flex items-center justify-between rounded-lg border border-white/10 bg-slate-900/90 px-2.5 py-1.5 text-xs"
                        >
                          <div>
                            <div className="font-medium text-white">{lm.label}</div>
                            <div className="text-[10px] text-slate-400">{lm.tag}</div>
                          </div>
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => onSetWaypoint(lm.x, lm.z)}
                              className="rounded bg-slate-800 px-2 py-1 text-[10px] font-medium text-slate-200 hover:bg-slate-700 hover:text-white"
                            >
                              Pin
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onFastTravel(lm.x, lm.z);
                                onToggleExpand(false);
                              }}
                              className="rounded bg-slate-700 px-2 py-1 text-[10px] font-semibold text-cyan-200 hover:bg-cyan-600 hover:text-white"
                            >
                              Warp
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-white/10 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      onToggleSecretBase();
                      onToggleExpand(false);
                    }}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-cyan-400/40 bg-cyan-600/20 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-600/35"
                  >
                    <Shield className="h-3.5 w-3.5" />
                    <span>{inBase ? 'Go to Mountain Top' : 'Enter Mountain Base'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleExpand(false)}
                    className="flex items-center gap-1 rounded-lg bg-red-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-red-500"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Resume</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
