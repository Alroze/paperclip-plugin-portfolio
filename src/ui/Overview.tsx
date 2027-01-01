// The project's "Overview" tab and the link under each project in the left menu. Read only.
import { useMemo, useState } from 'react';
import { usePluginData, useHostNavigation, useHostLocation, type PluginDetailTabProps, type PluginProjectSidebarItemProps } from '@paperclipai/plugin-sdk/ui';
import type { ProjectOverview } from '../data.ts';
import { BUCKETS, priorityRank, RISK_LABELS, type Bucket, type FeatureView } from '../model.ts';
import { css } from './style.ts';
import { WatchSection, stalledCount, type WatchView } from './Watch.tsx';
import { KpiTiles, TrendChart, PLUGIN_KEY, TAB_SLOT_ID, overviewPath, useVisibleRefresh, dateText, clock, sinceText, plural, pctText } from './shared.tsx';

const TAB_LABEL: Record<Bucket, string> = { planned: 'Planned', active: 'Active', blocked: 'Blocked', delivered: 'Delivered', cancelled: 'Cancelled' };
const STATUS_TEXT: Record<string, string> = { backlog: 'Backlog', todo: 'To do', in_progress: 'In progress', in_review: 'In review', blocked: 'Blocked', done: 'Done', cancelled: 'Cancelled' };
type Sort = 'priority' | 'activity' | 'progress';

function Icon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <rect x="3" y="3" width="18" height="18" rx="2" /><path d="M7 15l3-4 3 2 4-6" />
    </svg>
  );
}

/** Entry under each project in the left menu: opens that project's Overview tab. */
export function ProjectOverviewLink({ context }: PluginProjectSidebarItemProps) {
  const nav = useHostNavigation();
  const loc = useHostLocation();
  const ref = (context as { projectRef?: string | null }).projectRef ?? context.entityId;
  if (!ref) return null;
  const path = overviewPath(ref);
  const active = new URLSearchParams(loc.search).get('tab') === `plugin:${PLUGIN_KEY}:${TAB_SLOT_ID}` && loc.pathname === nav.resolveHref(`/projects/${ref}`);
  return (
    <a {...nav.linkProps(path)} aria-current={active ? 'page' : undefined}
      className={`flex items-center gap-2 rounded-md px-2 py-1 text-[13px] transition-colors ${active ? 'bg-sidebar-accent text-sidebar-accent-foreground' : 'text-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'}`}
      style={{ textDecoration: 'none' }}>
      <span className="flex size-4 shrink-0 items-center justify-center"><Icon /></span>
      <span className="min-w-0 flex-1 truncate">Overview</span>
    </a>
  );
}

function IssueLink({ identifier, nav }: { identifier: string | null; nav: ReturnType<typeof useHostNavigation> }) {
  if (!identifier) return null;
  return <a className="lnk" {...nav.linkProps(`/issues/${identifier}`)}><code>{identifier}</code></a>;
}

function FeatureRow({ f, now, nav }: { f: FeatureView; now: number; nav: ReturnType<typeof useHostNavigation> }) {
  const [open, setOpen] = useState(false);
  const owner = f.owner ? f.owner.name : null;
  return (
    <>
      <tr>
        <td style={{ width: 30 }}>
          {f.childCount > 0
            ? <button type="button" className="xbtn" aria-expanded={open} aria-label={`${open ? 'Hide' : 'Show'} ${plural(f.childCount, 'sub-task')} of ${f.title}`} onClick={() => setOpen(!open)}>{open ? '▾' : '▸'}</button>
            : null}
        </td>
        <td><IssueLink identifier={f.identifier} nav={nav} /></td>
        <td style={{ minWidth: 220 }}>
          <div>{f.title}</div>
          {f.goal && <div className="hint">Goal: {f.goal}</div>}
          {f.blocker && <div className="hint">Waiting on {f.blocker.identifier ? `${f.blocker.identifier}: ` : ''}{f.blocker.title}</div>}
        </td>
        <td><span className="pill">{STATUS_TEXT[f.status] ?? f.status}</span></td>
        <td><span className={`pill ${f.priority}`}>{f.priority}</span></td>
        <td>{owner ?? <span className="muted">No owner</span>}</td>
        <td style={{ minWidth: 130 }}>
          {f.progress.total > 0
            ? <div className="row" style={{ flexWrap: 'nowrap' }}>
                <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={f.progress.pct ?? 0} aria-label={`${f.progress.done} of ${f.progress.total} sub-tasks done`} style={{ flex: 1 }}><span style={{ width: `${f.progress.pct ?? 0}%` }} /></div>
                <span className="hint" style={{ whiteSpace: 'nowrap' }}>{f.progress.done}/{f.progress.total}</span>
              </div>
            : <span className="muted">{f.progress.pct === 100 ? 'Done' : 'No sub-tasks'}</span>}
        </td>
        <td className="num" title={f.lastActivityAt ? new Date(f.lastActivityAt).toLocaleString() : undefined}>{f.bucket === 'delivered' ? dateText(f.completedAt) : f.bucket === 'cancelled' ? dateText(f.cancelledAt ?? f.lastActivityAt) : sinceText(f.lastActivityAt, now)}</td>
      </tr>
      {open && f.children.length > 0 && (
        <tr><td /><td colSpan={7}>
          <ul className="kids" aria-label={`Sub-tasks of ${f.title}`}>
            {f.children.map((c) => (
              <li key={c.id}><IssueLink identifier={c.identifier} nav={nav} /><span>{c.title}</span><span className="pill">{STATUS_TEXT[c.status] ?? c.status}</span><span className="hint">{c.owner?.name ?? 'No owner'}</span></li>
            ))}
            {f.childCount > f.children.length && <li className="hint">and {f.childCount - f.children.length} more</li>}
          </ul>
        </td></tr>
      )}
    </>
  );
}

function sortFeatures(list: FeatureView[], sort: Sort, bucket: Bucket): FeatureView[] {
  const act = (f: FeatureView) => (bucket === 'delivered' ? f.completedAt ?? f.lastActivityAt : f.lastActivityAt) ?? 0;
  const out = [...list];
  if (sort === 'priority') out.sort((a, b) => priorityRank(a.priority) - priorityRank(b.priority) || act(b) - act(a));
  else if (sort === 'progress') out.sort((a, b) => (b.progress.pct ?? -1) - (a.progress.pct ?? -1) || act(b) - act(a));
  else out.sort((a, b) => act(b) - act(a));
  return out;
}

export function FeaturesSection({ features, now, nav }: { features: FeatureView[]; now: number; nav: ReturnType<typeof useHostNavigation> }) {
  const [bucket, setBucket] = useState<Bucket>('active');
  const [priority, setPriority] = useState('all');
  const [owner, setOwner] = useState('all');
  const [text, setText] = useState('');
  const [sort, setSort] = useState<Sort>('priority');
  const counts = useMemo(() => Object.fromEntries(BUCKETS.map((b) => [b, features.filter((f) => f.bucket === b).length])) as Record<Bucket, number>, [features]);
  const owners = useMemo(() => [...new Set(features.map((f) => f.owner?.name).filter((n): n is string => !!n))].sort(), [features]);
  const rows = useMemo(() => {
    const q = text.trim().toLowerCase();
    return sortFeatures(features.filter((f) => f.bucket === bucket
      && (priority === 'all' || f.priority === priority)
      && (owner === 'all' || (owner === 'none' ? !f.owner : f.owner?.name === owner))
      && (!q || f.title.toLowerCase().includes(q) || (f.identifier ?? '').toLowerCase().includes(q))), sort, bucket);
  }, [features, bucket, priority, owner, text, sort]);
  const onKey = (e: React.KeyboardEvent) => {
    const i = BUCKETS.indexOf(bucket);
    if (e.key === 'ArrowRight') setBucket(BUCKETS[(i + 1) % BUCKETS.length]);
    else if (e.key === 'ArrowLeft') setBucket(BUCKETS[(i + BUCKETS.length - 1) % BUCKETS.length]);
  };
  return (
    <section className="card" aria-labelledby="pov-features">
      <h3 id="pov-features">Features</h3>
      <div className="tabs" role="tablist" aria-label="Features by status" onKeyDown={onKey}>
        {BUCKETS.map((b) => <button key={b} type="button" role="tab" id={`pov-tab-${b}`} aria-selected={bucket === b} aria-controls="pov-panel" tabIndex={bucket === b ? 0 : -1} onClick={() => setBucket(b)}>{TAB_LABEL[b]} ({counts[b]})</button>)}
      </div>
      <div className="row">
        <label className="row" style={{ gap: 6 }}>Search<input type="text" value={text} onChange={(e) => setText(e.target.value)} placeholder="Title or ID" /></label>
        <label className="row" style={{ gap: 6 }}>Priority
          <select value={priority} onChange={(e) => setPriority(e.target.value)}><option value="all">All</option><option value="critical">Critical</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select></label>
        <label className="row" style={{ gap: 6 }}>Owner
          <select value={owner} onChange={(e) => setOwner(e.target.value)}><option value="all">Anyone</option><option value="none">No owner</option>{owners.map((o) => <option key={o} value={o}>{o}</option>)}</select></label>
        <label className="row" style={{ gap: 6 }}>Sort by
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}><option value="priority">Priority</option><option value="activity">{bucket === 'delivered' ? 'Newest delivered' : 'Last activity'}</option><option value="progress">Progress</option></select></label>
      </div>
      <div id="pov-panel" role="tabpanel" aria-labelledby={`pov-tab-${bucket}`}>
        {rows.length === 0
          ? <p className="muted" role="status">{counts[bucket] === 0 ? `No ${TAB_LABEL[bucket].toLowerCase()} features.` : 'No feature matches these filters.'}</p>
          : <div className="scroll"><table>
              <thead><tr><th aria-label="Expand" /><th>ID</th><th>Feature</th><th>Status</th><th>Priority</th><th>Owner</th><th>Progress</th><th className="num">{bucket === 'delivered' ? 'Delivered' : bucket === 'cancelled' ? 'Cancelled' : 'Last activity'}</th></tr></thead>
              <tbody>{rows.map((f) => <FeatureRow key={f.id} f={f} now={now} nav={nav} />)}</tbody>
            </table></div>}
      </div>
    </section>
  );
}

type OverviewTab = 'features' | 'risks' | 'trend' | 'recent' | 'watch';
const OVERVIEW_TABS: Array<[OverviewTab, string]> = [['features', 'Features'], ['risks', 'Risks'], ['trend', 'Delivery trend'], ['recent', 'Recently delivered'], ['watch', 'Watch']];

export function OverviewTabs({ view, setView, counts }: { view: OverviewTab; setView: (v: OverviewTab) => void; counts: Record<OverviewTab, number | null> }) {
  const move = (d: number) => { const i = OVERVIEW_TABS.findIndex((t) => t[0] === view); const n = OVERVIEW_TABS[(i + d + OVERVIEW_TABS.length) % OVERVIEW_TABS.length]![0]; setView(n); document.getElementById(`pov-tab-${n}`)?.focus(); };
  return (
    <div className="tabs" role="tablist" aria-label="Project overview sections"
      onKeyDown={(e) => { if (e.key === 'ArrowRight') { e.preventDefault(); move(1); } else if (e.key === 'ArrowLeft') { e.preventDefault(); move(-1); } }}>
      {OVERVIEW_TABS.map(([k, label]) => (
        <button type="button" key={k} role="tab" id={`pov-tab-${k}`} className="tab" aria-selected={view === k} aria-controls="pov-panel" tabIndex={view === k ? 0 : -1} onClick={() => setView(k)}>
          {label}{counts[k] != null ? ` (${counts[k]})` : ''}
        </button>))}
    </div>
  );
}

export function ProjectOverviewTab({ context }: PluginDetailTabProps) {
  const companyId = context.companyId ?? '';
  const projectId = context.entityId ?? '';
  const nav = useHostNavigation();
  const [fresh, setFresh] = useState('');
  const [view, setView] = useState<OverviewTab>('features');
  const q = usePluginData<ProjectOverview | null>('project-overview', fresh ? { companyId, projectId, fresh } : { companyId, projectId });
  const w = usePluginData<WatchView>('stall-watch', { companyId, projectId });
  useVisibleRefresh(() => { q.refresh(); w.refresh(); }, !!companyId && !!projectId);
  const d = q.data;

  const body = () => {
    if (!companyId || !projectId) return <p className="muted">Open a project to see its overview.</p>;
    if (d === undefined || d === null && q.loading) return q.error ? null : <p className="muted" role="status">Loading the project overview…</p>;
    if (d === null) return <p className="muted">This project cannot be read, so there is nothing to show.</p>;
    const m = d.model; const now = d.generatedAt;
    return (
      <>
        <div className="grid" style={{ display: 'grid', gap: 4 }}>
          <h2>{d.project.name}</h2>
          {d.project.description && <p className="muted">{d.project.description.slice(0, 400)}</p>}
          <p className="hint">
            Status: {d.project.status.replace('_', ' ')}
            {d.project.lead ? ` · Lead: ${d.project.lead}` : ''}
            {d.project.targetDate ? ` · Target date: ${dateText(Date.parse(d.project.targetDate))}` : ''}
            {d.project.goals.length ? ` · Goal: ${d.project.goals.join(', ')}` : ''}
          </p>
        </div>
        {d.truncated && <div className="banner warn" role="status">This project has more than {d.issuesRead} tasks. The overview reads the newest ones, so older work may be missing from the numbers.</div>}
        <KpiTiles k={m.kpis} />
        <OverviewTabs view={view} setView={setView} counts={{ features: m.features.length, risks: m.risks.reduce((n, g) => n + g.count, 0), trend: null, recent: m.recent.length, watch: w.data ? stalledCount(w.data) : null }} />
        <div role="tabpanel" id="pov-panel" aria-labelledby={`pov-tab-${view}`} style={{ display: 'grid', gap: 16 }}>
        {view === 'features' && (m.features.length === 0
          ? <p className="muted" role="status">This project has no features yet. Features are top-level tasks; chats and routine tasks are not counted.</p>
          : <FeaturesSection features={m.features} now={now} nav={nav} />)}
          {view === 'risks' && <section className="card" aria-labelledby="pov-risks">
            <h3 id="pov-risks">Risks</h3>
            {m.risks.every((g) => g.count === 0)
              ? <p className="muted" role="status">No risks found. Nothing is blocked, stale or unowned.</p>
              : m.risks.filter((g) => g.count > 0).map((g) => (
                <div key={g.kind}>
                  <h4 style={{ margin: '4px 0', fontSize: 13 }}>{RISK_LABELS[g.kind]} ({g.count})</h4>
                  <ul className="risk">{g.items.map((r) => <li key={r.id}><IssueLink identifier={r.identifier} nav={nav} /><span>{r.title}</span><span className="hint">{r.detail}</span></li>)}</ul>
                  {g.count > g.items.length && <p className="hint">and {g.count - g.items.length} more</p>}
                </div>))}
          </section>}
          {view === 'trend' && <section className="card" aria-labelledby="pov-trend">
            <h3 id="pov-trend">Delivery trend, last 8 weeks</h3>
            {m.trend.every((w) => w.completed === 0 && w.created === 0) ? <p className="muted" role="status">No tasks were created or completed in the last 8 weeks.</p> : <TrendChart weeks={m.trend} />}
          </section>}
        {view === 'recent' && <section className="card" aria-labelledby="pov-recent">
          <h3 id="pov-recent">Recently delivered</h3>
          {m.recent.length === 0 ? <p className="muted" role="status">Nothing has been delivered yet.</p>
            : <ul className="risk">{m.recent.map((r) => <li key={r.id}><IssueLink identifier={r.identifier} nav={nav} /><span>{r.title}</span><span className="pill">{r.isFeature ? 'Feature' : 'Task'}</span><span className="hint">{dateText(r.completedAt)}</span></li>)}</ul>}
        </section>}
        {view === 'watch' && <WatchSection view={w.data ?? null} error={w.error?.message ?? null} nav={nav} />}
        </div>
        <p className="hint">Done last 7 days: {m.kpis.doneLast7}. Complete: {pctText(m.kpis.percentComplete)}.</p>
      </>
    );
  };

  return (
    <section className="pov" aria-label="Project overview">
      <style>{css}</style>
      <div className="row spread">
        <p className="hint" role="status">{d ? `Updated ${clock(d.generatedAt)}. Refreshes every 15 seconds while this page is visible.` : ''}</p>
        <button type="button" className="btn small" onClick={() => setFresh(String(Date.now()))} disabled={q.loading} aria-label="Refresh the overview now">{q.loading ? 'Refreshing…' : 'Refresh'}</button>
      </div>
      {q.error && <div className="banner error" role="alert">Could not load the project overview: {q.error.message}{d ? ' Showing the last answer.' : ''}</div>}
      {body()}
    </section>
  );
}
