WATT-CH updated web app
Included files
- index.html — WATT-CH authentication and page structure (registration is user-only; no fake Google sign-in button).
- styles.css — responsive navy/blue interface based on the supplied PDF reference.
- app.js — Supabase authentication, reports, verification uploads, SOS, admin views, and OS/Story views.
- config.js — Supabase browser configuration. Keep your existing project URL and anon/publishable key here.
- schema.sql — database setup plus policies that prevent users from changing their own role or verification approval.
Important setup
1. In config.js, retain your existing Supabase Project URL (the root URL, ending in .supabase.co, not /rest/v1/) and anon/publishable key. Never put a service-role or secret key in browser code or GitHub.
2. In Supabase Dashboard, open Authentication → Providers → Email and turn Confirm email OFF for this class/demo deployment. This is a Supabase project setting; JavaScript cannot disable it. Email/password authentication remains enabled. When confirmation is off, signup should return an active session and the app can sign the user in immediately.
3. Run the updated schema.sql in Supabase SQL Editor. If the original schema is already installed, rerun the file so the updated policies and profile-protection trigger are applied.
4. Admin accounts are not offered on the registration form. Create an Auth user through the Supabase Dashboard, then assign profiles.role = 'admin' through the Supabase SQL Editor/dashboard as the system administrator. Do not allow public users to edit role or verified.
5. Add your exact GitHub Pages URL under Authentication → URL Configuration → Redirect URLs.
6. Upload the files to the same GitHub repository/root and keep index.html at the repository root.
Notes
- Turning off email confirmation removes the Gmail confirmation step, not password authentication.
- Users still have to complete the WATT-CH account verification process. Admin approval remains a separate action.
- Verification images are uploaded to the private verification-files bucket. Keep the bucket private.
- The PDF contains UI mockups; sample service percentages and the OS scheduler display remain illustrative, not live utility telemetry.
