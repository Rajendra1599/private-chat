# PrivChat — Private Face-Verified Ephemeral Messaging

A WhatsApp-inspired, invitation-only real-time messaging application with recipient face verification, 5-second disappearing UI messages, authorized owner archive, and optional consent-based live camera monitoring.

## Architecture

- **Frontend** (`frontend/`): React + TypeScript + Tailwind CSS + Framer Motion + Lucide Icons + MediaPipe `@mediapipe/tasks-vision` (browser-local face detection) + Socket.IO Client.
- **Backend** (`backend/`): Node.js + Express 5 + Socket.IO + Mongoose (MongoDB) + JWT + HTTP-only cookies + Multer (magic-byte validated uploads) + Helmet + Express Rate Limit + Zod.

### Roles & Privacy Model

1. **Owner (`/`)**:
   - Creates private chat sessions **without** face verification.
   - Generates single-use, cryptographically random invitation links (stored as SHA-256 hashes in MongoDB).
   - Monitors live verification & chat status, exchanges real-time text/images, ends chats, and accesses authorized message history, verification snapshots, and audit logs.
2. **Recipient (`/invite/:token`)**:
   - Opens the invitation link -> token validated -> grants camera permission -> local browser face detection + liveness continuity check -> explicit privacy & retention consent -> single snapshot uploaded securely -> **Start Chat**.
   - Optional consent-based **Cam Guard** during chat pauses messaging if multiple faces appear and closes the session if the condition persists.
3. **5-Second Disappearing Messages**:
   - Messages disappear from the active chat UI on both devices after 5 seconds (configurable via `MESSAGE_DISPLAY_DURATION_MS`).
   - Messages remain stored in MongoDB for the authorized owner's session archive.

## Local Development Setup

1. **Configure Environment Variables**:
   Copy `.env.example` to `.env` in the project root and set your MongoDB connection string and secrets:
   ```bash
   cp .env.example .env
   ```
   Fill in `MONGODB_URI`, `JWT_SECRET`, and `SESSION_SECRET`.

2. **Start Backend** (port `5000`):
   ```bash
   cd backend
   npm install
   npm run dev
   ```

3. **Start Frontend** (port `5173`):
   ```bash
   cd frontend
   npm install
   npm run dev
   ```

4. **Run End-to-End Integration Tests** (uses `mongodb-memory-server`):
   ```bash
   cd backend
   npm test
   ```

## Production HTTPS Deployment

1. **Build**:
   - Backend: `cd backend && npm run build` (outputs to `backend/dist/`)
   - Frontend: `cd frontend && npm run build` (outputs static bundle to `frontend/dist/`)
2. **Environment**:
   - Set `NODE_ENV=production`
   - Set `CLIENT_URL=https://your-domain.com`
   - Set strong 64-char random `JWT_SECRET` and `SESSION_SECRET`
   - Set `UPLOAD_STORAGE_PATH` to a persistent private volume outside the web root
3. **Reverse Proxy (Nginx / Caddy / Cloudflare)**:
   - Terminate TLS (HTTPS is required by browsers for `navigator.mediaDevices.getUserMedia` on non-localhost origins).
   - Proxy `/api/*` and `/socket.io/*` (with WebSocket `Upgrade` headers) to the Node.js backend (`PORT=5000`).
   - Serve `frontend/dist` with SPA fallback to `index.html`.
