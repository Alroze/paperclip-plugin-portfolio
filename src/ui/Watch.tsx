// The "Watch" tab: what the stall watch saw at its last check.
import type { useHostNavigation } from '@paperclipai/plugin-sdk/ui';
import type { WatchFeature } from '../watch.ts';
import { spanText, type SignalKind } from '../stall.ts';
import { clock } from './shared.tsx';

export interface WatchView { configured: boolean; checkedAt: number | null; checkMinutes?: number; features: WatchFeature[] }

const SIGNAL_TEXT: Record<SignalKind, string> = { idle: 'Idle', unblocked: 'Blockers finished', run_failed: 'Run failed' };

export const stalledCount = (v: WatchView) => v.features.reduce((n, f) => n + f.tasks.filter((t) => t.signals.length > 0).length, 0);

export function WatchSection({ view, error, nav }: { view: WatchView | null; error: string | null; nav: ReturnType<typeof useHostNavigation> }) {
  const link = (identifier: string | null) => identifier ? <a className="lnk" {...nav.linkProps(`/issues/${identifier}`)}><code>{identifier}</code></a> : null;
  const now = Date.now();
  return (
    <section className="card" aria-labelledby="pov-watch">
      <h3 id="pov-watch">Stall watch</h3>
      {error && <div className="banner error" role="alert">Could not load the stall watch: {error}</div>}
      {!view ? (error ? null : <p className="muted" role="status">Loading the stall watch…</p>)
        : !view.configured ? <p className="muted" role="status">No feature is watched. Add parent tasks in the Project overview plugin settings.</p>
        : view.checkedAt == null ? <p className="muted" role="status">Waiting for the first check.</p>
        : <>
          <p className="hint">Last check {clock(view.checkedAt)}. Checked every {view.checkMinutes} minutes.</p>
          {view.features.length === 0 && <p className="muted" role="status">No watched feature belongs to this project.</p>}
          {view.features.map((f) => (
            <div key={f.ref}>
              <h4 style={{ margin: '4px 0', fontSize: 13 }}>{link(f.identifier)} {f.title}</h4>
              {f.error && <div className="banner warn" role="status">Last check had a problem: {f.error}</div>}
              {f.tasks.length === 0
                ? <p className="muted">No open tasks under this feature.</p>
                : <div className="scroll"><table>
                    <thead><tr><th>ID</th><th>Task</th><th>Status</th><th>Owner</th><th>Signal</th><th>For</th><th>CEO pinged</th></tr></thead>
                    <tbody>{f.tasks.map((t) => (
                      <tr key={t.id}>
                        <td>{link(t.identifier)}</td>
                        <td style={{ minWidth: 220 }}>{t.title}</td>
                        <td><span className="pill">{t.status.replace('_', ' ')}</span></td>
                        <td>{t.owner}</td>
                        <td>{t.error ? <span className="muted">Could not read</span> : t.signals.length === 0 ? 'OK' : t.signals.map((s) => <div key={s.kind}><span className="pill high" title={s.detail}>{SIGNAL_TEXT[s.kind]}</span></div>)}</td>
                        <td>{t.signals.map((s) => <div key={s.kind}>{spanText(now - s.since)}</div>)}</td>
                        <td>{t.signals.map((s) => <div key={s.kind}>{s.pingedAt ? clock(s.pingedAt) : 'Not yet'}{s.escalatedAt ? `, Board ${clock(s.escalatedAt)}` : ''}</div>)}</td>
                      </tr>))}
                    </tbody>
                  </table></div>}
            </div>))}
        </>}
    </section>
  );
}
