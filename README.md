# WATT-CH — Supabase + GitHub Pages

This project keeps the supplied WATT-CH interface and separates it into:
- `index.html` — page structure
- `styles.css` — the original styling and visual theme
- `app.js` — application behavior and Supabase integration
- `config.js` — Supabase project URL and anon public key
- `supabase/schema.sql` — database, access policies, and private verification-file storage

## 1. Create and configure Supabase

1. Create a free project at https://supabase.com/.
2. Open **SQL Editor** in the Supabase dashboard.
3. Run the complete `supabase/schema.sql` file.
4. Open **Project Settings → API** (or **Data API**) and copy the Project URL and anon/public key.
5. Paste them into `config.js`. Use only the anon/public key in the browser. **Never use a `service_role` or secret key in GitHub.**
6. In **Authentication → URL Configuration**, add your GitHub Pages URL to the allowed redirect/site URLs, for example `https://YOUR_GITHUB_USERNAME.github.io/YOUR_REPOSITORY/`.
7. For a class demo, you may turn off email confirmation in **Authentication → Providers → Email**. For real use, keep email confirmation enabled and configure SMTP.

## 2. Create an administrator

1. Register a normal account through the website.
2. In Supabase SQL Editor, run the admin promotion query at the bottom of `supabase/schema.sql`, replacing `YOUR_ADMIN_EMAIL` with your email.
3. Sign out and sign in again. The app reads the role from the protected `profiles` table.

Admin self-registration is deliberately blocked in the browser. Do not rely on a front-end role selector for security.

## 3. Test locally

Open the folder with VS Code and run it using the **Live Server** extension, or use any static local server. Do not open `index.html` as a `file://` URL because browser modules/services and auth redirects work best over HTTP/HTTPS.

## 4. Publish free with GitHub Pages

1. Create a GitHub repository (for example `watt-ch`).
2. Upload all files and the `supabase` folder to the repository root. Keep `index.html` at the root.
3. Open **Settings → Pages** in the repository.
4. Under **Build and deployment**, choose **Deploy from a branch**, select `main` and `/ (root)`, then Save.
5. Wait for GitHub Pages to publish. Your site URL will look like `https://YOUR_GITHUB_USERNAME.github.io/watt-ch/`.
6. Add that exact URL to Supabase Authentication URL Configuration.

GitHub Pages hosts only the front end. Supabase provides authentication, database storage, and private image storage.

## Important security / prototype notes

- RLS policies are enabled for profiles, reports, and verification images.
- The verification bucket is private and limited to image files up to 5 MB.
- The front end stores only the uploaded file path in the profile; the file itself is stored in Supabase Storage.
- Users submit their verification details for administrator review. A user cannot mark their own profile verified or grant themselves admin access. For this starter version, an administrator approves an account by updating `profiles.verified` to `true` in Supabase after reviewing the submission. It does **not** perform biometric matching, OCR, or automated identity validation.
- Never collect real IDs/selfies from the public until you have a privacy notice, retention/deletion policy, access controls, and appropriate consent.
- Report and utility-status figures in the supplied interface include illustrative/sample values; they are not live utility telemetry.
- Google sign-in is not configured.
