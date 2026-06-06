# Support Dashboard Tool

Internal dashboard for the Support team at TUPL. Aggregates Jira tickets across projects, provides real-time alerting for new CUS incidents, and lets team members self-assign tickets with a single click.

**Production URL:** https://support-dashboard-tuplix.support-platform.clusters.tupl.tech/

---

## Features

- **Summary stats** — open ticket counts by status across all projects
- **New Unassigned Tickets** — incoming tickets without an owner (auto-disappear when taken or closed)
- **Assigned Tickets** — open tickets with an assignee; filterable by name/email
- **CUS — Unassigned** — Prometheus alert tickets grouped by cluster → alert type, with severity summary (C/W/I counts), age column, mute-cluster button, and fast 20s refresh
- **Platform Ops Collaboration** — tickets labelled `platform_ops_collaboration` awaiting assignment
- **My Tickets** — your own open tickets, resolved via Keycloak identity
- **Shift View** — all tickets updated since a chosen time (useful for handoff)
- **Take button** — one-click self-assign on any unassigned ticket; identity from Keycloak session
- **Cluster mute** — suppress a noisy CUS cluster for 30 minutes
- **Sound alerts** — two-tone beep on new critical CUS tickets (Web Audio API)
- **Browser notifications** — opt-in desktop notifications for new unassigned tickets
- **Keyboard shortcuts** — `r` refresh, `s` sound, `n` notifications, `1-5` scroll to section
- **SSE** — server pushes refresh events when Jira summary changes

---

## Stack

- **Server:** Node.js + Express (no ORM, no framework beyond Express)
- **Jira API:** Raw `https` requests to Jira REST API v3
- **Frontend:** Single-page vanilla JS + HTML + CSS (no bundler, no framework)
- **Auth:** Keycloak via keycloak-gatekeeper reverse proxy (TUPL CRD `Application`)
- **Container:** Multi-arch Docker image (linux/amd64 + linux/arm64)
- **Deploy:** Flux GitOps → Kubernetes (namespace `tuplix`, cluster `support-platform`)

---

## Local development

### Prerequisites

- Node.js 18+
- A `.env` file with Jira credentials (see Environment variables below)
- Docker (for container builds)

### Run locally

```bash
npm install
cp .env.example .env   # fill in values
node server.js
```

Local URL: http://localhost:3000

Note: OIDC headers (`x-auth-email` etc.) are not injected locally. My Tickets and Take button require the Keycloak proxy, so they won't work in local dev without a custom header.

### Docker build

```bash
# Single-arch (fast, for local testing)
docker build -t support-dashboard:local .
docker run --rm --env-file .env -p 3000:3000 support-dashboard:local

# Multi-arch (production publish)
docker buildx build --platform linux/amd64,linux/arm64 \
  -t art.tupl.com:5003/support-dashboard-tool:vN --push .
```

---

## Environment variables

| Variable | Required | Description |
|---|---|---|
| `PORT` | yes | Server port (default 3000) |
| `JIRA_BASE_URL` | yes | Jira instance URL (e.g. `https://tupl.atlassian.net`) |
| `JIRA_EMAIL` | yes | Service account email for Jira API auth |
| `JIRA_API_TOKEN` | yes | API token for the service account |
| `JIRA_PROJECT_KEYS` | yes | Comma-separated project keys (e.g. `L10,CUS,SUP,CS`) |
| `TEAM_ASSIGNEES` | no | Comma-separated emails used for "assigned" filter defaults |
| `DASHBOARD_LINKS_JSON` | no | JSON array of `{label, url}` for dashboard quick links |
| `QUICK_LINKS_JSON` | no | JSON array of `{label, url}` for quick access links |
| `TOOL_LINKS_JSON` | no | JSON array of `{label, url}` for tool links |
| `APP_TITLE` | no | Page title (default `Support Dashboard`) |
| `REFRESH_INTERVAL_MS` | no | Base refresh interval in ms (default 60000) |

---

## Architecture

```
Browser
  └─► Keycloak proxy (keycloak-gatekeeper, port 3000)
        ├── injects x-auth-email, x-auth-token, x-auth-userid, x-auth-name, ...
        └─► Express server (port 3000 in pod, Service port 80)
              ├── serves public/index.html (static)
              ├── /api/* — Jira API calls (service account token)
              └── /api/events — SSE push on Jira summary change
```

### OIDC identity headers

The keycloak-gatekeeper proxy (TUPL fork 2.4.0) injects these headers on every authenticated request:

| Header | Value |
|---|---|
| `x-auth-email` | `user@tupl.com` |
| `x-auth-userid` | `user@tupl.com` |
| `x-auth-username` | `user@tupl.com` |
| `x-auth-name` | `First Last` |
| `x-auth-token` | Full JWT (decodable) |

The server reads user identity via `getUserEmail(req)` which checks these headers in order, with a final fallback of decoding the JWT from `x-auth-token`.

**Important:** This proxy does NOT inject `x-forwarded-email` or `x-auth-request-email` — those are from oauth2-proxy/nginx-auth, not keycloak-gatekeeper.

### Take button identity flow

1. User clicks Take → `GET /api/tickets/:key/assign`
2. Proxy injects `x-auth-email: user@tupl.com`
3. Server calls Jira `GET /rest/api/3/user/search?query=user@tupl.com` → resolves `accountId` (cached 1h)
4. Server calls Jira `PUT /rest/api/3/issue/:key/assignee { accountId }` using the service account token
5. Ticket assigned to the logged-in user, not the service account

Each team member self-assigns to their own Jira account as long as their Keycloak email matches their Atlassian email (they're the same at TUPL: `nombre@tupl.com`).

---

## Deployment

Deployed via Flux GitOps from the `gitops-support-platform` Bitbucket repo.

Relevant files in gitops repo:
```
config/tuplix/support-dashboard/
  deployment.yaml    # image tag (art.tupl.com:5003/support-dashboard-tool:vN)
  application.yaml   # TUPL Application CRD — OIDC proxy, ingress, addClaims
  configmap.yaml     # non-sensitive env vars
  secret.yaml        # JIRA_EMAIL, JIRA_API_TOKEN (sealed)
  readme             # version history
```

To deploy a new version:
1. Build and push the multi-arch image with a new tag
2. Update `image:` in `deployment.yaml`
3. Commit and push to `master` — Flux reconciles automatically

---

## Version history

See [`gitops-support-platform/config/tuplix/support-dashboard/readme`](https://bitbucket.tupl.com) for full version history (v1–v10).

### v11 highlights
- Browser notification banner: auto-prompt on first load if permission not yet granted
- Auto-enable notifications if browser permission was already granted
- Richer notifications: `[PROJECT] KEY` title + `[Priority] Summary` body; click opens ticket in Jira
- CUS critical notifications stay on screen until dismissed (`requireInteraction: true`)
- Collab section now also triggers notifications for new tickets

### v10 highlights
- Take button: one-click self-assign via Keycloak identity → Jira accountId
- CUS double grouping: cluster → alert type with severity summary
- Cluster mute (30m), age column, keyboard shortcuts, fast CUS refresh (20s)
- OIDC fix: server now reads `x-auth-email` (correct keycloak-gatekeeper header)
