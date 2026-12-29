import { useEffect, useRef } from 'react';
import { DAY } from '../model.ts';
import type { Kpis, TrendWeek } from '../model.ts';

export const PLUGIN_KEY = 'mzaferyahsi.portfolio';
export const TAB_SLOT_ID = 'project-overview-tab';
export const REFRESH_MS = 60_000;

/** Path (without company prefix) of a project's Overview tab. */
export function overviewPath(projectRef: string): string {
  return `/projects/${projectRef}?tab=${encodeURIComponent(`plugin:${PLUGIN_KEY}:${TAB_SLOT_ID}`)}`;
}

/** Refresh every 60 s, and only while the browser tab is visible; refresh once when it becomes visible again. */
export function useVisibleRefresh(refreshFn: () => void, enabled: boolean): void {
  const ref = useRef(refreshFn); ref.current = refreshFn;
  useEffect(() => {
    if (!enabled || typeof document === 'undefined') return;
    const tick = () => { if (document.visibilityState !== 'hidden') ref.current(); };
    const t = setInterval(tick, REFRESH_MS);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick); };
  }, [enabled]);
}

export const dateText = (t: number | null): string => t == null ? '–' : new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
export const clock = (t: number): string => new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
export function sinceText(t: number | null, now: number): string {
  if (t == null) return '–';
  const d = now - t;
  if (d < 3_600_000) return 'under an hour ago';
  if (d < DAY) return `${Math.floor(d / 3_600_000)} h ago`;
  return `${Math.floor(d / DAY)} d ago`;
}
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const pctText = (n: number | null) => n == null ? '–' : `${n}%`;

export function KpiTiles({ k }: { k: Kpis }) {
  const tiles: { l: string; n: string; s?: string }[] = [
    { l: 'Features', n: String(k.featuresTotal) },
    { l: 'Delivered', n: String(k.done) },
    { l: 'In progress', n: String(k.active) },
    { l: 'Planned', n: String(k.planned) },
    { l: 'Blocked', n: String(k.blocked) },
    { l: 'Cancelled', n: String(k.cancelled) },
    { l: 'Complete', n: pctText(k.percentComplete), s: 'delivered of features not cancelled' },
    { l: 'Done, last 7 days', n: String(k.doneLast7), s: `${k.doneLast30} in 30 days` },
    { l: 'Median cycle time', n: k.medianCycleDays == null ? '–' : `${k.medianCycleDays} d`, s: 'created to done, 30 days' },
    { l: 'Oldest active item', n: k.oldestActive ? `${k.oldestActive.ageDays} d` : '–', s: k.oldestActive ? `${k.oldestActive.identifier ?? ''} ${k.oldestActive.title}`.trim() : 'nothing active' },
  ];
  return (
    <ul className="stats" aria-label="Key numbers">
      {tiles.map((t) => <li key={t.l} className="stat"><span className="n">{t.n}</span><span className="l">{t.l}</span>{t.s && <span className="s">{t.s}</span>}</li>)}
    </ul>
  );
}

/** Tasks completed per week as bars, tasks created per week as a line. Plain SVG. */
export function TrendChart({ weeks }: { weeks: TrendWeek[] }) {
  const W = 560, H = 190, L = 30, B = 26, T = 10, R = 8;
  const max = Math.max(1, ...weeks.map((w) => Math.max(w.completed, w.created)));
  const step = (W - L - R) / Math.max(1, weeks.length); const bw = Math.min(34, step * 0.55);
  const y = (v: number) => T + (H - T - B) * (1 - v / max);
  const cx = (i: number) => L + step * i + step / 2;
  const line = weeks.map((w, i) => `${i ? 'L' : 'M'}${cx(i).toFixed(1)} ${y(w.created).toFixed(1)}`).join(' ');
  const label = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  const summary = weeks.map((w) => `week of ${label(w.start)}: ${w.completed} completed, ${w.created} created`).join('; ');
  return (
    <div>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Tasks completed and created per week. ${summary}`}>
        {[0, 0.5, 1].map((f) => <g key={f}><line className="grid" x1={L} x2={W - R} y1={y(max * f)} y2={y(max * f)} /><text x={L - 4} y={y(max * f) + 4} textAnchor="end">{Math.round(max * f)}</text></g>)}
        {weeks.map((w, i) => <g key={w.start}>
          <rect x={cx(i) - bw / 2} y={y(w.completed)} width={bw} height={Math.max(0, H - B - y(w.completed))} fill="var(--series-1)" rx={2}><title>{`${label(w.start)}: ${w.completed} completed`}</title></rect>
          <text x={cx(i)} y={H - 8} textAnchor="middle">{label(w.start)}</text>
        </g>)}
        <path d={line} fill="none" stroke="var(--series-2)" strokeWidth={2} />
        {weeks.map((w, i) => <circle key={w.start} cx={cx(i)} cy={y(w.created)} r={3} fill="var(--series-2)"><title>{`${label(w.start)}: ${w.created} created`}</title></circle>)}
      </svg>
      <ul className="legend"><li><span className="sw" style={{ background: 'var(--series-1)' }} />Completed per week</li><li><span className="sw" style={{ background: 'var(--series-2)' }} />Created per week</li></ul>
    </div>
  );
}
