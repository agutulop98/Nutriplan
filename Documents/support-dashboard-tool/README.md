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

See [`gitops-support-platform/config/tuplix/support-dashboard/readme`](https://bitbucket.tupl.com) for full version history (v1–v13).

### v24 highlights
- **Jira Timekeeper integration**: a ⏱ button appears on hover in the key-cell of **My Tickets**, **Assigned**, and **CUS** ticket rows. Clicking it opens `jira-timekeeper-tool` in a new tab with `?prefill=TICKET-KEY` already filled in — no copy-paste required. The timekeeper URL is derived automatically from the current hostname (`support-dashboard` → `jira-timekeeper-tool`), so it works in all cluster environments with zero extra config.

### v23 highlights
- **[RESOLVED] filtered from CUS**: server-side `AND NOT summary ~ "[RESOLVED]"` added to both the CUS section JQL and the Summary "CUS critical" count — resolved alerts no longer pollute either view.
- **CUS clusters sorted by severity**: clusters with critical tickets always surface above warning/info-only clusters (sort order: new → critical count desc → total count desc).
- **Per-cluster Open in Jira**: the "+N more" link in each cluster card now opens a cluster-specific Jira JQL filter instead of the generic CUS URL. `TUPLOS` maps back to `TMO-K8S` for the text search.
- **Muted clusters collapsed**: muted cluster cards are completely hidden; an inline compact bar at the bottom lists muted clusters with remaining time and Unmute button — no wasted vertical space.
- **My Tickets "Oldest open" card**: the 4th stat card (previously "Assigned to") now shows the age of the oldest open ticket, fetched server-side via `ORDER BY created ASC` (1 result). The Jira link reads "Open \<user\>'s tickets ↗".

### v22 highlights
- **CUS cluster aliases**: `TMO-K8S-CLUSTER` and `TMO-K8S` are now normalised to `TUPLOS`. A `CUS_CLUSTER_ALIASES` map makes it easy to add further aliases without touching the regex logic.

### v21 highlights
- **CUS "+more" Open in Jira fixed**: the link was hardcoded to `href="#"` (broken). Now receives the CUS Jira URL from `loadCusAll` and passes it through `renderCusAll`, `toggleMuteCluster`, and the SSE `mutes-updated` handler.

### v20 highlights
- **CUS cluster detection — removed pod-namespace extraction**: extracting the Kubernetes namespace from "Pod namespace/pod-name" was wrong — namespace ≠ cluster. Those alerts now fall to OTHER instead of creating fake cluster names (e.g. DATIX).

### v19 highlights
- **CUS cluster detection improved** — three patterns now recognised:
  - Pattern 1 (existing): `Priority WORD - cluster` (dash-separated)
  - Pattern 2 (new): `Priority ClusterName [Word2]` at end of string — handles multi-word names without dashes, e.g. `warning Priority TMO mirror` → `TMO-MIRROR`, `info Priority Allicon Prod` → `ALLICON-PROD`
  - Pattern 3 (existing): bracket `["cluster"]`
  - All cluster names normalised to uppercase.

### v18 highlights
- **countJiraResults final fix**: Atlassian removed `/rest/api/3/search` entirely (v17 was broken). The cursor-based `/rest/api/3/search/jql` does not return `total` by design. `countJiraResults` now paginates using `nextPageToken` with `fields=key` (minimal payload, 500 per page) and sums `issues.length` across pages — accurate for any dataset size. Results cached 5 min so the extra requests are amortised.

### v17 highlights
- **countJiraResults fix**: `/rest/api/3/search/jql` (cursor API) does not return `total` — all counts showed "1". Switched to `/rest/api/3/search` (offset API) which reliably returns `total`. Summary and Quick Stats now show correct values.
- **My Tickets redesign**: moved between Summary and the unassigned/assigned grid. Now shows 4 stat cards in the same format as Summary — My Open, Critical, In Progress, Assigned to — with the ticket detail table below. Server computes `criticalCount` and `inProgressCount` aggregates in parallel.
- **CUS redesign**: removed table + pagination. Each cluster now has its own card showing the last 5 most recent tickets, total count, per-cluster C/W/I severity breakdown, and the mute button. All CUS tickets are loaded in a single request (pageSize=200) for correct grouping.

### v16 highlights
- **countJiraResults hotfix**: `maxResults=0` rejected by Jira Cloud; switched to `maxResults=1` (partial fix — see v17 for complete fix).
- **CUS pagination**: pageSize reduced from 100 to 25; pagination controls always visible.

### v15 highlights
- My Tickets pagination: prev/next controls, state persisted in localStorage
- Tab title count uses `summary.unassignedTotal` (real total, not page item count)
- Quick Stats lazy-load via IntersectionObserver — not fetched until the user scrolls to the section
- Shift view auto-loads on startup if a `since` time was saved in the previous session
- SSE reconnecting indicator: coloured dot in toolbar (green = connected, amber pulsing = reconnecting)
- Reset filters also resets the page size selector
- "Muted by" in cluster badge: shows who muted and remaining time; source is `x-auth-email`
- CUS "hace Ns" last-refresh label, updating every 3 s

### v14 highlights
- Server-side cluster mutes: shared across all team browsers via SSE `mutes-updated` event
- SSE ping heartbeat (15 s) + client stale detection (35 s) with automatic reconnect
- HTTP keepAlive agent for Jira requests — reuses TCP connections
- Project pill colours: L10=yellow, SUP=purple, CS=green, CUS=red
- Page size selector (5/10/20/50) for unassigned and assigned sections
- Section reorder: Summary → My Tickets → Unassigned+Assigned → CUS → Collab → Quick Stats → Shift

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
