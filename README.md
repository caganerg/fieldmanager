# Field Manager

A self-hosted web application for managing fields, crops and agricultural land.
Parcels are drawn on a map, and the records of each field (soil analyses,
sowing, irrigation, fertilization, crop protection and harvests) are kept on your own
server.

![Fields on the map, organized into groups](docs/screenshots/map.png)

**Version 1.2.0** · MIT License · Requires [Bun](https://bun.sh) 1.2+

- [Features](#features)
- [Getting Started](#getting-started)
- [Configuration](#configuration)
- [Accounts and Roles](#accounts-and-roles)
- [Data and Backups](#data-and-backups)
- [Production Deployment](#production-deployment)
- [Security](#security)
- [License](#license)

## Features

- **Field mapping:** draw parcels on an OpenStreetMap basemap, organize them
  into groups, and see each parcel colored by how close its harvest is.
- **Field records:** soil analyses, sowing, irrigation, fertilization, crop
  protection and harvest records, with an activity log and undo.
- **Seed and varieties:** the variety, seed class and lot of each sowing, a
  seeding-rate calculator, each field's rotation, and the average yield of each
  variety.
- **Wait before harvest:** each treatment keeps the waiting period on its label,
  and the app warns when a harvest is planned or recorded too early. It also
  lists the treatments still to be entered in the Ministry's grower's register
  (Üretici Kayıt Defteri) and the days left. It is a reminder only: nothing is
  sent to the Ministry's system.
- **Weather:** current conditions and a 5-day forecast from OpenWeather.
- **AI assistant:** answers questions using the farm's own records and drafts
  new records for a person to review and save. Works with Anthropic, OpenAI,
  Gemini or a local Ollama server.
- **Team and access control:** one directory of people, with role-based
  permissions and sign-in.
- **Self-contained storage:** SQLite, built into Bun, so there is no external
  database to run.

The user interface is in Turkish.

![The soil analysis dialog, with each value rated against its band](docs/screenshots/soil-analysis.png)

## Getting Started

### Requirements

- [Bun](https://bun.sh) 1.2 or newer. Node.js and npm are not needed.
- An [OpenWeather API key](https://openweathermap.org/api). The free tier is
  sufficient.
- Optional: an API key for an AI provider, or an Ollama server.

```bash
curl -fsSL https://bun.sh/install | bash
```

### Installation

```bash
git clone https://github.com/caganerg/fieldmanager.git
cd fieldmanager
bun install
cp .env.example .env.local
chmod 600 .env.local        # the file holds secrets
```

Fill in `.env.local` (see [Configuration](#configuration)), then start the
development server:

```bash
bun run dev
```

The app runs at [http://localhost:3000](http://localhost:3000). Sign in with
the [default administrator account](#first-sign-in).

### Commands

| Command | Description |
| --- | --- |
| `bun run dev` | Start the development server |
| `bun run build` | Create a production build |
| `bun run start` | Serve the production build |
| `bun run lint` | Run ESLint |
| `bun run test` | Run the test suite |
| `bun run typecheck` | Type-check with TypeScript 7 |
| `bun run backup <dir>` | Write a consistent backup of both databases |

## Configuration

All settings come from the server environment (`.env.local`). Keys are never
sent to the browser, and the app has no in-app field for them.

| Variable | Default | Description |
| --- | --- | --- |
| `OPENWEATHER_API_KEY` | | OpenWeather API key. Required for weather data. |
| `FIELDMANAGER_DATA_DIR` | `./data` | Directory that holds the databases. |
| `FIELDMANAGER_ADMIN_PASSWORD` | `admin` | Password for the initial administrator, used only on first start. |
| `FIELDMANAGER_AI_PROVIDER` | | `anthropic`, `openai`, `gemini` or `ollama`. Leave unset to turn the assistant off. |
| `FIELDMANAGER_AI_API_KEY` | | API key for a hosted provider. Not used by Ollama. |
| `FIELDMANAGER_AI_MODEL` | | Default model. For Ollama, a name from `ollama list`. |
| `FIELDMANAGER_AI_BASE_URL` | `http://127.0.0.1:11434` | Ollama server address. Set it alongside a hosted provider to offer both. |
| `FIELDMANAGER_TRUST_PROXY` | | Set to `1` behind a reverse proxy, so that the forwarded headers it sets are used. See [Security](#security). |
| `PORT` | `3000` | Production port. Set it in the shell or in the systemd unit. |

### AI Assistant

The assistant is optional. Once it is configured, an administrator can choose
the model and its effort (default, low, medium or high) in the assistant
dialog. The choice applies to the whole installation. If a model does not
support the chosen effort, it answers without it and the dialog says so.

With Ollama no API key is needed, and the farm's records stay on your own
machines. On a machine without a GPU, an answer can take anywhere from a few
seconds to a couple of minutes.

## Accounts and Roles

Everything the server stores requires a sign-in. A browser that has not signed
in sees only the sign-in screen and receives no data.

### First Sign-in

On first start the app creates one administrator account:

| Username | Password |
| --- | --- |
| `admin` | `admin` |

**Change this password immediately.** The app asks for a new password at every
sign-in until it is replaced. To avoid the default password entirely, set
`FIELDMANAGER_ADMIN_PASSWORD` before the first start. Once accounts exist the
variable is ignored, so it is safe to leave in a systemd unit.

### Roles

| Role | Interface label | Permissions |
| --- | --- | --- |
| Administrator | Sistem Yöneticisi | Full access. The only role that can manage people, roles and sign-ins. |
| Agronomist | Ziraat Mühendisi | Read and edit the workspace. |
| Operator | Saha ve Ekipman Operatörü | Read and edit the workspace. |
| Observer | Saha Gözlemcisi | Read only. The server rejects its changes. |

Only administrators see the button that clears the activity log. The fields
assigned to a person show who is responsible for them; they do not limit what
that person can see or edit.

People are managed in one directory, reachable from the team panel in the
header and from the `/users` page. A person can be listed without a sign-in and
given one later. A password set by an administrator is temporary: the user is
asked to replace it after signing in.

### Lost Administrator Password

Stop the app, delete `fieldmanager-auth.db` together with its `-wal` and `-shm`
files from the data directory, and start the app again. The default
administrator is created anew. This resets accounts and sessions only; fields
and records are not affected.

## Data and Backups

Data is stored in two SQLite databases in `FIELDMANAGER_DATA_DIR`:

| File | Contents |
| --- | --- |
| `fieldmanager.db` | Fields, groups, records, activity log and app settings |
| `fieldmanager-auth.db` | Accounts, password hashes and sessions |

Changes are saved automatically, each in a single transaction, and both files
are created with `0600` permissions. In production, keep the directory outside
the project checkout so that redeploying does not remove it.

### Backup

The databases run in WAL mode, so copying a `.db` file on its own misses the
latest changes. Use the backup command instead. It is safe while the app is
running and suitable for a cron job or a systemd timer. Run it from the project
directory with the same `FIELDMANAGER_DATA_DIR` as the app:

```bash
bun run backup ~/backups
```

It writes one timestamped file per database.

### Restore

Stop the app, remove the `-wal` and `-shm` files of the database being
restored, copy the backup over it, and start the app again:

```bash
sudo systemctl stop fieldmanager
rm -f /var/lib/fieldmanager/fieldmanager.db-wal /var/lib/fieldmanager/fieldmanager.db-shm
cp ~/backups/fieldmanager-<timestamp>.db /var/lib/fieldmanager/fieldmanager.db
sudo systemctl start fieldmanager
```

## Production Deployment

**1. Build the app**

```bash
bun install --frozen-lockfile
bun run build
```

**2. Create the data directory**

Give it to the user the service will run as:

```bash
sudo mkdir -p /var/lib/fieldmanager
sudo chown USER /var/lib/fieldmanager
sudo chmod 700 /var/lib/fieldmanager
```

**3. Create a systemd service**

Replace `USER` and `/path/to/fieldmanager`, and check the Bun path with
`which bun`:

```ini
# /etc/systemd/system/fieldmanager.service
[Unit]
Description=Field Manager
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=USER
WorkingDirectory=/path/to/fieldmanager
ExecStart=/home/USER/.bun/bin/bun run start
Restart=on-failure
RestartSec=5
Environment=NODE_ENV=production
Environment=PORT=3000
Environment=FIELDMANAGER_DATA_DIR=/var/lib/fieldmanager

[Install]
WantedBy=multi-user.target
```

**4. Start the service**

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now fieldmanager
sudo systemctl status fieldmanager       # check that it started
sudo journalctl -u fieldmanager -f       # follow the logs
```

If clients connect directly and a firewall is enabled, allow the port with
`sudo ufw allow 3000/tcp`.

## Security

Passwords are stored as `scrypt` hashes with a per-password salt. Sessions use
a random token in an `httpOnly`, `SameSite=Lax` cookie that is valid for 30
days, and changes requested by a page of another origin are refused. Sign-in
attempts are limited per username, the other limits are per account. The app is designed for a trusted
network and should not be exposed directly to the internet.

- **Use HTTPS** whenever the app is reached from another machine. Without TLS,
  passwords cross the network in clear text. The session cookie is marked
  `Secure` automatically when the browser is on HTTPS.
- **Declare your reverse proxy.** Set `FIELDMANAGER_TRUST_PROXY=1` when the app
  is only reachable through a proxy, and have the proxy set `X-Forwarded-For`,
  `X-Forwarded-Proto` and `X-Forwarded-Host`. The app then also limits sign-in
  per client address (the last entry of `X-Forwarded-For`), so that somebody
  guessing at a username does not lock its owner out for a few minutes. Leave it
  unset when clients connect directly: they could write these headers
  themselves.
- **Prefer binding to loopback.** The simplest safe setup is to listen on
  `127.0.0.1` and connect over an SSH tunnel or a VPN. `next start` listens on
  every interface unless a host is given, and it ignores `HOSTNAME`:

  ```bash
  bun run start -H 127.0.0.1
  ```

## License

Released under the [MIT License](LICENSE).
