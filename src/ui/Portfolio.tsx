// "Projects overview": one row per project with the same top-line numbers, each linking to the project's Overview tab.
import { useState } from 'react';
import { usePluginData, useHostNavigation, useHostLocation, type PluginPageProps, type PluginSidebarProps } from '@paperclipai/plugin-sdk/ui';
import type { Portfolio } from '../data.ts';
import { css } from './style.ts';
import { overviewPath, useVisibleRefresh, clock, dateText, sinceText, pctText } from './shared.tsx';

export const PORTFOLIO_ROUTE = '/portfolio';

function Icon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <rect x="3" y="4" width="18" height="4" rx="1" /><rect x="3" y="10" width="14" height="4" rx="1" /><rect x="3" y="16" width="9" height="4" rx="1" />
    </svg>
  );
}

export function PortfolioSidebarLink({ context }: PluginSidebarProps) {
  const nav = useHostNavigation();
  const loc = useHostLocation();
  if (!context.companyId) return null;
  const base = nav.resolveHref(PORTFOLIO_ROUTE);
  const active = loc.pathname === base || loc.pathname.startsWith(`${base}/`);
  return (
    <a {...nav.linkProps(PORTFOLIO_ROUTE)} aria-current={active ? 'page' : undefined}
      className={`flex items-center gap-2.5 mx-2 rounded-lg px-2 py-1.5 text-left font-medium transition-colors ${active ? 'bg-sidebar-accent text-sidebar-accent-foreground' : 'text-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'}`}
      style={{ textDecoration: 'none' }}>
      <span className="relative flex size-4 shrink-0 items-center justify-center"><Icon /></span>
      <span className="min-w-0 flex-1 truncate">Projects overview</span>
    </a>
  );
}

export function PortfolioPage({ context }: PluginPageProps) {
  const companyId = context.companyId ?? '';
  const nav = useHostNavigation();
  const [fresh, setFresh] = useState('');
  const q = usePluginData<Portfolio>('portfolio', fresh ? { companyId, fresh } : { companyId });
  useVisibleRefresh(() => q.refresh(), !!companyId);
  const [sort, setSort] = useState<'name' | 'risk' | 'complete'>('risk');
  const d = q.data;
  const rows = d ? [...d.projects].sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name) : sort === 'risk' ? b.riskCount - a.riskCount || a.name.localeCompare(b.name) : (b.kpis.percentComplete ?? -1) - (a.kpis.percentComplete ?? -1)) : [];

  const body = () => {
    if (!companyId) return <p className="muted">Pick a company to see its projects.</p>;
    if (!d) return q.error ? null : <p className="muted" role="status">Loading the projects…</p>;
    if (!rows.length) return <p className="muted" role="status">There are no projects yet.</p>;
    return (
      <div className="card"><div className="scroll"><table>
        <caption className="sr">Projects with their key numbers</caption>
        <thead><tr><th>Project</th><th>Status</th><th className="num">Features</th><th className="num">Delivered</th><th className="num">In progress</th><th className="num">Planned</th><th className="num">Blocked</th><th className="num">Cancelled</th><th className="num">Complete</th><th className="num">Done, 7 days</th><th className="num">Risks</th><th>Lead</th><th className="num">Last activity</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.projectId}>
            <th scope="row" style={{ fontWeight: 500, color: 'var(--foreground)' }}><a className="lnk" {...nav.linkProps(overviewPath(r.urlKey))}>{r.name}</a>{r.targetDate && <div className="hint">Target {dateText(Date.parse(r.targetDate))}</div>}</th>
            <td>{r.status.replace('_', ' ')}</td>
            <td className="num">{r.kpis.featuresTotal}</td><td className="num">{r.kpis.done}</td><td className="num">{r.kpis.active}</td><td className="num">{r.kpis.planned}</td>
            <td className="num">{r.kpis.blocked}</td><td className="num">{r.kpis.cancelled}</td><td className="num">{pctText(r.kpis.percentComplete)}</td><td className="num">{r.kpis.doneLast7}</td>
            <td className="num">{r.riskCount}</td><td>{r.lead ?? <span className="muted">None</span>}</td><td className="num">{sinceText(r.lastActivityAt, d.generatedAt)}</td>
          </tr>))}</tbody>
      </table></div></div>
    );
  };

  return (
    <section className="pov" aria-label="Projects overview">
      <style>{css}</style>
      <div className="row spread"><h2>Projects overview</h2>
        <div className="row">
          <label className="row" style={{ gap: 6 }}>Sort by<select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}><option value="risk">Most risks</option><option value="complete">Most complete</option><option value="name">Name</option></select></label>
          <button type="button" className="btn small" onClick={() => setFresh(String(Date.now()))} disabled={q.loading} aria-label="Refresh the projects now">{q.loading ? 'Refreshing…' : 'Refresh'}</button>
        </div>
      </div>
      <p className="hint" role="status">{d ? `Updated ${clock(d.generatedAt)}. Refreshes every 15 seconds while this page is visible.` : ''}</p>
      {q.error && <div className="banner error" role="alert">Could not load the projects: {q.error.message}{d ? ' Showing the last answer.' : ''}</div>}
      {d?.truncatedProjects && <div className="banner warn" role="status">Only the first 100 projects are shown.</div>}
      {body()}
    </section>
  );
}
