// Uses Node's own test runner; Vite loads the TypeScript, so there is no extra dependency.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { after, test } from 'node:test'
import katex from 'katex'
import { fileURLToPath } from 'node:url'
import { createServer as createVite } from 'vite'

const vite = await createVite({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  envFile: false,
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error'
})
after(() => vite.close())

const lesson = await vite.ssrLoadModule('/src/shared/lesson.ts')
const { SAMPLES } = await vite.ssrLoadModule('/src/shared/samples.ts')
const { storagePath } = await vite.ssrLoadModule('/src/lib/store.ts')
const api = await vite.ssrLoadModule('/api/lesson.ts')
const { LESSON_PROMPT } = await vite.ssrLoadModule('/api/_prompt.ts')
const sketch = await vite.ssrLoadModule('/src/shared/sketch.ts')
const img = { width: 1280, height: 800 }

test('arrows and drawings are kept in both the pair and the flat form', () => {
  const arrow = { type: 'arrow', from: [1, 2], to: [3, 4] }
  const box = { type: 'board_draw', shape: 'box', from: [1, 2], to: [30, 40] }
  assert.deepEqual(lesson.toAction(arrow, img), arrow)
  assert.deepEqual(lesson.toAction({ type: 'arrow', x: 1, y: 2, x2: 3, y2: 4 }, img), arrow)
  assert.deepEqual(lesson.toAction(box, img), box)
  assert.deepEqual(lesson.toAction({ type: 'board_draw', shape: 'box', x: 1, y: 2, x2: 30, y2: 40 }, img), box)
  assert.equal(lesson.toAction({ type: 'arrow', from: [1, 2] }, img), null)
})

test('a saved step reloads unchanged', () => {
  const step = lesson.toStep(
    {
      say: 'hi',
      actions: [
        { type: 'arrow', from: [1, 2], to: [3, 4], label: 'here' },
        { type: 'board_draw', shape: 'line', from: [0, 0], to: [10, 10] },
        { type: 'board_write', text: 'a', x: 50, y: 20 }
      ]
    },
    0,
    img
  )
  assert.equal(step.actions.length, 3)
  assert.deepEqual(lesson.toStep(JSON.parse(JSON.stringify(step)), 0, img), step)
})

test('no bundled example loses an action, as written or after saving', () => {
  const count = (steps) => steps.reduce((n, s) => n + s.actions.length, 0)
  for (const sample of SAMPLES) {
    const parsed = lesson.parseLesson(sample, img)
    assert.equal(count(parsed.steps), count(sample.steps), sample.id)
    const reloaded = lesson.parseLesson(JSON.parse(JSON.stringify(parsed)), img)
    assert.deepEqual(reloaded.steps, parsed.steps, sample.id)
  }
})

test('there is an example for every visual', () => {
  assert.deepEqual([...new Set(SAMPLES.map((s) => s.mode))].sort(), [...lesson.MODES].sort())
})

test('unsafe diagram source and formulas are dropped, stored or fresh', () => {
  assert.equal(lesson.toAction({ type: 'mermaid', code: 'flowchart LR\n a --> b\n click a "javascript:alert(1)"' }, img), null)
  assert.equal(lesson.toAction({ type: 'plot', fns: [{ expr: 'import({})' }], domain: [-1, 1] }, img), null)
  // KaTeX does not reject \href under trust: false; it renders it without a link.
  assert.doesNotMatch(katex.renderToString('\\href{javascript:alert(1)}{x}', lesson.KATEX_OPTIONS), /href=/)
})

test('the prompt names only symbols and icons the sketch player can draw', () => {
  for (const name of [...sketch.SKETCH_SYMBOLS, ...sketch.DOODLE_NAMES]) assert.ok(LESSON_PROMPT.includes(name), name)
})

test('stored images resolve to bucket paths', () => {
  assert.equal(storagePath('user/id/thumb.jpg'), 'user/id/thumb.jpg')
  assert.equal(storagePath('https://x.supabase.co/storage/v1/object/public/lessons/user/id/thumb.jpg'), 'user/id/thumb.jpg')
  assert.equal(storagePath('data:image/jpeg;base64,AAAA'), null)
  assert.equal(storagePath('https://example.com/a.png'), null)
  assert.equal(storagePath(null), null)
})

test('the limiter blocks over the limit and recovers after the window', () => {
  assert.equal(api.takeToken('t', 2, 0), 0)
  assert.equal(api.takeToken('t', 2, 0), 0)
  assert.equal(api.takeToken('t', 2, 0), 600)
  assert.equal(api.takeToken('t', 2, 600_000), 0)
})

test('meta waits for the mode', () => {
  assert.equal(api.sniffMeta('{"title": "T", "think": "x", "mo'), null)
  assert.equal(api.sniffMeta('{"title": "T", "think": "x", "mode": "whiteboard",').mode, 'whiteboard')
  assert.equal(api.sniffMeta('{"title": "T"}', true).title, 'T')
})

test('the route answers 401 without a session and 429 over the limit', async (t) => {
  process.env.AI_GATEWAY_API_KEY = 'test-key'
  process.env.LESSON_RATE_LIMIT = '2'
  process.env.REQUIRE_SIGN_IN = 'true'
  const server = createServer((req, res) => void api.default(req, res))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const ask = () => fetch(`http://127.0.0.1:${server.address().port}/`, { method: 'POST', body: '{}' })

  assert.equal((await ask()).status, 401)
  delete process.env.REQUIRE_SIGN_IN
  assert.equal((await ask()).status, 400) // allowed through to body validation
  const limited = await ask()
  assert.equal(limited.status, 429)
  assert.ok(Number(limited.headers.get('retry-after')) > 0)
})
