/**
 * The demo that sells it in ten seconds: one real lesson playing on the landing page, so a
 * visitor sees the product teaching before they share anything of their own.
 */
import { useEffect, useMemo, useState } from 'react'
import { parseLesson } from '../shared/lesson'
import { SAMPLES } from '../shared/samples'
import { Marks, placeMarks } from './Marks'
import type { Mode } from '../shared/lesson'
import { Board } from './LessonBoard'

const SIZE = { width: 1280, height: 800 }

export function HeroDemo({ sampleId = 'sample-budget' }: { sampleId?: string }): React.JSX.Element {
  const sample = SAMPLES.find((s) => s.id === sampleId) ?? SAMPLES[0]
  const lesson = useMemo(() => parseLesson(sample, SIZE), [sample])
  const [step, setStep] = useState(0)
  const steps = lesson?.steps ?? []
  const mode: Mode = lesson?.mode ?? 'annotate'

  useEffect(() => {
    if (steps.length < 2) return
    const timer = window.setInterval(() => setStep((s) => (s + 1) % steps.length), 2600)
    return () => window.clearInterval(timer)
  }, [steps.length])

  if (!lesson) return <div className="hero-demo" />

  const marks = placeMarks(steps, step)
  return (
    <div className="hero-demo" aria-hidden="true">
      <div className={`demo-stage ${mode === 'whiteboard' ? 'is-board' : 'is-frame'}`}>
        {mode === 'whiteboard' || !sample.image ? (
          <Board steps={steps} step={step} />
        ) : (
          <div className="frame-wrap">
            <img src={sample.image} alt="" width={SIZE.width} height={SIZE.height} />
            <Marks marks={marks} step={step} width={SIZE.width} height={SIZE.height} />
          </div>
        )}
      </div>
      <div className="demo-caption">
        <p className="say">{steps[step]?.say}</p>
        <span className="demo-count">
          {step + 1}/{steps.length}
        </span>
      </div>
    </div>
  )
}
