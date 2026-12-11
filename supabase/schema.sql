-- Prism — Supabase schema.
-- Paste this whole file into the SQL editor of a new Supabase project (or run it with the CLI).
-- It creates the lessons table, row-level security for it, and the private `lessons` storage bucket.
-- Safe to run again: on an existing project it switches a public bucket to private.

create table if not exists public.lessons (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete cascade,
  title text not null,
  question text not null,
  mode text not null,
  -- The validated lesson steps, exactly as the browser drew them.
  steps jsonb not null default '[]'::jsonb,
  image_url text,
  thumb_url text,
  is_public boolean not null default true,
  created_at timestamptz not null default now()
);

-- Which visual the lesson uses. Replaced on every run, so older projects gain the newer ones.
alter table public.lessons drop constraint if exists lessons_mode_check;
alter table public.lessons add constraint lessons_mode_check
  check (mode in ('annotate', 'whiteboard', 'sketch', 'diagram', 'graph', 'scene3d', 'molecule'));

create index if not exists lessons_public_recent on public.lessons (is_public, created_at desc);
create index if not exists lessons_by_owner on public.lessons (user_id, created_at desc);

alter table public.lessons enable row level security;

-- Anyone (including anonymous visitors) may read a lesson that was shared;
-- signed-in users additionally see their own private ones.
drop policy if exists "lessons are readable when public or mine" on public.lessons;
create policy "lessons are readable when public or mine"
  on public.lessons for select
  using (is_public or auth.uid() = user_id);

drop policy if exists "you insert your own lessons" on public.lessons;
create policy "you insert your own lessons"
  on public.lessons for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "you update your own lessons" on public.lessons;
create policy "you update your own lessons"
  on public.lessons for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "you delete your own lessons" on public.lessons;
create policy "you delete your own lessons"
  on public.lessons for delete
  to authenticated
  using (auth.uid() = user_id);

-- Storage: one private bucket, one folder per user. The app reads images through short-lived
-- signed URLs, which the select policy below only grants to the owner, or to anyone for an image
-- that its owner has put on a public lesson.
insert into storage.buckets (id, name, public)
values ('lessons', 'lessons', false)
on conflict (id) do update set public = false;

drop policy if exists "lesson images are readable by anyone" on storage.objects;
drop policy if exists "lesson images are readable when public or mine" on storage.objects;
create policy "lesson images are readable when public or mine"
  on storage.objects for select
  using (
    bucket_id = 'lessons'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or exists (
        select 1
        from public.lessons l
        where l.is_public
          -- only the folder's owner can publish what is in it
          and l.user_id::text = (storage.foldername(objects.name))[1]
          -- a stored path, or the full public URL that older rows hold
          and (
            right(l.image_url, length(objects.name)) = objects.name
            or right(l.thumb_url, length(objects.name)) = objects.name
          )
      )
    )
  );

drop policy if exists "you upload into your own folder" on storage.objects;
create policy "you upload into your own folder"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'lessons' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "you replace files in your own folder" on storage.objects;
create policy "you replace files in your own folder"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'lessons' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "you delete files in your own folder" on storage.objects;
create policy "you delete files in your own folder"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'lessons' and (storage.foldername(name))[1] = auth.uid()::text);
