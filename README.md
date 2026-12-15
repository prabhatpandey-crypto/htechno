# Technoclub Platform — Phase 1 foundation

This package is based on the current supplied Technoclub source files (server.js, database.js, app.js and style.css). It is a **development/test package**, not yet a production multi-club deployment.

## Included in this phase
- Current application features retained from the supplied source.
- Login form supports browser password managers, show/hide password, and an optional remembered username. It does not save the password in localStorage.
- Login and dashboard read the same `tc-theme` preference so dark mode remains consistent across page changes and refreshes.
- Dashboard includes the elements expected by the current app.js (AI shortcut, modal close/cancel and navigation restore area).
- Safer login session regeneration and production requirement for `SESSION_SECRET`.
- Additional dark-theme surface styling for forms, tables, dialogs, cards, and login.

## Run locally on Windows
1. Extract this folder to a **new test directory**, not over the current app.
2. Install Node.js 20 or newer.
3. Open PowerShell in the extracted folder and run:
   ```powershell
   npm install
   npm start
   ```
4. Open `http://localhost:3000`.
5. If this is a fresh database, the initial account is `admin` / `admin123`. Change it after signing in.

## Existing database safety
- `database.js` continues using `project_inventory.db` in the app folder.
- Do not copy the production database while the server is running.
- Keep a backup of `project_inventory.db` before testing against any existing data.
- Test this package against a copy of your database first; do not overwrite the original app folder.

## Before internet deployment / multi-club rollout
This phase is not yet ready for public internet hosting. Before going live, we still need to:
1. Implement tenant-aware clubs, memberships, and per-club administrator roles.
2. Scope every API read/write by the authenticated user's selected club and add tests that prove one club cannot read or alter another club's records.
3. Add a persistent session store (the default express-session MemoryStore is not suitable for production).
4. Configure managed/persistent database storage, automated backups, HTTPS, rate limiting, security headers, and production secrets.
5. Design and test a reversible migration from the existing SQLite data; no migration is performed by this phase.
6. Add automated integration tests for multiple simultaneous users and concurrent writes.

Do not expose this development build to the public internet until these items are completed and tested.
