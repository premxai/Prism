/**
 * Supabase: auth, the `lessons` table and the `lessons` storage bucket. Everything here is
 * optional at runtime — with no env vars the app runs in local demo mode (see store.ts), so a
 * fresh clone or a preview without secrets still works.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const supabase: SupabaseClient | null = url && key ? createClient(url, key) : null

/** True when a Supabase project is configured (auth + shared gallery + saved lessons). */
export const isCloud = supabase !== null

export const STORAGE_BUCKET = 'lessons'
