# Deployment

Sokra runs as one Node process: the server serves the API and the built web app on one port (8787 by default). Everything it stores (SQLite database, documents, settings, API keys and the local embedding model) lives in one data folder. There are two ways to run it, and both use the same setup on a laptop and on a server.

| | Install script | Docker |
| --- | --- | --- |
| Start | `sokra` | `docker run …` / `docker start sokra` |
| Data | `~/.sokra` | volume mounted at `/data` |
| Update | `sokra update` | `docker pull` and recreate the container |
| Needs | Linux or macOS (Windows: WSL), `curl`, `tar` | Docker |

**Sokra has no login yet.** The server only accepts requests for `localhost` (see `apps/server/src/security.ts`), so keep the port on `127.0.0.1`. To use Sokra on a remote server until the login lands, forward the port over SSH: `ssh -L 8787:localhost:8787 your-server`, then open <http://localhost:8787>. A login with password and OIDC, and registration (open or by invite code), come in the next milestone.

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

Environment variables of the image: `SOKRA_DATA_DIR=/data`, `SOKRA_HOST=0.0.0.0` (inside the container only; the `-p 127.0.0.1:` mapping keeps it local), `SOKRA_PORT=8787`, `SOKRA_WEB_DIR` (the built web app).

## Installing the app and reminders

Sokra can be installed from the browser as an app and send a daily reminder when cards are due (Settings, App and reminders; details in `docs/architecture.md`). Both need a secure address: `http://localhost:8787` counts, so a local install and an SSH tunnel work; a plain `http://` address on the network does not. Reminders are sent by the server through the browser's push service, so it needs outbound HTTPS to it (for Chrome `fcm.googleapis.com`, Firefox `updates.push.services.mozilla.com`, Safari `*.push.apple.com`), and Sokra must be running at reminder time. The VAPID key pair and the subscribed devices are in `push.json` in the data folder; deleting it makes every device turn reminders on again. `SOKRA_VAPID_SUBJECT` (a `mailto:` or `https:` URL) sets the contact the push services see; it defaults to the project page.

## Versions and releases

The version lives in the root `package.json`. To release, raise it in a PR; when that is merged to main, `.github/workflows/release.yml` sees a version without a tag, creates the tag `vX.Y.Z` and a GitHub release with generated notes, and publishes the Docker image. `sokra update` installs the latest GitHub release; before the first release it falls back to main. `/api/health` reports the running version.

Installed copies (`sokra` and Docker, not dev checkouts) ask GitHub for the latest release at most every six hours (`/api/updates`, unauthenticated, nothing about the learner is sent). When it is newer than the running version, the sidebar footer shows "Update available" with the command for this install (`sokra update` or `docker pull`) and a link to the release notes. `SOKRA_UPDATE_CHECK=0` turns the check off. The launcher sets `SOKRA_INSTALL=script`, the image `SOKRA_INSTALL=docker`.

Docker Hub needs two repository settings under Settings → Secrets and variables → Actions:

- variable `DOCKERHUB_USERNAME`: the Docker Hub account; images go to `<DOCKERHUB_USERNAME>/sokra`
- secret `DOCKERHUB_TOKEN`: a Docker Hub access token with read and write access

Without them the release is still created and the image step is skipped with a warning. To publish the image of the current version again, run the Release workflow manually.

CI builds the image on every PR, starts it and checks that the API and the web app answer, and runs ShellCheck on the scripts.
