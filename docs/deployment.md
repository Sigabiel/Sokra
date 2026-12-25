# Deployment

Sokra runs as one Node process: the server serves the API and the built web app on one port (8787 by default). Everything it stores lives in one data folder: accounts (`auth.db`), one workspace per user under `users/<id>/` (learning database, documents, settings, that user's API keys) and the shared local embedding model. There are two ways to run it, and both use the same setup on a laptop and on a server.

| | Install script | Docker |
| --- | --- | --- |
| Start | `sokra` | `docker run …` / `docker start sokra` |
| Data | `~/.sokra` | volume mounted at `/data` |
| Update | `sokra update` | `docker pull` and recreate the container |
| Needs | Linux or macOS (Windows: WSL), `curl`, `tar` | Docker |

**Local or online.** Without a public address Sokra runs locally: no sign-in, every request belongs to the local user, and the server only accepts requests for `localhost` (see `apps/server/src/security.ts`). With a public address it runs online and everyone signs in; see [Public address and HTTPS](#public-address-and-https).

## Install script

```bash
curl -fsSL https://raw.githubusercontent.com/Sigabiel/Sokra/main/scripts/install.sh | bash
```

Then, in a new terminal:

```bash
sokra              # start in the background; opens http://localhost:8787 in the browser on a desktop
sokra -p 9000      # start on another port (also --port 9000, or SOKRA_PORT)
sokra status       # whether it runs, and on which port
sokra logs         # the server log (--follow to keep watching)
sokra stop
sokra restart      # e.g. sokra restart --port 9000
sokra update       # install the latest release; restarts a running Sokra
sokra version
sokra uninstall    # stops and removes Sokra, keeps ~/.sokra
```

The script needs no root rights and shows numbered steps with a spinner, progress bars for downloads and a short summary (plain lines when the output is not a terminal). It uses Node.js 22 or newer (even, LTS majors) and pnpm 10 when the system has them; otherwise it downloads its own Node.js (checksum verified) and pnpm into `~/.local/share/sokra`, which leaves the system's copies alone. If installing the dependencies fails with the system's Node.js, it retries once with its own. Then it downloads the latest release, installs dependencies, builds the web app and links `sokra` into `~/.local/bin` (added to `PATH` in your shell profile if needed). `~/.local/share/sokra/env` records which Node.js and pnpm were chosen. If the system's Node.js later moves to a new major version, `sokra` notices on start and rebuilds the native modules (SQLite).

`sokra` starts the server detached from the terminal (its own session, ignoring hangup), waits until it answers, prints where it runs and returns; closing the terminal does not stop it. The PID and port are in `~/.local/share/sokra/run/sokra.pid`, the output in `~/.local/share/sokra/logs/sokra.log` (rotated at 5 MB). `sokra start --foreground` keeps the server in the terminal instead.

Each version goes into its own folder under `releases/`; `current` points to the active one, and it is switched only after a successful build, so a failed update leaves the working version in place. The previous version is kept for a manual rollback.

Options, as environment variables: `SOKRA_OWN_NODE=1` always uses Sokra's own Node.js, `SOKRA_REF=main` installs a branch or tag instead of the latest release, `SOKRA_FORCE=1` reinstalls the same version, `SOKRA_TARBALL=<file>` installs from a local source archive (for testing: `git archive --prefix=sokra/ -o /tmp/sokra.tar.gz HEAD`). `sokra` itself reads `SOKRA_PORT`, `SOKRA_DATA_DIR` and `SOKRA_NO_BROWSER=1`.

To start Sokra with the machine (e.g. on a server), run it in the foreground under a process manager, for example a systemd user service with `ExecStart=%h/.local/bin/sokra start --foreground` and `Environment=SOKRA_NO_BROWSER=1` (and `loginctl enable-linger` so it runs without a login).

## Docker

One container is all Sokra needs, so there is no compose file.

```bash
docker run -d --name sokra --restart unless-stopped \
  -p 127.0.0.1:8787:8787 -v sokra-data:/data sigabiel/sokra
```

Open <http://localhost:8787> and connect a provider in Settings; keys are stored in the volume. The embedding model for semantic search (about 310 MB) is downloaded into the volume the first time semantic search is turned on in Settings, not baked into the image, so the image stays small and the model survives updates.

Update:

```bash
docker pull sigabiel/sokra
docker rm -f sokra && docker run -d --name sokra … # same command as above
```

Pending database migrations are applied on every start. The image is distroless (Debian 13 with Node.js 22, no shell, no package managers) and runs as uid 1000. It holds the server bundled into one file (`apps/server/scripts/bundle.ts`, applying migrations itself instead of through the Prisma CLI), the built web app and only the packages that must stay on disk: the native modules (SQLite, sqlite-vec, canvas, ONNX Runtime for this platform) and pdf.js. Tags: `latest`, the version (`0.1.0`) and the minor line (`0.1`). Images are built for `linux/amd64` and `linux/arm64`.

Environment variables of the image: `SOKRA_DATA_DIR=/data`, `SOKRA_HOST=0.0.0.0` (inside the container only; the `-p 127.0.0.1:` mapping keeps it local), `SOKRA_PORT=8787`, `SOKRA_WEB_DIR` (the built web app). For online use add `SOKRA_PUBLIC_URL` and `SOKRA_TRUST_PROXY=1`, see below.

## Public address and HTTPS

To reach Sokra from other devices (for example to install it as an app on a phone), give it a public address and put a reverse proxy in front that terminates HTTPS. Sokra itself only speaks HTTP, by default on `127.0.0.1` only; it never handles certificates.

1. Point a domain at the server, e.g. `sokra.example.org`.
2. Tell Sokra its address: `sokra config set url https://sokra.example.org` (writes `config.json` in the data folder and restarts a running Sokra), or in Docker `-e SOKRA_PUBLIC_URL=https://sokra.example.org`. `SOKRA_PUBLIC_URL` wins over the config file. `sokra config unset url` goes back to local mode.
3. Run `sokra config set trust-proxy on` (Docker: `-e SOKRA_TRUST_PROXY=1`) so sign-in rate limits see the client's address from `X-Forwarded-For` instead of the proxy's. Only set it when a proxy really sits in front; otherwise clients could pick their own address.
4. Run the proxy, for example Caddy, which fetches certificates by itself:

```caddyfile
sokra.example.org {
  reverse_proxy 127.0.0.1:8787
}
```

Traefik or nginx work the same way: forward to `127.0.0.1:8787`, keep the `Host` header (nginx: `proxy_set_header Host $host;`, otherwise Sokra answers `forbidden_host`), add `X-Forwarded-For`.

**Proxy on another machine.** Sokra listens on `127.0.0.1`, so a proxy elsewhere gets no connection ("Bad Gateway"). Let it in on the Sokra server, after setting the address:

```bash
sokra config set host 0.0.0.0        # or only one interface, e.g. 192.168.1.12
```

Then forward to `<server IP>:8787`. To check from the proxy machine: `curl -H 'Host: sokra.example.org' http://<server IP>:8787/api/health`. The port now speaks unencrypted HTTP to the whole network, so allow only the proxy's IP address in the firewall. Setting the address does not open the port by itself, because a proxy on the same machine does not need it. Without a public address there is no sign-in, so `sokra config set host` refuses an open host then, and `sokra config unset url` closes the port again. In Docker, publish the port with `-p 8787:8787` instead of `-p 127.0.0.1:8787:8787`.

`sokra config` shows all three settings. They are stored in `config.json` in the data folder, so they survive restarts and updates; `SOKRA_PUBLIC_URL`, `SOKRA_HOST` and `SOKRA_TRUST_PROXY` win over them.

With Docker Compose, Sokra and Caddy together:

```yaml
services:
  sokra:
    image: sigabiel/sokra
    restart: unless-stopped
    environment:
      SOKRA_PUBLIC_URL: https://sokra.example.org
      SOKRA_TRUST_PROXY: "1"
    volumes: [sokra-data:/data]
  caddy:
    image: caddy:2
    restart: unless-stopped
    ports: ["80:80", "443:443"]
    command: caddy reverse-proxy --from sokra.example.org --to sokra:8787
    volumes: [caddy-data:/data]
volumes:
  sokra-data:
  caddy-data:
```

**First start online.** The local user (the one who used Sokra so far, with all its learning data) has no password yet. Until it has one, the server log shows a setup link with a one-time code (`sokra logs`, or `docker logs sokra`): `https://sokra.example.org/?setup=ABCD-EFGH`. Opening it asks for name, email and password and turns the local user into the first admin. The code proves that the person setting up runs the server; without it, whoever reached the address first could claim the local user's data. After ten wrong codes a new one is logged.

**Setup with a passkey.** The setup offers a passkey first (fingerprint, face or device PIN) and a password as the alternative. Passkeys are bound to the public host name: after changing the address, sign in with a password or a linked account and add a passkey again.

**More people.** In Settings, Users and invites, an admin creates invite codes and sends the link (`https://sokra.example.org/?invite=CODE`). Settings, Sign-in switches between invite only, open and closed, turns password sign-in off, and adds OIDC providers. At the provider, register a confidential client with the redirect URL Settings shows (`https://sokra.example.org/api/auth/callback/<id>`) and the scopes `openid email profile`. A forgotten password: an admin creates a reset link for that user and sends it; Sokra sends no email. Deleted users' data stays in `deleted/` in the data folder until you remove it.

**What the public address changes.** The host guard also accepts the public host; Better Auth uses it as its base URL and trusted origin; session cookies are `Secure` (`__Secure-sokra.session_token`) when the address is HTTPS; every API request except health, sign-in state and sign-in itself needs a session. Sessions last 30 days and are extended on use. Sign-in is limited to 5 attempts per minute and client address. The cookie signing secret is created on first start in `auth-secret` in the data folder (or set `BETTER_AUTH_SECRET`).

## Installing the app and reminders

Sokra can be installed from the browser as an app and send a daily reminder when cards are due (Settings, App and reminders; details in `docs/architecture.md`). Both need a secure address: `http://localhost:8787` counts, so a local install and an SSH tunnel work; a plain `http://` address on the network does not, so online Sokra needs its HTTPS address (above). Reminders are sent by the server through the browser's push service, so it needs outbound HTTPS to it (for Chrome `fcm.googleapis.com`, Firefox `updates.push.services.mozilla.com`, Safari `*.push.apple.com`), and Sokra must be running at reminder time. The VAPID key pair is in `vapid.json` in the data folder, each user's subscribed devices in `push.json` in their workspace; a new key pair means every device turns reminders on again. `SOKRA_VAPID_SUBJECT` (a `mailto:` or `https:` URL) sets the contact the push services see; it defaults to the project page.

## Versions and releases

The version lives in the root `package.json`. To release, raise it in a PR; when that is merged to main, `.github/workflows/release.yml` sees a version without a tag, creates the tag `vX.Y.Z` and a GitHub release with generated notes, and publishes the Docker image. `sokra update` installs the latest GitHub release; before the first release it falls back to main. `/api/health` reports the running version.

Installed copies (`sokra` and Docker, not dev checkouts) ask GitHub for the latest release at most every six hours (`/api/updates`, unauthenticated, nothing about the learner is sent). When it is newer than the running version, the sidebar footer shows "Update available" with the command for this install (`sokra update` or `docker pull`) and a link to the release notes. `SOKRA_UPDATE_CHECK=0` turns the check off. The launcher sets `SOKRA_INSTALL=script`, the image `SOKRA_INSTALL=docker`.

Docker Hub needs two repository settings under Settings → Secrets and variables → Actions:

- variable `DOCKERHUB_USERNAME`: the Docker Hub account; images go to `<DOCKERHUB_USERNAME>/sokra`
- secret `DOCKERHUB_TOKEN`: a Docker Hub access token with read and write access

Without them the release is still created and the image step is skipped with a warning. To publish the image of the current version again, run the Release workflow manually.

CI builds the image on every PR, starts it and checks that the API and the web app answer, and runs ShellCheck on the scripts.
