# Deployment and rollback

The demo environment has three parts. Each one deploys separately.

| Part | Host | Address | Deploys from |
| --- | --- | --- | --- |
| Frontend (Next.js) | Vercel project `data-governance-analyzer` | https://data-governance-analyzer.vercel.app | `main` on the fork, folder `frontend/` |
| API (FastAPI) | Render web service `data-governance-readiness-api` (free plan, Oregon) | https://data-governance-readiness-api.onrender.com | `main` on the fork, folder `backend/` (`render.yaml`) |
| Database and sign-in | Supabase project `data-governance-analyzer` | Supabase dashboard | migrations in `supabase/migrations/`, applied by hand |

The fork is `Breezy1214/data-governance-analyzer`. The team repository is `bsu-capstone/data-governance-analyzer-3-f26`.

## How a change reaches the demo

1. Open a pull request against `dev` in the team repository. CI (`.github/workflows/ci.yml`) runs lint, type checks, tests and a production build for the frontend, plus `ruff` and `pytest` for the backend. Merge once CI passes and the change has been reviewed.
2. If the change adds a migration, apply it to Supabase before step 3. See [Database migrations](#database-migrations).
3. Promote `dev` to the fork's `main`:

   ```bash
   git fetch team dev
   git switch main
   git merge --no-ff team/dev -m "Merge dev into main"
   git push fork main
   ```

   Here `team` is the team repository's remote and `fork` is the fork's remote.
4. The push starts two deploys. Vercel builds `frontend/` (`npm ci`, then `npm run build`) and Render builds `backend/` (`pip install .`). Render only switches traffic once `GET /health` succeeds.
5. Check that **both** deploys are on the commit you pushed. Vercel and Render are separate, so one can fail or be skipped while the other succeeds. Look at the commit in the Vercel project's Deployments list and in the Render service's Events list, or run:

   ```bash
   git rev-parse main
   curl -s https://data-governance-readiness-api.onrender.com/health
   ```

   If Vercel didn't start a build for the push, redeploy the latest `main` commit from the Vercel dashboard.
6. Run the smoke test below.

## Environment variables

Set these in each host's dashboard. Never commit them, and never give the app a Supabase service-role key. The `.env.example` files list the same names for local development.

### Frontend (Vercel, Production environment)

| Name | Required | Value |
| --- | --- | --- |
| `API_BASE_URL` | Yes | The Render address, `https://data-governance-readiness-api.onrender.com` |
| `SUPABASE_URL` | Yes | The Supabase project URL |
| `SUPABASE_PUBLISHABLE_KEY` | Yes | The Supabase publishable key (not the service-role key) |
| `DEMO_PROXY_SECRET` | Yes | A random value (`openssl rand -hex 32`), the same as the API's |
| `APP_ORIGIN` | No | Only needed behind a custom reverse proxy. `*.vercel.app` addresses work without it. |

All of these are read on the server only. None start with `NEXT_PUBLIC_`.

### API (Render)

| Name | Required | Value |
| --- | --- | --- |
| `APP_ENV` | Yes | `staging`. Anything other than `development`, `local` or `test` hides `/docs`. |
| `SUPABASE_URL` | Yes | The same Supabase project URL. The API checks sign-in tokens against its signing keys. |
| `DATABASE_URL` | Yes | The pooler connection string for the `register_api` role. Without it, saving and the register are switched off. |
| `DEMO_PROXY_SECRET` | Yes | The same value as the frontend's |
| `SUPABASE_JWT_AUDIENCE` | No | Defaults to `authenticated` |
| `APP_VERSION` | No | Shown at `/version` |
| `PYTHON_VERSION` | Yes | `3.12.7`, set in `render.yaml` |
| `DEMO_RATE_PER_CLIENT`, `DEMO_RATE_TOTAL` | No | Sample requests allowed per minute, per visitor and overall. Defaults are 30 and 600. |
| `SCORING_RATE_PER_USER`, `SCORING_RATE_TOTAL` | No | Signed-in scoring allowed per minute. Defaults are 30 and 600. |
| `MAX_REQUEST_BYTES` | No | Largest request body accepted. Defaults to 16384. |

### Supabase Auth

Follow "Sign-up and password reset" in the README: the Site URL, custom SMTP, both email templates, "Confirm email" turned on, and a minimum password length of 15.

## Database migrations

Supabase doesn't apply migrations on deploy. Someone applies each new file in `supabase/migrations/` to the project by hand, in filename order, before promoting code that needs it. Use the Supabase CLI (`supabase db push` against the linked project) or paste the file into the dashboard's SQL editor. Either way, it should end up in the project's migration history under the same version.

All six migrations in this repository are applied, through `20261127090000_portfolio_versions`. To check, compare the project's migration list (Database → Migrations, or `supabase migration list`) with `ls supabase/migrations`.

Before applying a new migration:

- Run `npm test` in `frontend/`. `review-database.test.ts` and `portfolio-database.test.ts` run every migration against embedded Postgres, as the restricted `register_api` role.
- Write migrations that only add things (new tables, columns, functions or grants), so the code that's already deployed keeps working before and after.
- `register_api`'s password is set outside migrations. Never put it in a migration file.

## Observability

- **API logs:** in the Render service's Logs tab. They're JSON lines with a timestamp, a level, an event, and derived fields such as rule IDs, score, level and a request ID. Error responses include the same `requestId`, so a failure someone reports can be matched to its log line. Request bodies and descriptions are never logged.
- **Frontend logs:** in the Vercel project's Logs tab. They cover the Next.js routes that pass requests on to the API.
- **Health:** `GET /health` returns `{"status":"ok","environment":"staging"}`, and `GET /version` returns the version. Render uses `/health` to decide whether a new deploy goes live.
- **Cold starts:** the free Render plan sleeps when idle. The first request after a quiet spell can take up to about a minute, and the frontend waits that long before showing "The assessment service is unavailable". Open the demo once a few minutes before presenting.

## Rollback

Roll back the part that broke. If the frontend and API need to be undone together, roll back the API first: the older frontend expects the older API.

### Frontend (Vercel)

1. In the Vercel project, open **Deployments**, find the last good production deployment, and choose **Instant Rollback**. You can also run `vercel rollback` from the CLI. Traffic switches within seconds, with no rebuild.
2. On the Hobby plan, Instant Rollback can only go back to the **immediately previous** production deployment. To go further back, redeploy an older commit, or revert the change on `main` and push.
3. After a rollback, new pushes to `main` don't take over production. When the fix is ready, promote that deployment, or run `vercel promote <deployment>`, so automatic production deploys start again.

### API (Render)

1. In the Render service, open **Deploys**, find the last good deploy, and choose **Rollback**, then **Rollback to this deploy**. Render reuses that deploy's build and environment variables, so nothing is rebuilt.
2. A rollback from the dashboard **turns off auto-deploy** for the service. Fix `main`, then turn auto-deploy back on in the service's Settings. Until then, pushes to `main` won't redeploy the API.
3. Render only keeps a limited number of recent builds. If the one you need is gone, revert on `main` and push.

### Database

Migrations aren't rolled back automatically, and the repository has no down-migrations. Since migrations only add things, older code keeps working against a newer schema. Rolling back the frontend or API is usually enough, and the migration can stay in place.

If a migration itself is wrong:

1. Stop and agree on the fix with the team before changing the shared project.
2. Write a new forward migration that corrects or removes the change. Test it with `npm test`, apply it, and commit it like any other migration.
3. Don't edit or delete a migration that has already been applied, and don't drop tables that hold saved assessments or review history.

## Smoke test after a deploy

Signed out, at `/demo`:

1. Open each sample. The clinic should score **High (86)**, the retailer **Medium (54)**, and the newsletter dashboard **Low (14)**.
2. On Recommendations, choose **Apply best plan**. The simulated score should be 32 for the clinic and 34 for the retailer. The dashboard has nothing to apply.
3. Choose **Download report (PDF)** and open the file.
4. Check the browser console for errors.

Signed in, it takes two confirmed accounts in the same workspace. Save an assessment with the first account, submit it for review, and approve it with the second account. Then download the signed-off report.

The automated version of the signed-out journey is `frontend/tests/journey.test.tsx`. It runs in CI with the rest of `npm test`.
