# Reservas — private-lesson booking, zero cost, zero servers

A booking web app for my private lessons. A student opens a link, picks a duration, a day and a start time from my real free slots, and confirms. The app creates the event in my Google Calendar with a Google Meet link, invites the student by email, and notifies me. No more back-and-forth messages to agree on times.

**Live:** `https://dondarjl.github.io/reservas-clases/` (requires the private access code in the link, `?c=...`)

<p>
  <img src="docs/screenshot-desktop.png" alt="Time selection step on desktop (light mode)" width="520">
  <img src="docs/screenshot-mobile.png" alt="Day selection step on mobile (dark mode)" width="220">
</p>

<sub>Screenshots use sample data.</sub>

## Features

- 5-step booking flow: duration → day (monthly calendar) → start time → details → confirmation
- Durations from 60 to 180 minutes in 15-minute steps; only start times that fit the **whole** class are offered
- Availability computed from my weekly schedule minus anything busy in Google Calendar (classes, blocks, holidays), so Google Calendar is also my admin panel
- No overlapping bookings, even with simultaneous requests (script-level lock)
- Whole days can be blocked from Google Calendar: an all-day event whose title contains a keyword ("vacaciones", "no disponible"...) blocks those days, even though Google marks all-day events as *Free* by default; several calendars can be checked at once, and an unreadable calendar fails loudly instead of being ignored
- Google Meet link + email invitation to the student, and an email summary to me
- Self-service cancellation up to 24 h before the class through a signed link in the invitation (HMAC-SHA256, no database); the slot is freed immediately and both sides are notified
- Branded welcome screen (name, tagline, logo) editable in `src/brand.ts`
- Required student name, email and subject; optional comments
- Times shown in Spanish time (Europe/Madrid); responsive; light/dark mode with manual toggle; keyboard accessible; respects `prefers-reduced-motion`
- Next free slots shortcut, remembered student details, short-lived availability cache

## Architecture

```mermaid
flowchart LR
  S[Student browser<br/>React + TypeScript] -- GET availability / POST booking --> A[Google Apps Script<br/>web app, runs as me]
  A -- free/busy, create event + Meet --> C[(Google Calendar)]
  A -- summary email --> M[Gmail]
  C -- invitation --> S2[Student email]
  G[GitHub Pages<br/>static frontend] --> S
```

| Layer | Choice |
|---|---|
| Frontend | Vite + React + TypeScript, plain CSS, no UI library |
| Backend | Google Apps Script web app (`backend/Code.gs`), Calendar advanced service |
| Hosting | GitHub Pages, deployed by GitHub Actions on every push to `main` |
| Data store | None. Google Calendar is the single source of truth |

## How availability works

For a chosen duration, the backend walks the next 60 days, generates start times every 15 minutes inside the weekly schedule, and keeps a start only if `[start, start + duration]` fits inside the working range and overlaps no busy interval returned by the Calendar free/busy API. A booking made 16:00–17:30 therefore makes 17:30 the next available start. On confirmation the same check runs again inside `LockService.getScriptLock()`, so two simultaneous requests are processed one after the other and cannot double-book. Local times are parsed with `Utilities.parseDate` in `Europe/Madrid`, so DST changes are handled by the platform.

## Design decisions

My first version was Next.js + Google Calendar API with OAuth. It worked, but running it for real exposed three blockers, so I redesigned it:

| Problem | Consequence | Decision |
|---|---|---|
| OAuth app in "Testing" mode | Refresh token expires every 7 days | Run the backend as an Apps Script web app under my own account: no OAuth client, no tokens |
| Publishing the OAuth app | Requires a verified domain and privacy pages | Not needed anymore |
| Free hosting for a backend | Static-only hosts (GitHub Pages) can't run it; others have commercial-use terms | Static frontend + Apps Script backend |
| Concurrency | Calendar alone has no transactions | `LockService` around check-and-insert |

Also deliberate: no database and no admin panel for 3–4 students; Google Calendar already covers viewing, moving, cancelling and blocking time.

## Security notes

- The web app URL is visible in the static frontend and the access code travels in the shared link, so the code is a light barrier, not authentication.
- Accepted risk: anyone with the link could trigger invitations to arbitrary emails from my account. Apps Script quotas (100 recipients/day) cap the damage; an allow-list of student emails is the planned fix if usage grows.
- No secrets live in the repository: authorization is held by Google inside the script.
- Cancellation links are signed with an HMAC secret generated on first use and kept in Script Properties, so they cannot be forged or guessed. Anyone holding a link (for example a forwarded invitation) can cancel that one class, until 24 h before it.

## Setup

**Backend**
1. Create a project at [script.google.com](https://script.google.com), paste `backend/Code.gs`, and replace the manifest with `backend/appsscript.json`.
2. Set `CONFIG.code`, `CONFIG.calendars`, `CONFIG.blockKeywords`, `CONFIG.siteUrl` (your published web address), the schedule and durations at the top of `Code.gs`. The backend refuses to answer while the code is still the example value.
3. Run `autorizar` once, then *Deploy → New deployment → Web app* (execute as **me**, access **anyone**). Copy the `/exec` URL.
4. After code changes, publish a **new version** of the deployment.

**Frontend**
```bash
npm install
# put the /exec URL in src/config.ts and your name/texts in src/brand.ts
npm run dev        # http://localhost:5173/?c=YOUR_CODE
npm run build
```
Push to `main`; the workflow in `.github/workflows/deploy.yml` publishes to GitHub Pages (Settings → Pages → Source: GitHub Actions).

## Structure

```
backend/Code.gs            availability + booking + notification
backend/appsscript.json    manifest (time zone, Calendar service, web app access)
src/App.tsx                welcome screen + 5-step booking UI
src/brand.ts               name, tagline and welcome texts
src/api.ts, src/config.ts  API client and backend URL
src/index.css              styles (light/dark, reduced motion)
index.html, public/        page metadata, favicon, link-preview image
.github/workflows/         GitHub Pages deployment
MANUAL_ALUMNOS.md, img/    student guide (Spanish) and its screenshots
docs/                      README screenshots
PROJECT.md                 project context and progress log
```

## Roadmap

- Allow-list of student emails
- One-step rescheduling (today: cancel, then book again)
- Server-side validation of required fields (subject is enforced in the UI only)
- Unit tests for the availability logic (TypeScript backend via `clasp`)
- Optional v2: Next.js + database + custom domain if the number of students grows

## License

MIT, see [LICENSE](LICENSE).