# The Library

A walnut-panelled 3D reading room (three.js) that keeps a catalogue of your books and articles.
Walk the corridor, take a book off its shelf, or sit at the laptop to edit the catalogue.
Two people can sign in; they share one library.

## Deploy with Docker Compose

On the server, in an empty folder:

```sh
curl -O https://raw.githubusercontent.com/senahmet/the-library/main/compose.yaml
docker compose up -d
docker compose exec library library-passwd <name>     # once per person, at most two; asks for a password
```

Open `http://<server>:3001`. The database and cached covers are written to `./data` next to `compose.yaml`.
Back up that folder to back up the library.

### Accounts

```sh
docker compose exec library library-passwd <name>            # create, or change the password (signs that person out)
docker compose exec library library-passwd --list            # who has an account
docker compose exec library library-passwd --delete <name>   # remove an account
```

Names are case-insensitive. Passwords need at least 8 characters. A third account is refused until one is removed.
Ten wrong passwords from one address lock sign-in for that address for 15 minutes.

### Settings

Put any of these in a `.env` file next to `compose.yaml` (see `.env.example`):

| Variable | Default | What it does |
| --- | --- | --- |
| `LIBRARY_IMAGE` | `ghcr.io/senahmet/the-library:latest` | Image to run; pin a version tag for predictable upgrades |
| `LIBRARY_BIND` | `0.0.0.0` | Host address to publish on; `127.0.0.1` when a reverse proxy on the same machine serves it |
| `LIBRARY_PORT` | `3001` | Host port |
| `LIBRARY_DATA` | `./data` | Host folder for `library.db` and covers |
| `TRUST_PROXY` | (off) | Express `trust proxy` value, e.g. `uniquelocal` behind Caddy/nginx/Traefik |
| `COOKIE_SECURE` | `auto` | `true` forces the HTTPS-only cookie flag; `auto` sets it when the request came over HTTPS |
| `SESSION_DAYS` | `30` | How long a sign-in lasts |
| `GOOGLE_BOOKS_API_KEY` | (none) | Google Books API key; when set, ISBN lookups fall back to Google Books if Open Library has no record (or no cover/description) |

Inside the container the app also reads `PORT` (3001), `HOST` (0.0.0.0) and `LIBRARY_DATA_DIR` (`/data`).

**Use HTTPS on anything but a home network.** Put a reverse proxy in front (Caddy is the shortest:
`library.example.com { reverse_proxy 127.0.0.1:3001 }`), then set `LIBRARY_BIND=127.0.0.1`, `TRUST_PROXY=uniquelocal`
and `COOKIE_SECURE=true`.

### Homelab (Traefik)

`compose.traefik.yaml` is the variant running on the apps VM in `/root/www/library`: no host port, joined to the external
`proxy` network with Traefik labels for `library.ahmdev.com` (entrypoint `web`; Cloudflare terminates HTTPS), and a
Watchtower label so new `:latest` images from CI are deployed automatically.

### Updating

```sh
docker compose pull && docker compose up -d
```

## Image on GitHub Container Registry

Pushing to `main` (or a `v1.2.3` tag) runs `.github/workflows/docker.yml`, which builds for amd64 and arm64 and pushes
`ghcr.io/senahmet/the-library` with tags `latest`, the version, and the short commit sha.

GHCR images start **private**. Either make the package public (GitHub → your profile → Packages → the-library →
Package settings → Change visibility), or log the server in once with a personal access token that has `read:packages`:

```sh
echo <token> | docker login ghcr.io -u senahmet --password-stdin
```

To build and push by hand instead (token needs `write:packages`):

```sh
echo <token> | docker login ghcr.io -u senahmet --password-stdin
docker buildx build --platform linux/amd64,linux/arm64 -t ghcr.io/senahmet/the-library:latest --push .
```

## Develop

Needs Node 22.18 or newer (it uses the built-in `node:sqlite` and runs the TypeScript server directly).

```sh
npm install
npm run passwd -- <name>   # create an account in ./data
npm run dev                # API on :3001 and the app on http://localhost:5173
npm test                   # end-to-end API tests against a throwaway server
npm run build && npm start # production build served on http://127.0.0.1:3001
```

## Where things are

| Path | What it holds |
| --- | --- |
| `src/main.ts` | The 3D room, interactions, catalogue, shelves, settings UI, sign-in plate |
| `src/textures.ts` | Canvas-painted wood, stone, sky, signs, spines, covers and articles |
| `src/insights.ts` | The yearly Almanac on the back wall |
| `src/persist.ts` | Saving: batches changes to the server, falls back to the browser when it is unreachable |
| `src/isbn.ts` | ISBN lookup and barcode reading (browser `BarcodeDetector`, where supported) |
| `src/tr.ts` | Turkish translations |
| `shared/schema.ts` | The data model and validation, used by both browser and server |
| `server/index.ts` | Express app and routes |
| `server/auth.ts` | Accounts, sessions, sign-in throttle |
| `server/passwd.ts` | The `library-passwd` command |
| `server/db.ts` | SQLite storage |
| `server/isbn.ts` | Open Library / Google Books lookup and cover cache |
| `test/` | `node:test` suite |
| `Dockerfile`, `docker/`, `compose.yaml` | Container image and deployment |

## API

Everything except `/api/health`, `/api/login`, `/api/logout` and `/api/me` needs a session cookie.

- `POST /api/login` `{ user, password }`, `POST /api/logout`, `GET /api/me`
- `GET /api/library` returns `{ categories, books, articles }`
- `POST /api/changes` applies `{ shelves?, books?: { put?, del? }, articles?: { put?, del? } }` in one transaction
- `GET` / `PUT /api/settings`
- `GET /api/isbn/:isbn` looks up a book on Open Library (then Google Books, if a key is set) and caches its cover under `/api/covers/`

## Bringing over the artifact's data

In the claude.ai artifact open **Settings → Data → Download JSON**, then in this app use **Settings → Data → Import**.
