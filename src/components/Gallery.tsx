/** Cards for recent public lessons. The gallery is what a visitor sees before capturing anything. */
import type { LessonRecord } from '../lib/store'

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
          <div className={`card-thumb ${r.mode === 'whiteboard' || !r.thumb ? 'board-thumb' : ''}`}>
            {r.mode === 'whiteboard' || !r.thumb ? (
              <span className="board-preview">{firstLine(r)}</span>
            ) : (
              <img src={r.thumb} alt="" loading="lazy" />
            )}
            <span className={`badge ${r.mode}`}>{r.mode === 'whiteboard' ? 'Whiteboard' : 'On screen'}</span>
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
