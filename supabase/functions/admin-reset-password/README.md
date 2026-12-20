Deployed to Supabase as `admin-reset-password` (JWT verified inside the function: caller must be an admin).
Generates a random 10-character temporary password for a non-admin user and returns it once. Passwords are never stored in readable form.
