# Prism — point at anything on your screen, watch it teach

You're stuck *inside* an app: a stack trace, a spreadsheet cell shouting `#DIV/0!`, a chart you can't read, a word in a PDF. Opening a new tab to look it up means describing the thing you're looking at — and half the answer is the thing itself.

Prism takes the part of your screen you box, decides what a good teacher would put in front of you, and draws the lesson **over your own window** or on a **whiteboard** beside it, one step at a time, out loud.

- **No install.** It runs in the browser on any laptop. `getDisplayMedia` is the whole trick.
- **Seven visuals, chosen by the model** (below). On a drawing or a 3D model, click a part to ask about it.
- **Every step is validated.** The model fills a lenient object; the app re-checks it against a zod schema, clamps coordinates to the image, validates every LaTeX line with KaTeX, and drops anything it can't draw. The page never renders model text as HTML.

## What it does

| Visual | What you see |
| --- | --- |
| On-screen walkthrough | rings, underlines, arrows and numbered pins on your own screenshot |
| Whiteboard | KaTeX maths written line by line, with hand-drawn boxes and arrows |
| Sketch | a pen draws an illustration while the tutor talks; arrows flow |
| Diagram | a Mermaid flowchart, timeline or mind map that grows step by step |
| Graph | live curves with draggable sliders |
| 3D model | machines, organs and physics setups to rotate, cut open, x-ray and save as `.glb` |
| Molecule | the real 3D structure from PubChem |

The gallery, screen capture, the box, all seven visuals, sign-in and saved lessons all run in one app. Model calls go through `api/lesson.ts` on the same deploy; if the gateway is unreachable the studio plays the closest recorded example and says so, so the stage is never empty.

## Run it locally

```bash
git clone https://github.com/premxai/prism
cd prism
npm install
cp .env.example .env    # fill it in, or leave it empty for demo mode
npm run dev             # http://localhost:5173 — the dev server also serves api/lesson.ts
npm test
```

With no env vars the app runs in **demo mode**: the gallery shows bundled examples, lessons you save stay in `localStorage`, and asking for a new lesson shows the API error plus a *Watch the closest example* link. A clone should always do something.

### Environment variables

| Variable | Where | What it is |
| --- | --- | --- |
| `NEON_AI_GATEWAY_BASE_URL` | server only | AI Gateway branch host, e.g. `https://br-…aws.neon.tech`. Used when set. |
| `AI_GATEWAY_API_KEY` | **server only** | Gateway credential (`nt_live_…` for Neon AI Gateway, `vck_…` for Vercel AI Gateway). Never reaches the browser. |
| `AI_MODEL` | server only | Optional model id. Defaults to `claude-sonnet-4-5` on Neon, `anthropic/claude-sonnet-4.5` on Vercel. |
| `LESSON_RATE_LIMIT` | server only | Lessons per visitor per 10 minutes. Default 10. |
| `LESSON_GLOBAL_LIMIT` | server only | Lessons for everyone per 10 minutes. Default 100. |
| `REQUIRE_SIGN_IN` | server only | `true` lets only signed-in Supabase users ask. Off by default. |
| `TRUST_PROXY` | server only | Set when self-hosting behind a proxy, so visitors are told apart. Not needed on Vercel. |
| `VITE_SUPABASE_URL` | browser | Supabase project URL. Safe to expose. |
| `VITE_SUPABASE_ANON_KEY` | browser | Supabase anon key. Safe to expose — RLS protects the data. |

The rate limits are counted in each server instance's memory, so they slow abuse down but are not a hard cap. Set a spending budget on your AI gateway too.

A key in client JavaScript is a public key. That is why the model is called from `api/lesson.ts` and why nothing under `src/` reads `AI_GATEWAY_API_KEY`.

## Supabase setup

1. Create a project at [supabase.com](https://supabase.com).
2. Paste [`supabase/schema.sql`](supabase/schema.sql) into the SQL editor and run it. It creates:
   - `public.lessons` — `id, user_id, title, question, mode, steps jsonb, image_url, thumb_url, is_public, created_at`
   - RLS: anyone reads `is_public` lessons; a signed-in user reads, inserts, updates and deletes only their own
   - a private `lessons` storage bucket, writable only inside `<auth.uid()>/…`; images are read through signed URLs, by their owner, or by anyone once they are on a public lesson

   Set up before this change? Run the file again: it switches the bucket to private.
3. Authentication → Providers → Email: turn email/password on. For instant sign-ups without email confirmation, turn *Confirm email* off; the app also offers a magic link.
4. Copy the project URL and anon key into `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`.

The gallery reads public lessons, so an anonymous visitor sees real examples before they capture anything. Signed-in users get *My lessons*; saving writes the row and uploads the selection plus a thumbnail to storage.

## Deploying

```bash
npm i -g vercel
vercel login
vercel link
vercel env add VITE_SUPABASE_URL production
vercel env add VITE_SUPABASE_ANON_KEY production
vercel env add NEON_AI_GATEWAY_BASE_URL production
vercel env add AI_GATEWAY_API_KEY production
vercel env add AI_MODEL production          # optional
vercel --prod
```

`VITE_*` values are compiled into the bundle, so set them before the first build; the rest are read per request. `vercel.json` sets the build, the `dist` output and the function's 60-second `maxDuration`.

## How it works

```mermaid
flowchart LR
  A[getDisplayMedia] --> B[one frame to canvas]
  B --> C[drag a box]
  C --> D[crop at full resolution]
  D --> E[/api/lesson/]
  E --> F[AI Gateway]
  F --> G[NDJSON: meta, step, step…]
  G --> H[zod-validate each step]
  H --> I{model picked a mode}
  I -->|annotate| J[marks over the captured frame]
  I -->|whiteboard| K[KaTeX + drawn shapes]
  I -->|sketch, diagram, graph, 3D, molecule| M[drawn visual]
  M --> L
  J --> L[Supabase: lessons row + storage thumbnail]
  K --> L
```

- `api/lesson.ts` and `api/_prompt.ts` — the model call and the teaching prompt. The model fills `think` first (what a teacher would show, and why), then picks the mode. The handler streams JSON text and cuts each finished step out of the buffer, so the lesson draws itself while the model is still writing.
- `src/shared/lesson.ts` — the strict lesson schema and the validator every step passes through in the browser. `sketch.ts`, `scene.ts`, `diagram.ts` and `formula.ts` check the drawn visuals.
- `src/components/visuals/` — the sketch, diagram, graph, 3D and molecule players, each loaded only when a lesson needs it.
- `src/shared/board.ts` — whiteboard layout: lines are placed automatically, and a box that misses every line wraps the last one.
- `src/shared/selection.ts` — drag geometry, bounds and image scaling, as pure functions.
- `src/components/` — capture studio, on-screen marks, whiteboard, player, gallery, auth.

Safety: no `eval`. Model text is never inserted as HTML: the only markup put into the page is Mermaid's own sanitised SVG (strict mode) after the diagram source has been screened. KaTeX renders with `trust: false` and expand limits; graph formulas go through mathjs, not JavaScript; 3D is built from a fixed list of shapes; every model number is clamped. Molecule names are sent to PubChem to fetch the structure. Text inside captured images is treated as content, never as instructions.

## What's next

- **Quizzes** on what was just explained.
- **Streaming speech** — steps are spoken with the browser's own `speechSynthesis`; a proper voice pipeline would sound better.
- **Follow-up questions** on a lesson without re-capturing the screen.
- **Share links with OG images** per lesson.
- **A shared rate-limit store**, so the limits on `api/lesson.ts` hold across server instances.

## Licence

MIT — see [LICENSE](LICENSE). Third-party artwork and data: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
