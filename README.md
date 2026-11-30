# YSRCP Healthcare

Interactive 3D body selector, then care options, sign-in with a one-time code, booking saved in a database, a personal health space, and a staff admin page.
All hospitals, doctors and patients are fictional.

## Run locally
```
pnpm install
pnpm dev        # site on http://localhost:3000, API on :3001 (proxied)
pnpm test       # data and API tests
```
Needs Node 22.13 or newer (uses the built-in SQLite).

- **Patient sign-in:** any name and 10-digit number, with the demo code `123456` (or open `/login`).
- **Admin:** open `http://localhost:3000/admin`. Local password is `admin123` unless `ADMIN_PASSWORD` is set.
- **Database:** `data/sahilxyz.db` (SQLite). Delete the `data` folder to reset everything.

## What it does
- 3D body model with front and back regions (head, chest, abdomen, pelvis, thighs and knees, legs, feet and ankles, upper back, lower back, back of legs); the model turns to show its back for the back regions. Then learn / services / doctors / diagnostics / book for each region
- 16 departments, search across departments, doctors and hospitals
- Booking: hospital, doctor, date, time, confirmation. Slots are checked on the server so nobody can double-book
- My Health: appointments (reschedule, cancel, past visits), profile, vitals log, reports, prescriptions, AI suggestions (never diagnose)
- Admin: overview, all bookings (mark done, cancel, reopen), add/edit/deactivate doctors and hospitals, patient list
- Hospitals and doctors live in the database, so admin changes show on the site straight away

## Production
```
pnpm build
pnpm start      # serves the site and /api on :3000
```
Copy `.env.example` to `.env` (or set the same variables on your host):
- `SESSION_SECRET` long random string
- `ADMIN_PASSWORD` password for /admin
- `TWILIO_*` to text real one-time codes (leave `DEMO_OTP` empty then)
- `ANTHROPIC_API_KEY` for AI-written suggestions (otherwise built-in suggestions)

## Deploy
- **Docker:** `docker build -t ysrcp . && docker run -p 3000:3000 -v ysrcp-data:/data --env-file .env ysrcp`
- **Render:** push to GitHub, New, Blueprint, pick the repo (`render.yaml` included). The disk keeps the database between deploys.
