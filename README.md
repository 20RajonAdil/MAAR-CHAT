# MAAR Chat
Created and Developed by Md Adil Rajon.

## Setup (milestone 1)
1. Create a Supabase project. In Authentication → Providers, enable **Anonymous sign-ins**. Run `supabase/migrations/0001_init.sql` then `0002_chat.sql` in the SQL editor.
2. `supabase functions deploy verify-access-code`
3. `cp .env.example .env` and fill in the URL and anon key.
4. `npm install && npm run dev`

The access code is stored hashed in `app_settings` (initially 6676). Never put the service-role key in frontend code.
