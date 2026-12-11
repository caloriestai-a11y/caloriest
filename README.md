# Caloriest AI

A responsive nutrition tracker with localized onboarding, a calorie and macro dashboard, meal history, a budget-aware weekly meal plan, BMI and step tools, and optional Gemini food-image analysis.

## Run locally

1. Install Node.js 20+.
2. Run `npm install`.
3. Copy `.env.example` to `.env`. Add `GEMINI_API_KEY` to enable AI image analysis and set `ADMIN_TOKEN` to a strong, private value before exposing the admin view.
4. Run `npm run dev` and open the Vite URL shown in the terminal.

The API reads `.env` when it starts. Restart the API process after changing environment values. Keep `.env` private and never commit API keys or admin tokens.

Local development persists accounts in `server/data.json`. On Netlify and Vercel, the API runs as serverless functions, so the app requires Supabase for durable user profiles, meal history, and login sessions. Create a Supabase project, run [`supabase/schema.sql`](./supabase/schema.sql) in its SQL Editor, and add `SUPABASE_URL` plus the Supabase `service_role` key as server-side environment variables in the hosting dashboard. Never use a `VITE_` prefix for the service-role key and never expose it to the browser. If the app is deployed on both providers, configure both deployments to use the same Supabase project.

The Netlify and Vercel API routes are included in this repository. Netlify uses `netlify.toml`; Vercel uses `api/[...path].js` and `vercel.json`. After setting environment variables, trigger a new deploy. Production login intentionally returns an error until the Supabase schema and both required variables are configured.

Passwords are stored as salted scrypt hashes. Supabase service-role access is restricted to the server functions; row-level security is enabled and no public table policies are created. Existing accounts in a local `server/data.json` file are not copied automatically to Supabase.

The API key is only read by the server and is never sent to the browser. Without a Gemini key, users can still add foods manually. Gemini estimates are informational and should not replace professional medical or nutrition advice.

The default Gemini model is `gemini-3-flash-preview`. Set `GEMINI_MODEL` in Render or another hosting provider to override it with another supported Gemini model. The manual food form can use the name and exact gram weight to request a text-based nutrition estimate.

## Admin

Open `/admin` and enter the `ADMIN_TOKEN` configured on the server. The user/activity list is only available when that secret has been set.

For a single-process production deployment such as Render, use `npm install && npm run build` as the build command and `npm start` as the start command. Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in the host's server-side environment and run `supabase/schema.sql` once in Supabase. Add `GEMINI_API_KEY` there to enable image analysis; without it, scanning returns a configuration error. Camera capture requires HTTPS and browser camera permission. Photo-based nutrition is an estimate, not an exact measurement: weigh the portion and check package labels or a recipe for better accuracy.

## APK

Set `APK_RELEASE_URL` in the server environment to configure the APK download action. If unset, the button explains that a release link has not been configured.
