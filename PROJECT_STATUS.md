# YSRCP Healthcare – Project Status

All hospitals, doctors and patients are fictional.

## Done
1. Interactive 3D body model and scroll-driven body-region selector, front and back (10 regions including thighs, feet and back of legs; the mannequin turns to show its back)
2. Body-part flow: learn / services / doctors / diagnostics / book
3. 16 departments mapped to body regions; search across departments, doctors, hospitals
4. Booking flow with server-checked slots (no double-booking), reschedule and cancel
5. SMS one-time-code sign-in with signed session cookie; demo code for local use
6. Profile (name, email, date of birth, gender, blood group, height, weight, BMI)
7. Per-user vitals, reports and prescriptions saved in the database
8. AI health suggestions via the Anthropic API with a built-in fallback; never diagnoses
9. Hospitals and doctors stored in the database (seeded on first run)
10. Admin area at /admin: stats, bookings, doctors, hospitals, patients
11. Hero message and "Our Care" overview
12. Brand renamed to YSRCP; existing design unchanged
13. Automated tests (20): data and API, including admin and rescheduling
14. Docker, Render blueprint, .env.example, README

## Needs your accounts only to go live
- Twilio credentials for real SMS (local demo code works without)
- Anthropic API key for AI-written suggestions
- A host (Render or Docker) with SESSION_SECRET and ADMIN_PASSWORD set
