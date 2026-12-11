/**
 * Lessons: where they live and how they are listed.
 *
 * With Supabase configured, a lesson is a row in `public.lessons` plus two objects in the
 * private `lessons` storage bucket (the selection and its thumbnail), guarded by RLS so a
 * signed-in user writes only their own rows and reads everyone's public ones. Rows hold storage
 * paths; the images are read through short-lived signed URLs.
 *
 * Without Supabase the same calls fall back to localStorage plus the bundled examples, so the
 * app is fully usable with no backend at all (and the gallery is never empty).
 */
import { isCloud, STORAGE_BUCKET, supabase } from './supabase'
import { MODES, type Mode } from '../shared/lesson'
import { SAMPLES } from '../shared/samples'

export interface LessonRecord {
  id: string
  title: string
  question: string
  mode: Mode
  steps: unknown[]
  /** The selection (or null for a whiteboard-only lesson). */
  image: string | null
  thumb: string | null
  created_at: string
  /** True for the bundled examples and for lessons saved in this browser only. */
  demo: boolean
  mine: boolean
}

const LOCAL_KEY = 'vt-web:lessons:v1'

const toMode = (value: unknown): Mode => (MODES.includes(value as Mode) ? (value as Mode) : 'annotate')

function readLocal(): LessonRecord[] {
  try {
    const raw = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? '[]') as LessonRecord[]
    return Array.isArray(raw) ? raw.filter((r) => r && typeof r.id === 'string' && Array.isArray(r.steps)) : []
  } catch {
    return []
  }
}

function writeLocal(records: LessonRecord[]): void {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(records.slice(0, 9)))
  } catch {
    // storage full: keep the newest by dropping the oldest and trying once more
    try {
      localStorage.setItem(LOCAL_KEY, JSON.stringify(records.slice(0, 4)))
    } catch {
      /* give up quietly */
    }
  }
}

export const sampleRecords = (): LessonRecord[] =>
  SAMPLES.map((s) => ({
    id: s.id,
    title: s.title,
    question: s.question,
    mode: s.mode,
    steps: s.steps,
    image: s.image,
    thumb: s.image,
    created_at: new Date(2026, 11, 10).toISOString(),
    demo: true,
    mine: false
  }))

export const EXAMPLE_RECORDS = sampleRecords()

const SIGNED_URL_SECONDS = 60 * 60

/**
 * The bucket path behind a stored image value: a path as saved now, or the public URL that rows
 * saved before the bucket became private hold. Null for anything that is not in the bucket.
 */
export function storagePath(value: string | null): string | null {
  if (!value) return null
  const url = new RegExp(`/storage/v1/object/(?:public|sign)/${STORAGE_BUCKET}/([^?]+)`).exec(value)
  if (url) return decodeURIComponent(url[1] ?? '')
  return /^[a-z]+:/i.test(value) ? null : value
}

/** Swaps stored paths for signed URLs. An image the viewer may not read becomes null. */
async function signImages(records: LessonRecord[]): Promise<LessonRecord[]> {
  if (!supabase) return records
  const paths = [...new Set(records.flatMap((r) => [storagePath(r.image), storagePath(r.thumb)]))].filter(
    (p): p is string => p !== null
  )
  if (paths.length === 0) return records
  const { data } = await supabase.storage.from(STORAGE_BUCKET).createSignedUrls(paths, SIGNED_URL_SECONDS)
  const signed = new Map((data ?? []).map((d) => [d.path, d.error ? null : d.signedUrl]))
  const resolve = (value: string | null): string | null => {
    const path = storagePath(value)
    return path === null ? value : (signed.get(path) ?? null)
  }
  return records.map((r) => ({ ...r, image: resolve(r.image), thumb: resolve(r.thumb) }))
}

/** The gallery: recent public lessons, newest first (bundled examples when there are none). */
export async function listGallery(limit = 12): Promise<LessonRecord[]> {
  if (!isCloud || !supabase) return [...readLocal(), ...EXAMPLE_RECORDS].slice(0, limit)
  const { data, error } = await supabase
    .from('lessons')
    .select('id,title,question,mode,steps,image_url,thumb_url,created_at')
    .eq('is_public', true)
    .order('created_at', { ascending: false })
    .limit(limit)
  // A broken backend still shows something; an empty gallery is honest and stays empty.
  if (error || !data) return EXAMPLE_RECORDS.slice(0, limit)
  return signImages(data.map((r) => ({
    id: r.id as string,
    title: r.title as string,
    question: r.question as string,
    mode: toMode(r.mode),
    steps: (r.steps ?? []) as unknown[],
    image: (r.image_url as string) ?? null,
    thumb: (r.thumb_url as string) ?? (r.image_url as string) ?? null,
    created_at: r.created_at as string,
    demo: false,
    mine: false
  })))
}

/** One lesson by id: a bundled example, a local one, or a public row. */
export async function getLesson(id: string): Promise<LessonRecord | null> {
  const sample = EXAMPLE_RECORDS.find((s) => s.id === id)
  if (sample) return sample
  const local = readLocal().find((r) => r.id === id)
  if (local) return local
  if (!isCloud || !supabase) return null
  const { data } = await supabase
    .from('lessons')
    .select('id,title,question,mode,steps,image_url,thumb_url,created_at,user_id')
    .eq('id', id)
    .maybeSingle()
  if (!data) return null
  const { data: user } = await supabase.auth.getUser()
  const record: LessonRecord = {
    id: data.id as string,
    title: data.title as string,
    question: data.question as string,
    mode: toMode(data.mode),
    steps: (data.steps ?? []) as unknown[],
    image: (data.image_url as string) ?? null,
    thumb: (data.thumb_url as string) ?? null,
    created_at: data.created_at as string,
    demo: false,
    mine: user.user?.id === data.user_id
  }
  const [signedRecord] = await signImages([record])
  return signedRecord ?? record
}

export async function listMine(): Promise<LessonRecord[]> {
  if (!isCloud || !supabase) return readLocal()
  const { data: user } = await supabase.auth.getUser()
  if (!user.user) return []
  const { data } = await supabase
    .from('lessons')
    .select('id,title,question,mode,steps,image_url,thumb_url,created_at')
    .eq('user_id', user.user.id)
    .order('created_at', { ascending: false })
    .limit(30)
  return signImages((data ?? []).map((r) => ({
    id: r.id as string,
    title: r.title as string,
    question: r.question as string,
    mode: toMode(r.mode),
    steps: (r.steps ?? []) as unknown[],
    image: (r.image_url as string) ?? null,
    thumb: (r.thumb_url as string) ?? (r.image_url as string) ?? null,
    created_at: r.created_at as string,
    demo: false,
    mine: true
  })))
}

export interface SaveInput {
  title: string
  question: string
  mode: Mode
  steps: unknown[]
  image: string | null
  thumb: string | null
  isPublic: boolean
}

/** Saves a lesson. Returns the stored record (localStorage when there is no backend). */
export async function saveLesson(input: SaveInput): Promise<LessonRecord> {
  const base: LessonRecord = {
    id: crypto.randomUUID(),
    title: input.title,
    question: input.question,
    mode: input.mode,
    steps: input.steps,
    image: input.image,
    thumb: input.thumb ?? input.image,
    created_at: new Date().toISOString(),
    demo: false,
    mine: true
  }
  if (!isCloud || !supabase) {
    writeLocal([base, ...readLocal()])
    return { ...base, demo: true }
  }
  const client = supabase
  const { data: user, error: userError } = await client.auth.getUser()
  if (userError || !user.user) throw new Error('Sign in to save lessons.')
  const owner = user.user.id
  const upload = async (dataUrl: string, name: string): Promise<string | null> => {
    const blob = await (await fetch(dataUrl)).blob()
    const path = `${owner}/${base.id}/${name}.jpg`
    const { error } = await client.storage.from(STORAGE_BUCKET).upload(path, blob, {
      contentType: 'image/jpeg',
      upsert: true
    })
    if (!error) return path
    // Storage not set up: keep the lesson without an image rather than losing it.
    return null
  }
  const imagePath = input.image ? await upload(input.image, 'selection') : null
  const thumbPath = input.thumb ? await upload(input.thumb, 'thumb') : imagePath
  const { data, error } = await client
    .from('lessons')
    .insert({
      id: base.id, // the same id as the image folder
      user_id: owner,
      title: base.title,
      question: base.question,
      mode: base.mode,
      steps: base.steps,
      image_url: imagePath,
      thumb_url: thumbPath,
      is_public: input.isPublic
    })
    .select('id,created_at')
    .single()
  if (error) {
    // The schema has not been applied yet (or storage is off): keep the lesson locally rather
    // than losing the student's work, and say so.
    if (/PGRST205|does not exist|schema cache|Bucket not found|lessons_mode_check/i.test(error.message)) {
      writeLocal([{ ...base, demo: true, mine: true }, ...readLocal()])
      return { ...base, demo: true, mine: true, image: input.image, thumb: input.thumb ?? input.image }
    }
    throw new Error(error.message)
  }
  const [saved] = await signImages([
    { ...base, id: data.id as string, image: imagePath, thumb: thumbPath, created_at: data.created_at as string }
  ])
  return saved ?? base
}

export async function deleteLesson(id: string): Promise<void> {
  if (!isCloud || !supabase) {
    writeLocal(readLocal().filter((r) => r.id !== id))
    return
  }
  await supabase.from('lessons').delete().eq('id', id)
}
