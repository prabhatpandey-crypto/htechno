# htechno
A full-stack Node.js + SQLite web application for managing club inventory, project workspaces, resources, supplier purchases, equipment borrowing, maintenance logs, tasks, activities, community Q&A, and role-based user permissions.

## Quick Start

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment variables (optional for local dev, required for production):**
   Copy `.env.example` to `.env` or set in your environment:
   - `SESSION_SECRET` — long random string for signing session cookies
   - `OPENAI_API_KEY` — optional API key to enable AI responses in the Technoclub Assistant
   - `OPENAI_MODEL` — defaults to `gpt-4o-mini`

3. **Start the server:**
   ```bash
   npm start
   ```
   Open `http://localhost:3000` in your browser.

4. **Default Admin Login:**
   - **Username:** `admin`
   - **Password:** `admin123` *(change immediately in Settings after signing in)*
