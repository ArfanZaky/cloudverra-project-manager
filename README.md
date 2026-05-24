# Cloudverra Project Manager

Cloudverra Project Manager is a lightweight Docker and proxy control panel for a single server. It manages Docker projects, manual non-Docker services, Nginx Proxy Manager proxy hosts, users, logs, Docker assets, and operational health from one CMS-style dashboard.

## Features

- Login-protected CMS with HTTP-only sessions.
- Admin user management with SQLite storage.
- Docker project discovery from `docker ps -a`.
- Start, stop, restart, inspect, stats, exec shell, and compose editor for Docker projects.
- Manual Non-Docker Projects with editable label, domains, ports, source path, and periodic status checks.
- Nginx Proxy Manager integration for listing, creating, deleting, and assigning SSL proxy hosts.
- Project/domain matching, including Docker host-network services.
- Docker Images, Networks, and Volumes management.
- Runtime dashboard with system health and activity logs.
- Persona 5-inspired CMS UI.

## Requirements

- Docker and Docker Compose on the host.
- Existing Nginx Proxy Manager reachable from this app.
- A Linux server with access to `/var/run/docker.sock`.

## Quick Start

```bash
cp .env.example .env
# edit .env with admin credentials and NPM credentials
docker compose up -d --build
```

Default local access:

```text
http://SERVER_IP:3080
```

## Environment

```env
PORT=3080
ADMIN_EMAIL=admin@local
ADMIN_PASSWORD=change-me
NPM_URL=http://host.docker.internal:81
NPM_EMAIL=admin@example.com
NPM_PASSWORD=change-me
NPM_CONTAINER=
PROXY_FORWARD_HOST=
```

## Data Storage

Runtime data is stored in SQLite:

```text
./data/project-manager.sqlite
```

The database stores users, sessions, project labels, non-Docker projects, and activity logs.

## Security Notes

This app mounts the Docker socket:

```text
/var/run/docker.sock:/var/run/docker.sock
```

That means the app can control Docker on the host. Keep it behind HTTPS, use strong admin credentials, and do not expose it publicly without authentication.

Never commit `.env`, SQLite databases, NPM data, or certificate folders.
