import { useCallback, useEffect, useState } from 'react'
import { AuthDialog } from './components/Auth'
import { Gallery } from './components/Gallery'
import { HeroDemo } from './components/HeroDemo'
import { EXAMPLE_RECORDS } from './lib/store'
import { LessonPage } from './components/LessonPage'
import { Studio } from './components/Studio'
import { isCloud, supabase } from './lib/supabase'
import { listGallery, listMine, type LessonRecord } from './lib/store'
import { MODES, type Mode } from './shared/lesson'
import { MODE_ICON, MODE_LABEL } from './shared/modes'

const REPO = 'https://github.com/premxai/prism'

const FORMAT_BLURB: Record<Mode, string> = {
  annotate: 'Rings, underlines and numbered pins on the exact thing on your screen.',
  whiteboard: 'Working written line by line in real maths, with boxes and arrows.',
  sketch: 'A pen draws the scene while the tutor talks, and things move.',
  diagram: 'Flowcharts, timelines and mind maps that grow one decision at a time.',
  graph: 'Live curves with sliders you can drag.',
  scene3d: 'Machines, organs and physics setups you can turn, cut open and click.',
  molecule: 'The real structure from PubChem, in 3D.'
}

function useHashRoute(): string {
  const [hash, setHash] = useState(() => window.location.hash.replace(/^#/, '') || '/')
  useEffect(() => {
    const onHash = (): void => {
      setHash(window.location.hash.replace(/^#/, '') || '/')
      window.scrollTo({ top: 0 })
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  return hash
}

export default function App(): React.JSX.Element {
  const route = useHashRoute()
  const [email, setEmail] = useState<string | null>(null)
  const [authOpen, setAuthOpen] = useState(false)
  const [gallery, setGallery] = useState<LessonRecord[]>([])
  const [mine, setMine] = useState<LessonRecord[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!supabase) return
    const client = supabase
    void client.auth.getSession().then(({ data }) => setEmail(data.session?.user.email ?? null))
    const { data } = client.auth.onAuthStateChange((_event, session) => {
      setEmail(session?.user.email ?? null)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      setGallery(await listGallery())
      setMine(email ? await listMine() : [])
    } finally {
      setLoading(false)
    }
  }, [email])

  useEffect(() => {
    void refresh()
  }, [refresh])

  useEffect(() => {
    // A lesson saved in the studio should be in the gallery the moment you go back to it.
    void refresh()
  }, [route, refresh])

  const signOut = async (): Promise<void> => {
    await supabase?.auth.signOut()
    setEmail(null)
    await refresh()
  }

  let page: React.ReactNode
  if (route.startsWith('/l/')) page = <LessonPage id={route.slice(3)} />
  else if (route === '/studio') page = <Studio signedIn={email !== null} onAskSignIn={() => setAuthOpen(true)} />
  else if (route === '/mine')
    page = (
      <section className="wrap">
        <h2>My lessons</h2>
        {!isCloud ? (
          <p className="muted">Without Supabase, lessons you save stay in this browser. Configure the project to sync them.</p>
        ) : !email ? (
          <p className="muted">
            <button className="link" onClick={() => setAuthOpen(true)}>
              Sign in
            </button>{' '}
            to keep lessons in your account.
          </p>
        ) : null}
        {mine.length === 0 ? (
          <p className="muted">
            Nothing saved yet. <a href="#/studio">Teach me something</a>.
          </p>
        ) : (
          <Gallery records={mine} loading={false} />
        )}
      </section>
    )
  else page = <Home gallery={gallery} loading={loading} />

  return (
    <>
      <header className="top">
        <a className="brand" href="#/">
          <span className="mark">◉</span> Prism
        </a>
        <nav>
          <a href="#/">Examples</a>
          {isCloud && <a href="#/mine">My lessons</a>}
          <a className="cta" href="#/studio">
            Try it
          </a>
          {isCloud &&
            (email ? (
              <button className="ghost" onClick={() => void signOut()} title={email}>
                Sign out
              </button>
            ) : (
              <button className="ghost" onClick={() => setAuthOpen(true)}>
                Sign in
              </button>
            ))}
        </nav>
      </header>
      <main>{page}</main>
      <footer className="bottom">
        <span>
          Built for Supabase Builder Day · MIT · <a href={REPO}>source on GitHub</a>
        </span>
        <span className="muted small">One frame is captured, not a recording. When you ask, that whole frame and your boxed selection are sent to the AI model.</span>
      </footer>
      {authOpen && <AuthDialog onClose={() => setAuthOpen(false)} />}
    </>
  )
}

function Home({ gallery, loading }: { gallery: LessonRecord[]; loading: boolean }): React.JSX.Element {
  return (
    <>
      <section className="hero wrap">
        <div className="hero-copy">
        <p className="kicker">A tutor that lives on your screen</p>
        <h1>
          Stuck inside an app?
          <br />
          <em>Point at it</em> and watch it teach.
        </h1>
        <p className="lede">
          You cannot look something up when it is already on your screen — the thing you are stuck on is the screen. Prism
          takes the part you box, thinks about what a teacher would draw, and draws it <b>on your own window</b> or on a
          whiteboard beside it, one step at a time, out loud.
        </p>
        <div className="row">
          <a className="primary xl" href="#/studio">
            Share a screen and ask
          </a>
          <a className="ghost xl" href="#examples">
            See real lessons
          </a>
        </div>
        <p className="muted small">No install. Chrome, Edge or Safari on a laptop. Nothing is recorded: one frame is grabbed.</p>
        </div>
        <HeroDemo />
      </section>

      <section className="how wrap">
        <ol>
          <li>
            <b>1</b>
            <h3>Share a window</h3>
            <p>The browser's own picker. Any app, tab or slide deck.</p>
          </li>
          <li>
            <b>2</b>
            <h3>Box the thing</h3>
            <p>Drag around the line of code, the error, the chart, the word.</p>
          </li>
          <li>
            <b>3</b>
            <h3>Ask, then watch</h3>
            <p>“What is this?” — and the lesson is drawn step by step over it.</p>
          </li>
        </ol>
      </section>

      <section className="wrap" id="examples">
        <div className="section-head">
          <h2>{gallery.length > 0 ? 'Lessons people just made' : 'What a lesson looks like'}</h2>
          <span className="muted small">
            {gallery.length > 0
              ? 'Every one of these started as a box on a real screen.'
              : 'No shared lessons yet — these are ours, made the same way.'}
          </span>
        </div>
        <Gallery records={gallery.length > 0 ? gallery : EXAMPLE_RECORDS} loading={loading} />
      </section>

      <section className="under hood wrap">
        <h2>Seven ways to show it, chosen like a teacher</h2>
        <div className="formats">
          {MODES.map((mode) => (
            <div key={mode}>
              <span className="format-icon" aria-hidden="true">
                {MODE_ICON[mode]}
              </span>
              <h3>{MODE_LABEL[mode]}</h3>
              <p>{FORMAT_BLURB[mode]}</p>
            </div>
          ))}
        </div>
        <p className="muted small">
          The model picks the visual from what you boxed and asked; the browser checks every step before drawing it, so a bad
          step is dropped instead of breaking the page.
        </p>
      </section>
    </>
  )
}
