# MAAR Chat
Created and Developed by Md Adil Rajon.

## Setup (milestone 1)
1. Create a Supabase project. In Authentication → Providers, enable **Anonymous sign-ins**. Run `supabase/migrations/0001_init.sql` then `0002_chat.sql` in the SQL editor.
2. `supabase functions deploy verify-access-code`
3. `cp .env.example .env` and fill in the URL and anon key.
4. `npm install && npm run dev`

The access code is stored hashed in `app_settings` (initially 6676). Never put the service-role key in frontend code.

## Accounts, usernames and admin (milestone 2)
1. In Supabase run `supabase/migrations/0006_accounts.sql` in the SQL editor.
2. Authentication → Providers → Email: turn **off** "Confirm email". Anonymous sign-ins can stay on for old guest accounts (they are asked to pick a username and password), or be turned off once everyone has secured their account.
3. Deploy the admin function: `supabase functions deploy admin-delete-user`.
4. Make yourself admin: `update profiles set is_admin = true where username = 'YOUR_USERNAME';`
5. Optional: set `VITE_AUTH_EMAIL_DOMAIN` if Supabase rejects the default placeholder address domain (`maarchat.app`). Nobody receives email there; it only gives each @username a login.

The app opens on the People list. Members sign in with username + password, and a bottom notice appears when an account is used on a new device. Admins see **Delete this user** on other members' profiles.
