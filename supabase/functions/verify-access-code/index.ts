// Deno edge function. Deploy: supabase functions deploy verify-access-code
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' }
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const { code } = await req.json().catch(() => ({ code: '' }))
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const { data } = await db.rpc('check_access_code', { candidate: String(code ?? '') })
  const ok = data === true
  // TODO milestone 2: add IP rate limiting and return a signed short-lived token for registration
  return new Response(JSON.stringify({ ok, token: ok ? crypto.randomUUID() : null }), { status: ok ? 200 : 401, headers: { ...cors, 'Content-Type': 'application/json' } })
})
