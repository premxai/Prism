/**
 * Plays a lesson: the stage (marks over the captured frame, or the whiteboard), the spoken
 * line, and the controls. Used both live while the model is still writing and afterwards.
 */
import { useEffect, useMemo, useRef } from 'react'
import type { Mode, Step } from '../shared/lesson'
import { layoutBoard } from '../shared/board'
import { hasVisual, visualFor } from '../shared/visual'
import { Visuals } from './visuals/Visuals'
import { Board } from './LessonBoard'
import { Marks, placeMarks } from './Marks'
import { canSpeak, speak, stopSpeaking } from '../lib/speech'

export interface StageLesson {
  title: string
  mode: Mode
  think: string
  steps: Step[]
  image: string | null
  imageSize: { width: number; height: number }
}

export function LessonStage({
  lesson,
  index,
  onIndex,
  playing,
  onPlaying,
  speakOn,
  onSpeakOn,
  live,
  note
}: {
  lesson: StageLesson
  index: number
  onIndex: (i: number) => void
  playing: boolean
  onPlaying: (p: boolean) => void
  speakOn: boolean
  onSpeakOn: (on: boolean) => void
  live?: boolean
  note?: React.ReactNode
}): React.JSX.Element {
  const steps = lesson.steps
  const current = steps[Math.min(index, steps.length - 1)]
  const step = Math.min(index, steps.length - 1)
  const marks = useMemo(() => placeMarks(steps, step), [steps, step])
  const visual = useMemo(() => visualFor(steps, step), [steps, step])
  const drawn = hasVisual(visual)
  const spoken = useRef<string>('')

  // Speak the current line, and move on when it has been said (or when its time is up).
  useEffect(() => {
    if (!current) return
    if (speakOn && current.say !== spoken.current) {
      spoken.current = current.say
      speak(current.say)
    }
    if (!playing || step >= steps.length - 1) return
    // A pen, a 3D scene or a diagram needs time to be looked at, not only heard.
    const ms = Math.max(current.say.length * 58 + 1400, drawn ? 4500 : 0)
    const timer = window.setTimeout(() => onIndex(step + 1), ms)
    return () => window.clearTimeout(timer)
  }, [current, playing, step, steps.length, speakOn, onIndex, drawn])

  useEffect(() => {
    if (!speakOn) stopSpeaking()
    return () => stopSpeaking()
  }, [speakOn])

  // Follow the actions, not just the declared mode: a model that says "annotate" but writes
  // whiteboard lines must still be seen, or the room watches a stage that never changes.
  const hasBoard = layoutBoard(steps, steps.length - 1).length > 0
  const onScreen = lesson.mode === 'annotate' || (lesson.mode === 'diagram' && marks.length > 0)
  const isFrame = !!lesson.image && onScreen && !drawn && !hasBoard

  return (
    <div className="lesson">
      <div className={`stage ${isFrame ? 'is-frame' : 'is-board'}`}>
        {isFrame ? (
          <div className="frame-wrap">
            <img src={lesson.image ?? ''} alt="The part of the screen you selected" width={lesson.imageSize.width} height={lesson.imageSize.height} />
            <Marks marks={marks} step={step} width={lesson.imageSize.width} height={lesson.imageSize.height} />
          </div>
        ) : (
          <>
            {(hasBoard || !drawn) && <Board steps={steps} step={step} />}
            {drawn && <Visuals visual={visual} title={lesson.title} />}
          </>
        )}
        {live && (
          <div className="live-badge">
            <span className="dot" /> {isFrame ? 'teaching' : 'drawing'}
          </div>
        )}
      </div>

      <div className="player">
        <div className="caption">
          <p className="say">{current?.say ?? 'Waiting for the first line…'}</p>
          {lesson.think && <p className="think">Teacher's note: {lesson.think}</p>}
        </div>
        <div className="controls">
          <button className="icon" onClick={() => onIndex(Math.max(0, step - 1))} disabled={step === 0} aria-label="Previous step">
            ‹
          </button>
          <button
            className="icon primary"
            onClick={() => onPlaying(!playing)}
            aria-label={playing ? 'Pause' : 'Play'}
            disabled={steps.length < 2}
          >
            {playing ? '❚❚' : '▶'}
          </button>
          <button
            className="icon"
            onClick={() => onIndex(Math.min(steps.length - 1, step + 1))}
            disabled={step >= steps.length - 1}
            aria-label="Next step"
          >
            ›
          </button>
          <div className="dots" aria-hidden="true">
            {steps.map((_, i) => (
              <button key={i} className={i <= step ? 'dot on' : 'dot'} onClick={() => onIndex(i)} aria-label={`Step ${i + 1}`} />
            ))}
          </div>
          <span className="count">
            {step + 1} / {steps.length}
          </span>
          {canSpeak() && (
            <button className={speakOn ? 'ghost on' : 'ghost'} onClick={() => onSpeakOn(!speakOn)} title="Read the lesson aloud">
              {speakOn ? '🔊 Voice on' : '🔇 Voice off'}
            </button>
          )}
        </div>
        {note}
      </div>
    </div>
  )
}
