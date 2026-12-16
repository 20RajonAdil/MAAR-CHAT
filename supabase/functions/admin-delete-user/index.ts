// Deno edge function. Deploy: supabase functions deploy admin-delete-user
// Only a member with profiles.is_admin = true can call it. Deletes the user from Supabase Auth,
// which also removes their profile; their messages, private chats and files are purged first.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' }
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } })
const chunks = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n))

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer /i, '')
  const { data: { user } } = await db.auth.getUser(token)
  if (!user) return json({ error: 'unauthorized' }, 401)
  const { data: caller } = await db.from('profiles').select('is_admin').eq('id', user.id).maybeSingle()
  if (!caller?.is_admin) return json({ error: 'forbidden' }, 403)

  const { user_id } = await req.json().catch(() => ({}))
  if (typeof user_id !== 'string' || !/^[0-9a-f-]{36}$/i.test(user_id)) return json({ error: 'bad request' }, 400)
  if (user_id === user.id) return json({ error: 'You cannot delete yourself.' }, 400)
  const { data: target } = await db.from('profiles').select('is_admin').eq('id', user_id).maybeSingle()
  if (target?.is_admin) return json({ error: 'You cannot delete another admin.' }, 400)

  // Collect file paths before the rows disappear.
  const paths: string[] = []
  const { data: mem } = await db.from('conversation_members').select('conversation_id').eq('user_id', user_id)
  const memIds = (mem ?? []).map(m => m.conversation_id)
  const { data: priv } = memIds.length ? await db.from('conversations').select('id').eq('kind', 'private').in('id', memIds) : { data: [] }
  const privIds = (priv ?? []).map(c => c.id)
  if (privIds.length) {
    const { data: a } = await db.from('attachments').select('path').in('conversation_id', privIds)
    paths.push(...(a ?? []).map(x => x.path))
  }
  const { data: msgs } = await db.from('messages').select('id').eq('sender_id', user_id).limit(20000)
  for (const ids of chunks((msgs ?? []).map(m => m.id), 200)) {
    const { data: a } = await db.from('attachments').select('path').in('message_id', ids)
    paths.push(...(a ?? []).map(x => x.path))
  }

  const purge = await db.rpc('admin_purge_user', { uid: user_id })
  if (purge.error) return json({ error: 'Could not clear this user\'s data: ' + purge.error.message }, 500)
  const del = await db.auth.admin.deleteUser(user_id)
  if (del.error) return json({ error: 'Could not delete the account: ' + del.error.message }, 500)

  // Best-effort file cleanup.
  for (const p of chunks(paths, 100)) await db.storage.from('attachments').remove(p)
  const { data: av } = await db.storage.from('avatars').list(user_id)
  if (av?.length) await db.storage.from('avatars').remove(av.map(f => `${user_id}/${f.name}`))

  return json({ ok: true })
})
