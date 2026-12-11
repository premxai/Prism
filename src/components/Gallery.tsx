/** Cards for recent public lessons. The gallery is what a visitor sees before capturing anything. */
import type { LessonRecord } from '../lib/store'
import { MODE_ICON, MODE_LABEL } from '../shared/modes'

function firstLine(record: LessonRecord): string {
  const step = record.steps[0] as { actions?: { latex?: string; text?: string }[] } | undefined
  const write = step?.actions?.find((a) => a.latex || a.text)
  return write?.latex ?? write?.text ?? '—'
}

export function Gallery({ records, loading }: { records: LessonRecord[]; loading: boolean }): React.JSX.Element {
  return (
    <div className="gallery">
      {loading && <p className="muted">Loading examples…</p>}
      {records.map((r) => (
        <a className="card" href={`#/l/${r.id}`} key={r.id}>
          <div className={`card-thumb ${r.mode === 'annotate' && r.thumb ? '' : 'board-thumb'}`}>
            {r.mode === 'annotate' && r.thumb ? (
              <img src={r.thumb} alt="" loading="lazy" />
            ) : r.mode === 'whiteboard' ? (
              <span className="board-preview">{firstLine(r)}</span>
            ) : (
              <span className="mode-preview" aria-hidden="true">
                {MODE_ICON[r.mode]}
              </span>
            )}
            <span className={`badge ${r.mode}`}>{r.mode === 'annotate' ? 'On screen' : MODE_LABEL[r.mode]}</span>
          </div>
          <div className="card-body">
            <h4>{r.title}</h4>
            <p className="muted small">“{r.question}”</p>
            <p className="muted tiny">
              {r.demo ? 'Example lesson' : new Date(r.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ·{' '}
              {r.steps.length} steps
            </p>
          </div>
        </a>
      ))}
    </div>
  )
}
