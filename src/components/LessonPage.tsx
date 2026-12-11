/** One saved or example lesson, played full width. Reachable at #/l/<id>. */
import { useEffect, useState } from 'react'
import { getLesson, type LessonRecord } from '../lib/store'
import { parseLesson, type Lesson } from '../shared/lesson'
import { LessonStage, type StageLesson } from './LessonStage'

export function LessonPage({ id }: { id: string }): React.JSX.Element {
  const [record, setRecord] = useState<LessonRecord | null>(null)
  const [missing, setMissing] = useState(false)
  const [lesson, setLesson] = useState<StageLesson | null>(null)
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [speakOn, setSpeakOn] = useState(true)

  useEffect(() => {
    let alive = true
    setRecord(null)
    setLesson(null)
    setMissing(false)
    void getLesson(id).then((r) => {
      if (!alive) return
      if (!r) {
        setMissing(true)
        return
      }
      setRecord(r)
    })
    return () => {
      alive = false
    }
  }, [id])

  useEffect(() => {
    if (!record) return
    let alive = true
    const build = (size: { width: number; height: number }): void => {
      if (!alive) return
      const parsed: Lesson | null = parseLesson(record, size)
      if (!parsed) {
        setMissing(true)
        return
      }
      setLesson({ ...parsed, image: record.image, imageSize: size })
      setIndex(0)
      setPlaying(true)
    }
    if (!record.image) {
      build({ width: 1280, height: 800 })
      return () => {
        alive = false
      }
    }
    const img = new Image()
    img.onload = () => build({ width: img.naturalWidth || 1280, height: img.naturalHeight || 800 })
    img.onerror = () => build({ width: 1280, height: 800 })
    img.src = record.image
    return () => {
      alive = false
    }
  }, [record])

  if (missing) {
    return (
      <div className="wrap narrow">
        <h2>That lesson is not here</h2>
        <p className="muted">It may have been deleted, or it is private to another account.</p>
        <a className="primary" href="#/">
          Back to the gallery
        </a>
      </div>
    )
  }

  if (!lesson) return <p className="muted wrap">Loading lesson…</p>

  return (
    <div className="studio">
      <div className="studio-head">
        <h2>{lesson.title}</h2>
        <span className="pill">{lesson.mode === 'whiteboard' ? 'Whiteboard' : 'On-screen walkthrough'}</span>
        {record && <span className="muted small">“{record.question}”</span>}
        <a className="ghost" href="#/">
          ← All lessons
        </a>
      </div>
      <LessonStage
        lesson={lesson}
        index={index}
        onIndex={setIndex}
        playing={playing}
        onPlaying={setPlaying}
        speakOn={speakOn}
        onSpeakOn={setSpeakOn}
        note={
          <div className="savebar">
            <a className="primary" href="#/studio">
              Try it on your own screen
            </a>
          </div>
        }
      />
    </div>
  )
}