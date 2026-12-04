# Folio: an AI reading companion

Folio is an Android ebook reader with an AI companion built into the page. It
does three things:

- **Reads your own EPUBs.** Import a file and read it.
- **Has a Store.** Browse more than 1,500 free public-domain classics from
  [Standard Ebooks](https://standardebooks.org).
- **Explains what you're reading.** Select a passage to get an explanation,
  summary or definitions, or picture the scene. You can also chat about the
  book, and the answers never spoil what's ahead.

Built with **Expo / React Native** on the phone and **Node + Express + Prisma**
on the server.

<p align="center">
  <img src="docs/screenshots/home.jpg"        width="24%" alt="Library" />
  <img src="docs/screenshots/store.jpg"       width="24%" alt="Store" />
  <img src="docs/screenshots/book-detail.jpg" width="24%" alt="Book page" />
  <img src="docs/screenshots/chat.jpg"        width="24%" alt="AI chat" />
</p>
<p align="center">
  <img src="docs/screenshots/chats.jpg"   width="24%" alt="AI chat: pick a book" />
  <img src="docs/screenshots/profile.jpg" width="24%" alt="Profile" />
</p>

> **Download:** the latest APK is on the [Releases](../../releases) page.
> Android only for now.

---

## Features

### Reading
- EPUB 2/3 reader using epub.js in a WebView, with chapters, in-book search
  and highlights.
- Appearance: light, sepia and dark themes, plus adjustable text size.
- Selecting text opens a toolbar with **Highlight · Ask AI · Imagine · Copy**.
  The page stays put while you drag the selection handles.
- Your reading position is saved with an EPUB CFI and synced to the server, so
  you continue where you left off on any device.

### AI companion
- **Ask AI** on a selection: *Explain*, *Summarize* or *Define*. Powered by
  Gemini; answers are cached in Redis.
- **Imagine** turns a passage into a scene description and an illustration.
  It uses Cloudflare Workers AI (FLUX) and falls back to a Hugging Face Space
  if that fails.
- **AI Chat**: a conversation about each book, with suggested questions.
  Answers are limited to how far you have read.

### Library and Store
- **Library**
  - Continue Reading card, a library carousel ("See all" switches to a grid)
    and custom shelves.
  - Filters: *Reading / To Read / Finished*.
- **Store**
  - 1,543 Standard Ebooks titles, scraped with cheerio and refreshed when stale.
  - Search as you type, accent-insensitive.
  - Filter sheet: sort, price and genre.
- **Download manager**
  - Live progress, speed and ETA; cancel any download.
  - At most two downloads at once; the rest wait in a queue.
  - Downloads keep going when you leave the page.
- **Paid books** (Razorpay, test mode), handled like Kindle and Play Books:
  - *Remove download* frees space; *Remove from library* hides the book.
  - Purchases are never lost. Get any book again from **Profile › Purchases**.

### Sync across devices
- Sign in with Clerk (Google or email). Your library, progress, highlights,
  shelves and chats follow your account.
- **Imported EPUBs** are backed up to Supabase Storage. Another phone
  downloads the file the first time you open the book there.
- **Store books** remember their Standard Ebooks link, so another phone
  re-downloads them straight from the source.

---

## Architecture

```
┌──────────────────── Android app (Expo SDK 54, RN 0.81) ─────────────────────┐
│  Library · Store · Book page · Reader (epub.js WebView) · AI Chat · Profile │
│  TanStack Query (server state) · Zustand (reader / UI / download manager)   │
│  EPUB files on device (expo-file-system) · metadata in AsyncStorage         │
└──────────────────────────────┬──────────────────────────────────────────────┘
                               │ HTTPS + Clerk session token
┌──────────────────────────────▼──────────────────────────────────────────────┐
│                Node 20 · Express · Prisma  (Render, Docker)                 │
│  /users /books /shelves /highlights /chats /ai /storage /store              │
└───────┬──────────────┬───────────────┬───────────────┬───────────────┬──────┘
        │              │               │               │               │
  Supabase Postgres  Supabase      Upstash Redis   Gemini, CF AI,   Razorpay
  (Prisma)           Storage       (AI cache,      HF Space         (orders,
                     (EPUB copies)  lists)         (AI, images)     verify)
```

| Layer | Tech |
|---|---|
| App | Expo SDK 54, React Native 0.81, React Navigation, TanStack Query 5, Zustand, NativeWind |
| Reader | epub.js + JSZip, bundled into a WebView (works offline, no CDN) |
| Auth | Clerk (`@clerk/clerk-expo`, `@clerk/express`), Google SSO |
| API | Express 4, Prisma 5, helmet, rate limiting |
| Data | Supabase Postgres + Storage, Upstash Redis |
| AI | Google Gemini (`@google/genai`), Cloudflare Workers AI, Hugging Face |
| Payments | Razorpay (server-side orders + signature verification) |
| Build / deploy | EAS Build (APK / AAB), Render (Docker) |

---

## Project structure

```
folio-app/
├── docker-compose.yml           # local backend + Redis
├── docs/screenshots/
├── frontend/                    # Expo app
│   ├── App.jsx                  # providers, Clerk, fonts
│   ├── eas.json                 # build profiles (preview = APK)
│   └── src/
│       ├── screens/             # Home, Store, StoreBookDetail, Reader,
│       │                        # ChatHub, Chat, Profile, Onboarding, Login
│       ├── components/ui.jsx    # design system: Sheet, PressableScale, ...
│       ├── hooks/               # useBooks, useStore, useAI, useChat, ...
│       ├── services/            # api.js (axios), downloads.js (manager)
│       ├── stores/              # Zustand: reader + UI state
│       ├── utils/               # bookStore (files), epubReaderHtml
│       ├── vendor/              # bundled epub.js + JSZip
│       └── dev/preview.js       # web UI preview with sample data
└── backend/                     # API (also deployed from folio-backend)
    ├── prisma/                  # schema + migrations
    └── src/
        ├── routes/              # users, books, shelves, highlights,
        │                        # chats, ai, storage, store
        ├── controllers/         # aiController (Gemini + image providers)
        ├── services/            # catalogSeeder (Standard Ebooks scraper)
        ├── middleware/auth.js   # Clerk → user (auto-created on first call)
        └── config/              # prisma, redis, supabase, storage
```

---

## API overview

All routes are under `/api` and need a Clerk session, except the public Store
catalog routes and `/health`.

| Area | Routes |
|---|---|
| Users | `POST /users/sync` · `GET /users/me` |
| Books | `GET/POST /books` · `DELETE /books/:id` · `GET/POST /books/:id/progress` · `GET/POST/DELETE /books/:id/highlights` · `GET/POST /books/:id/summaries` · `POST /books/:id/recap` |
| Shelves | `GET/POST /shelves` · `PATCH/DELETE /shelves/:id` · `POST /shelves/:id/add-book` · `DELETE /shelves/:id/remove-book` |
| Highlights | `GET /highlights` · `GET /highlights/count` |
| Chats | `GET/POST /chats` · `GET/POST /chats/:id/messages` · `DELETE /chats/:id` |
| AI | `POST /ai/query` (explain / summarize / define) · `POST /ai/imagine` |
| Storage | `POST /storage/upload/:bookId` · `GET /storage/download-url/:bookId` |
| Store | `GET /store/featured` · `GET /store/books` · `GET /store/books/:slug` · `GET /store/subjects` · `GET /store/catalog/status` · `POST /store/purchase/create-order` · `POST /store/purchase/verify` · `GET /store/purchases` |

---

## Running it locally

### Backend (Docker)

```bash
cp backend/.env.example backend/.env    # fill in the keys
docker compose up -d --build            # API on :3001, Redis on :6380
curl localhost:3001/health
```

Migrations run automatically when the container starts (`prisma migrate deploy`).

**Without Docker:**

```bash
cd backend && npm install && npm run db:migrate && npm run dev
```

### App

```bash
cd frontend
cp .env.example .env                    # EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY
npm install
npx expo start                          # needs a dev build (not Expo Go)
```

In development the app talks to `http://<your-LAN-IP>:3001/api`. Set the IP in
`src/services/api.js`. Release builds use the Render URL.

**UI preview without a phone:** run `npx expo start --web` and open
`http://localhost:8081/?preview=1`. Every signed-in screen renders with
sample data, with no account or backend needed. The screenshots above were
taken this way.

### Building an APK

```bash
cd frontend
eas build --platform android --profile preview      # installable APK
eas build --platform android --profile production   # Play Store bundle
```

---

## Deployment

- **Backend:** Render web service built from the `backend/` Dockerfile.
  - Set the env vars from `backend/.env.example` in Render.
  - Storage needs `SUPABASE_SECRET_KEY`. If it's missing, the server logs a
    warning at startup.
- **Database:** Supabase Postgres; schema changes ship as Prisma migrations.
- **Cache:** Upstash Redis. Every Redis call has a timeout, so a Redis outage
  slows the API down but never breaks it.

---

## Credits

- Books and cover art: [Standard Ebooks](https://standardebooks.org), free and
  in the public domain.
- EPUB rendering: [epub.js](https://github.com/futurepress/epub.js).
