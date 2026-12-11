/**
 * The studio: share a screen, box the thing you're stuck on, ask, watch it teach.
 * Everything here is browser APIs — getDisplayMedia, a canvas, fetch — no install.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { askLesson } from '../lib/ai'
import { canShareScreen, captureScreen, cropFrame, frameFromFile, thumbnail, type Crop, type Frame } from '../lib/capture'
import { saveLesson } from '../lib/store'
import { isCloud } from '../lib/supabase'
import { dragToRect, type Rect } from '../shared/selection'
import { pickSample } from '../shared/samples'
import { toMeta, toStep, type Mode, type Step } from '../shared/lesson'
import { LessonStage, type StageLesson } from './LessonStage'
import { MODE_LABEL } from '../shared/modes'
import { AskPart } from './visuals/askPart'

type Phase = 'idle' | 'frame' | 'ready' | 'asking' | 'done'

const SUGGESTIONS = [
  'What is this?',
  "Explain this like I'm 12",
  'Why is this broken?',
  'What should I click next?',
  'Draw how this works',
  'Show it to me in 3D'
]

interface SpeechRecognitionLike {
  lang: string
  interimResults: boolean
  continuous: boolean
  start: () => void
  stop: () => void
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: (() => void) | null
  onend: (() => void) | null
}

function recognizer(): SpeechRecognitionLike | null {
  const w = window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike }
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition
  if (!Ctor) return null
  const r = new Ctor()
  r.lang = 'en-US'
  r.interimResults = false
  r.continuous = false
  return r
}

const ON_MAC = /Mac|iPhone|iPad/.test(navigator.userAgent)
const SHORTCUT = ON_MAC ? '⌘B' : 'Ctrl+B'

export function Studio({ signedIn, onAskSignIn }: { signedIn: boolean; onAskSignIn: () => void }): React.JSX.Element {
  const [phase, setPhase] = useState<Phase>('idle')
  const [frame, setFrame] = useState<Frame | null>(null)
  const [rect, setRect] = useState<Rect | null>(null)
  const [crop, setCrop] = useState<Crop | null>(null)
  const [question, setQuestion] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [listening, setListening] = useState(false)

  const [meta, setMeta] = useState<{ title: string; mode: Mode; think: string }>({ title: '', mode: 'annotate', think: '' })
  const [steps, setSteps] = useState<Step[]>([])
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speakOn, setSpeakOn] = useState(true)
  const [saved, setSaved] = useState<string | null>(null)
  const [fallback, setFallback] = useState<string | null>(null)
  const [demo, setDemo] = useState<{ image: string; size: { width: number; height: number } } | null>(null)
  const [isPublic, setIsPublic] = useState(false) // sharing a screenshot is opt-in

  const fileInput = useRef<HTMLInputElement>(null)
  const abort = useRef<AbortController | null>(null)

  const reset = useCallback(() => {
    abort.current?.abort()
    setPhase('idle')
    setFrame(null)
    setRect(null)
    setCrop(null)
    setSteps([])
    setMeta({ title: '', mode: 'annotate', think: '' })
    setError(null)
    setSaved(null)
    setFallback(null)
    setDemo(null)
    setIndex(0)
  }, [])

  const share = async (): Promise<void> => {
    setError(null)
    setBusy('Waiting for you to pick a screen…')
    try {
      const shot = await captureScreen()
      if (shot) {
        setFrame(shot)
        setRect(null)
        setCrop(null)
        setPhase('frame')
      }
    } catch (err) {
      // Closing the picker is a choice, not a failure. A Mac that blocks screen recording says
      // "by system", and that one the person needs to see.
      if (err instanceof Error && err.name === 'NotAllowedError' && !/system/i.test(err.message)) return
      setError(err instanceof Error ? err.message : 'Screen capture failed.')
    } finally {
      setBusy(null)
    }
  }

  // The shortcut for "take a picture of my screen so I can box it". A web page only hears keys
  // while its own tab is in front.
  useEffect(() => {
    if (!canShareScreen()) return
    const onKey = (e: KeyboardEvent): void => {
      const mod = ON_MAC ? e.metaKey : e.ctrlKey
      if (!mod || e.altKey || e.shiftKey || e.repeat || e.key.toLowerCase() !== 'b') return
      e.preventDefault()
      if (phase !== 'asking' && !busy) void share()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const upload = async (file: File | undefined): Promise<void> => {
    if (!file) return
    try {
      const shot = await frameFromFile(file)
      setFrame(shot)
      setRect(null)
      setCrop(null)
      setPhase('frame')
      setError(null)
    } catch {
      setError('That file could not be read as an image.')
    }
  }

  const choose = async (r: Rect): Promise<void> => {
    if (!frame) return
    setRect(r)
    try {
      const cut = await cropFrame(frame, r)
      setCrop(cut)
      setPhase('ready')
    } catch {
      setError('Could not cut that selection out of the screen.')
    }
  }

  const listen = (): void => {
    const r = recognizer()
    if (!r) {
      setError('This browser has no speech input. Type the question instead.')
      return
    }
    r.onresult = (e) => {
      const said = Array.from(e.results)
        .map((res) => res[0]?.transcript ?? '')
        .join(' ')
        .trim()
      if (said) setQuestion(said)
    }
    r.onerror = () => setListening(false)
    r.onend = () => setListening(false)
    setListening(true)
    try {
      r.start()
    } catch {
      setListening(false)
    }
  }

  const ask = async (asked = question): Promise<void> => {
    if (!frame || !crop) return
    setPhase('asking')
    setError(null)
    setSteps([])
    setSaved(null)
    setDemo(null)
    setFallback(null)
    setIndex(0)
    setPlaying(false)
    const size = { width: crop.width, height: crop.height }
    const collected: Step[] = []
    let grew = false
    const controller = new AbortController()
    abort.current = controller
    try {
      await askLesson(
        {
          question: asked.trim() || 'What is this? Explain it to me.',
          crop: crop.image,
          screen: frame.image,
          cropSize: size,
          screenSize: { width: frame.width, height: frame.height }
        },
        {
          signal: controller.signal,
          onMeta: (m) => {
            const next = toMeta(m)
            setMeta({ title: next.title, mode: next.mode, think: next.think })
          },
          onStep: (raw) => {
            const step = toStep(raw, collected.length, size)
            if (!step) return
            collected.push(step)
            grew = true
            setSteps([...collected])
            setIndex(collected.length - 1)
          }
        }
      )
      if (!grew) throw new Error('The tutor sent nothing this time. Try a bigger box.')
      setPhase('done')
      setIndex(0)
      setPlaying(true)
    } catch (err) {
      if (controller.signal.aborted) return
      const why = err instanceof Error ? err.message : 'The tutor could not be reached.'
      if (collected.length > 0) {
        setPhase('done')
        setError(why)
      } else {
        playFallback(why)
      }
    } finally {
      abort.current = null
    }
  }

  /** Turns a technical failure into a line a stranger can read on a projector. */
  const friendly = (raw: string): string => {
    if (/sign in/i.test(raw)) return 'sign in to ask the live tutor'
    if (/unauthenticated|api_gateway_api_key|401|no output generated/i.test(raw)) return 'the live tutor is not connected yet'
    if (/failed to fetch|network|load failed/i.test(raw)) return 'the network dropped the question'
    if (/rate limit|429|quota/i.test(raw)) return 'the tutor is busy'
    return 'the live tutor did not answer this one'
  }

  /** The closest example lesson, for when the part is over before the model answers. */
  const playFallback = (why: string): void => {
    const aspect = crop ? crop.width / crop.height : 1.6
    const sample = pickSample(question, aspect)
    const size = sample.mode === 'annotate' && sample.image ? { width: 1280, height: 800 } : { width: 1000, height: 560 }
    const built = sample.steps.map((s, i) => toStep({ ...s, id: `s${i + 1}` }, i, size)).filter((s): s is Step => s !== null)
    setMeta({ title: sample.title, mode: sample.mode, think: sample.think })
    setSteps(built)
    setIndex(0)
    setPhase('done')
    setPlaying(true)
    setError(null)
    setFallback(friendly(why))
    setDemo(sample.image ? { image: sample.image, size } : null)
  }

  const save = async (): Promise<void> => {
    setBusy('Saving…')
    try {
      const thumb = crop ? await thumbnail(crop.image) : null
      const record = await saveLesson({
        title: meta.title || question || 'Lesson',
        question: question.trim() || 'What is this?',
        mode: meta.mode,
        steps,
        image: crop?.image ?? null,
        thumb,
        isPublic
      })
      setSaved(record.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the lesson.')
    } finally {
      setBusy(null)
    }
  }

  useEffect(() => () => abort.current?.abort(), [])

  /** A click on a part of a drawing or model asks about that part. */
  const askPart = (name: string): void => {
    const next = `What is ${name}, and what does it do here?`
    setQuestion(next)
    void ask(next)
  }

  const lesson: StageLesson | null =
    steps.length > 0
      ? {
          title: meta.title || 'Lesson',
          mode: meta.mode,
          think: meta.think,
          steps,
          image: demo?.image ?? crop?.image ?? null,
          imageSize: demo?.size ?? (crop ? { width: crop.width, height: crop.height } : { width: 1280, height: 800 })
        }
      : null

  if ((phase === 'asking' || phase === 'done') && lesson) {
    return (
      <div className="studio">
        <div className="studio-head">
          <h2>{meta.title || 'Your lesson'}</h2>
          <span className="pill">{MODE_LABEL[meta.mode]}</span>
          <button className="ghost" onClick={reset}>
            New question
          </button>
        </div>
        <AskPart.Provider value={crop && phase === 'done' ? askPart : null}>
        <LessonStage
          lesson={lesson}
          index={index}
          onIndex={setIndex}
          playing={playing}
          onPlaying={setPlaying}
          speakOn={speakOn}
          onSpeakOn={setSpeakOn}
          live={phase === 'asking'}
          note={
            phase === 'done' ? (
              <div className="savebar">
                {fallback && (
                  <span className="example-note">
                    Recorded example — {fallback}
                    {question.trim() ? ` Nothing matched "${question.trim()}" live.` : ''}{' '}
                    <button className="link" onClick={() => setPhase('ready')}>
                      Try again
                    </button>
                  </span>
                )}
                <label className="toggle">
                  <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} />
                  Show in the public gallery
                </label>
                {fallback ? null : saved ? (
                  <span className="ok">
                    Saved. <a href={`#/l/${saved}`}>Open it</a> · <a href="#/">See the gallery</a>
                  </span>
                ) : (
                  <button className="primary" onClick={() => void save()} disabled={busy !== null}>
                    {busy ?? (isCloud && !signedIn ? 'Save to my lessons' : 'Save this lesson')}
                  </button>
                )}
                {isCloud && !signedIn && !saved && (
                  <button className="ghost" onClick={onAskSignIn}>
                    Sign in to keep it
                  </button>
                )}
                {!isCloud && <span className="muted">Local demo: lessons are kept in this browser.</span>}
              </div>
            ) : null
          }
        />
        </AskPart.Provider>
        {error && (
          <div className="banner warn">
            {error}{' '}
            <button className="link" onClick={() => playFallback(error ?? 'the live tutor is off')}>
              Watch the closest example
            </button>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="studio">
      <ol className="steps-head">
        <li className={phase === 'idle' || phase === 'frame' ? 'on' : ''}>
          <b>1</b> Share your screen
        </li>
        <li className={rect ? 'on' : ''}>
          <b>2</b> Box the thing
        </li>
        <li className={phase === 'ready' || phase === 'asking' ? 'on' : ''}>
          <b>3</b> Ask
        </li>
      </ol>

      {phase === 'idle' && (
        <div className="capture-start">
          <button className="primary xl" onClick={() => void share()}>
            {canShareScreen() ? 'Share a screen, window or tab' : 'Upload a screenshot'}
          </button>
          <p className="muted">
            {canShareScreen()
              ? `Or press ${SHORTCUT}. Nothing is recorded: one frame is grabbed, and the studio stops reading the screen straight away.`
              : 'This browser cannot share a screen. Upload a screenshot and the rest works the same.'}
          </p>
          <div className="row">
            <button className="ghost" onClick={() => fileInput.current?.click()}>
              Upload a screenshot instead
            </button>
          </div>
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => void upload(e.target.files?.[0] ?? undefined)}
          />
          {busy && <p className="muted">{busy}</p>}
          {error && <div className="banner warn">{error}</div>}
        </div>
      )}

      {phase !== 'idle' && frame && (
        <div className="split">
          <div className="frame-panel">
            <SelectableFrame frame={frame} rect={rect} onPick={(r) => void choose(r)} locked={phase === 'asking'} />
            <p className="muted small">
              {phase === 'frame'
                ? 'Drag a box around the thing you are stuck on. Any app, any tab.'
                : 'That is your selection. Ask below, or drag a new box.'}
              {canShareScreen() && ` ${SHORTCUT} takes a new picture of your screen.`}
            </p>
          </div>
          <div className="ask-panel">
            {crop && (
              <div className="crop-card">
                <img src={crop.image} alt="The selection" />
                <span className="muted small">
                  {crop.width}×{crop.height}px selected
                </span>
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void ask()
              }}
            >
              <label className="field-label" htmlFor="q">
                What do you want to know?
              </label>
              <div className="ask-row">
                <input
                  id="q"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="What is this?"
                  autoComplete="off"
                />
                <button type="button" className={listening ? 'icon mic live' : 'icon mic'} onClick={listen} title="Ask out loud">
                  🎙
                </button>
              </div>
              <div className="chips">
                {SUGGESTIONS.map((s) => (
                  <button type="button" key={s} className="chip" onClick={() => setQuestion(s)}>
                    {s}
                  </button>
                ))}
              </div>
              <button className="primary xl" type="submit" disabled={!crop || phase === 'asking'}>
                {phase === 'asking' ? 'Teaching…' : 'Teach me'}
              </button>
              <p className="muted small">
                Asking sends your selection and the whole captured screen to the AI model. Close anything private first.
              </p>
              {!crop && <p className="muted small">Box something first.</p>}
            </form>
            {error && (
              <div className="banner warn">
                {error} <button className="link" onClick={() => playFallback(error)}>Watch the closest example</button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

/** The frame with a drag-to-select overlay, in image pixels. */
function SelectableFrame({
  frame,
  rect,
  onPick,
  locked
}: {
  frame: Frame
  rect: Rect | null
  onPick: (r: Rect) => void
  locked: boolean
}): React.JSX.Element {
  const img = useRef<HTMLImageElement>(null)
  const [drag, setDrag] = useState<{ a: { x: number; y: number }; b: { x: number; y: number } } | null>(null)

  const toFrame = (e: React.PointerEvent): { x: number; y: number } => {
    const el = img.current
    if (!el) return { x: 0, y: 0 }
    const box = el.getBoundingClientRect()
    return {
      x: Math.min(frame.width, Math.max(0, ((e.clientX - box.left) / box.width) * frame.width)),
      y: Math.min(frame.height, Math.max(0, ((e.clientY - box.top) / box.height) * frame.height))
    }
  }

  const box = drag ? dragRect(drag.a, drag.b) : rect
  const sel = box && drag ? dragRect(drag.a, drag.b) : box

  return (
    <div
      className={locked ? 'frame pickable locked' : 'frame pickable'}
      onPointerDown={(e) => {
        if (locked || e.button !== 0) return
        // Without this the browser may start selecting or dragging the page, which cancels the box.
        e.preventDefault()
        window.getSelection()?.removeAllRanges()
        e.currentTarget.setPointerCapture(e.pointerId)
        const p = toFrame(e)
        setDrag({ a: p, b: p })
      }}
      onPointerMove={(e) => {
        if (!drag) return
        setDrag({ a: drag.a, b: toFrame(e) })
      }}
      onPointerUp={() => {
        if (!drag) return
        const r = dragToRect(drag.a, drag.b)
        setDrag(null)
        if (r) onPick(r)
      }}
      // The browser can take a drag over (a touch gesture, a system dialog): drop it cleanly.
      onPointerCancel={() => setDrag(null)}
      onDragStart={(e) => e.preventDefault()}
    >
      <img ref={img} src={frame.image} alt="Your screen" draggable={false} />
      {rect && <div className="dim" style={boxStyle(rect, frame)} />}
      {sel && <div className="sel-box" style={boxStyle(sel, frame)} />}
    </div>
  )
}

function dragRect(a: { x: number; y: number }, b: { x: number; y: number }): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) }
}

function boxStyle(r: Rect, frame: Frame): React.CSSProperties {
  return {
    left: `${(r.x / frame.width) * 100}%`,
    top: `${(r.y / frame.height) * 100}%`,
    width: `${(r.width / frame.width) * 100}%`,
    height: `${(r.height / frame.height) * 100}%`
  }
}
