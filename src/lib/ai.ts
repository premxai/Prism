/** The client half of the lesson call: POST two images and a question, read NDJSON back. */
import type { ImageSize } from '../shared/lesson'
import { supabase } from './supabase'

export interface AskInput {
  question: string
  crop: string
  screen: string
  cropSize: ImageSize
  screenSize: ImageSize
}

export interface AskHandlers {
  onMeta: (meta: Record<string, unknown>) => void
  onStep: (raw: unknown) => void
  signal?: AbortSignal
}

/** Streams a lesson. Returns the number of steps that arrived. */
export async function askLesson(input: AskInput, handlers: AskHandlers): Promise<number> {
  // Sent so the server can require sign-in (REQUIRE_SIGN_IN).
  const token = (await supabase?.auth.getSession())?.data.session?.access_token
  const res = await fetch('/api/lesson', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(input),
    signal: handlers.signal
  })
  if (!res.ok || !res.body) {
    const detail = await res.text().catch(() => '')
    if (res.status === 401) throw new Error('Sign in to ask the tutor.')
    throw new Error(res.status === 503 ? 'No AI key on the server' : `The tutor could not answer (${res.status}) ${detail.slice(0, 160)}`)
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let steps = 0
  let failure: string | null = null
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    for (const line of lines) {
      if (!line.trim()) continue
      let event: { type?: string; step?: unknown; message?: string; [k: string]: unknown }
      try {
        event = JSON.parse(line)
      } catch {
        continue
      }
      if (event.type === 'meta') handlers.onMeta(event)
      else if (event.type === 'step') {
        steps++
        handlers.onStep(event.step)
      } else if (event.type === 'error') failure = event.message ?? 'the model failed'
    }
  }
  if (steps === 0) throw new Error(failure ?? 'The tutor returned nothing. Try a bigger selection.')
  return steps
}
