# The Library — notes for Claude

A self-hosted 3D book catalogue, ported from a claude.ai artifact ("The Library",
https://claude.ai/artifact/NsYfLvqGYRQQYrBnMD3Xqo). Vite + TypeScript frontend, Express 5 + `node:sqlite` backend,
two-account sign-in, shipped as a Docker image on GHCR (`ghcr.io/senahmet/the-library`), deployed with `compose.yaml`.

## Commands

- `npm run dev`: API (:3001, `node --watch`) and Vite (:5173, proxies `/api`)
- `npm test`: `node:test` end-to-end suite in `test/`; starts a real server on a random port with a temp data dir
- `npm run typecheck`, `npm run build` (`tsc --noEmit && vite build`)
- `npm run passwd -- <name>`: create an account or change its password, in `./data`
- `docker build -t the-library:test .`. To try the image, copy `compose.yaml` to a scratch folder with a `.env` that sets
  `LIBRARY_IMAGE=the-library:test` and `LIBRARY_PORT=<free port>`, then `docker compose -p libtest up -d`.

Run `npx tsc --noEmit` and `npm test` before committing.

## How it fits together

- **No build step for the server.** Node 22.18+ strips TypeScript types, so `server/*.ts` runs directly.
  - That means erasable syntax only: no `enum`, no `namespace`, no parameter properties. `tsconfig` enforces this with `erasableSyntaxOnly`.
  - Imports keep their `.ts` extensions.
  - Always run with `--disable-warning=ExperimentalWarning`, which `node:sqlite` needs.
- **three.js is pinned to 0.149.0**, matching `@types/three`. The scene code uses r128-era APIs (`outputEncoding`, `sRGBEncoding`, legacy lights), so don't upgrade casually.
- **`shared/schema.ts`** is the single data model (`Book`, `Article`, `Category`; a book's shelf is `categoryId`).
  - Browser and server both validate with it. Change it once and both sides follow.
- **Saving (`src/persist.ts`)** keeps a JSON snapshot of every record and posts only the changes to `POST /api/changes`.
  - The server applies each batch in one transaction (`server/db.ts`).
  - It rejects the whole batch if a book would point to a missing shelf.
  - If the server is unreachable, the browser keeps the library in localStorage.
- **Auth (`server/auth.ts`):**
  - At most `MAX_USERS = 2` accounts. Passwords are hashed with scrypt.
  - Sessions are random tokens, stored sha256-hashed in `sessions`, and travel in an HttpOnly, SameSite=Lax cookie `library_session`.
  - Accounts can be created or changed only from the CLI (`server/passwd.ts`, the `library-passwd` command in the image), never from the web.
  - Changing a password deletes that user's sessions.
  - `requireAuth` guards all of `/api` except health, login, logout and me. It also rejects non-JSON writes (CSRF guard).
  - Sign-in is throttled to 10 failures per IP per 15 minutes, in memory.
- **The frontend** (`src/main.ts` boot) calls `GET /api/me` first. On 401 it shows the sign-in form on the intro plate (`#login`).
  - A 401 later in a session reloads the page (`src/api.ts`).
- **ISBN lookup** uses Open Library (`server/isbn.ts`), falling back to Google Books when `GOOGLE_BOOKS_API_KEY` is set
  (also for a missing cover/description). `npm run dev` reads `.env`. Covers are cached to `data/covers/<isbn>.jpg` and served from `/api/covers/` behind auth.
  - The User-Agent carries no personal contact details. Keep it that way.
- **i18n:** every UI string goes through `t('English text')`. Add the Turkish version to `src/tr.ts`. Static HTML uses `data-t`.

## Deployment

- `Dockerfile`: multi-stage on `node:22-alpine`. The runtime holds only `server/`, `shared/`, `dist/` and production `node_modules`.
  - `docker/entrypoint.sh` chowns `/data` and drops to the `node` user with `su-exec`. `tini` is PID 1.
  - `library-passwd` (`docker/library-passwd.sh`) also runs as `node`, so SQLite files are never root-owned.
- `compose.yaml` maps the host folder `${LIBRARY_DATA:-./data}` to `/data`. All knobs are env vars with defaults; see `.env.example` and the README table.
- `.github/workflows/docker.yml` builds amd64+arm64 and pushes to GHCR on `main` and `v*` tags.
- **Live deployment:** apps VM (192.168.1.60, ssh host `docker-claude`, or `apps-ts` via Tailscale; use `sudo docker`).
  - Stack folder: `/root/www/library` (`compose.yaml` = this repo's `compose.traefik.yaml`). Data is in `./data` there.
  - Traefik network `proxy`, entrypoint `web`, host `library.ahmdev.com`.
  - Public path: Cloudflare tunnel → infra VM Traefik (catch-all) → apps VM Traefik → container.
  - Watchtower (label-enabled) redeploys when CI pushes a new `:latest`. So a push to `main` deploys.
- Production static serving: `/assets/*` immutable for 1 year, `index.html` no-cache.

## Conventions

- The user deploys on their own server with `docker compose`. Keep `compose.yaml` usable as a single downloaded file.
- Don't commit `data/`, `.env` or `dist/`.
