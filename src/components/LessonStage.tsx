/**
 * Plays a lesson: the stage (marks over the captured frame, or the whiteboard), the spoken
 * line, and the controls. Used both live while the model is still writing and afterwards.
 */
import { useEffect, useMemo, useRef } from 'react'
import type { Mode, Step } from '../shared/lesson'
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
  const spoken = useRef<string>('')

  // Speak the current line, and move on when it has been said (or when its time is up).
  useEffect(() => {
    if (!current) return
    if (speakOn && current.say !== spoken.current) {
      spoken.current = current.say
      speak(current.say)
    }
    if (!playing || step >= steps.length - 1) return
    const ms = current.say.length * 58 + 1400
    const timer = window.setTimeout(() => onIndex(step + 1), ms)
    return () => window.clearTimeout(timer)
  }, [current, playing, step, steps.length, speakOn, onIndex])

  useEffect(() => {
    if (!speakOn) stopSpeaking()
    return () => stopSpeaking()
  }, [speakOn])

  // Follow the actions, not just the declared mode: a model that says "annotate" but writes
  // whiteboard lines must still be seen, or the room watches a stage that never changes.
  const hasBoard = steps.some((s) => s.actions.some((a) => a.type === 'board_write' || a.type === 'board_draw'))
  const isWhiteboard = lesson.mode === 'whiteboard' || !lesson.image || hasBoard

  return (
    <div className="lesson">
      <div className={`stage ${isWhiteboard ? 'is-board' : 'is-frame'}`}>
        {isWhiteboard ? (
          <Board steps={steps} step={step} />
        ) : (
          <div className="frame-wrap">
            <img src={lesson.image ?? ''} alt="The part of the screen you selected" width={lesson.imageSize.width} height={lesson.imageSize.height} />
            <Marks marks={marks} step={step} width={lesson.imageSize.width} height={lesson.imageSize.height} />
          </div>
        )}
        {live && (
          <div className="live-badge">
            <span className="dot" /> {isWhiteboard ? 'writing' : 'teaching'}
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
