# Live Incident Response

This local prototype extends the FlytBase starter kit with a shared incident room and an independent browser validation runner. The original Cockpit and control panel remain available.

## Shared hosted service

The Vercel build serves the room interface and a WebSocket function. Redis holds room state, presence and an ordered event stream. Notifications propagate changes between function instances, with periodic reconciliation when notifications are unavailable. The browser reconnects and retries queued messages with stable identifiers. Hosted telemetry is a server-timed simulation with bundled camera clips. A source badge identifies the current mode.

The hosted checker runs six browser checks and can demonstrate all three injected defects. The full local Playwright suite also compares the starter socket view and simulator snapshot. The hosted checker runs in the browser, while the local suite collects traces and screenshots.

For a local shared-service run, start a dedicated Redis instance and run the following from this folder.

~~~powershell
npm ci --prefix cloud
node vercel/build.mjs
$env:REDIS_URL = 'redis://127.0.0.1:6385'
node cloud/dev.cjs
~~~

Open http://localhost:4190. Set `PORT` to use another port. A Vercel deployment needs a Redis integration with `KV_REST_API_URL` and `KV_REST_API_TOKEN`, or the corresponding Upstash variables. `KV_URL` enables cross-instance notifications. The build and function configuration live in the repository root. Never commit connection values.

The optional compatible socket adapter is selected with `FLYTBASE_SOCKET_URL`, `FLYTBASE_ORG_ID` and, when needed, `FLYTBASE_SOCKET_AUTH_JSON`. It expects the starter’s device list and telemetry topic format. No real tenant was available for validation. Use an approved data source and a deployment appropriate for that data before enabling it. The public demonstration uses display names and room links and is unsuitable for private operational data.

Room snapshots retain up to 500 activity events and 40 telemetry checkpoints. The event stream is capped at approximately 10,000 entries and non-demo rooms expire after seven days without a room update. Non-demo rooms sample telemetry every 30 seconds while connected. The demo has a small set of seeded checkpoints. History hides checkpoints by default and can include them on request. These bounds and the function duration limit matter for long sessions. Redis notifications have a polling fallback. Load and retention requirements need separate validation.

The hosted demo opens in viewer mode. Select **Join incident** to participate. Each tab has its own participant ID, which stays stable across reloads in that tab. Presence expires after 30 seconds without a heartbeat, and disconnected people leave the active list. The clean demo uses its own room ID, leaving earlier rooms intact.

## Start

Use Node 20 or newer and Docker Desktop. From the starter root:

~~~powershell
npm ci --workspace backend --workspace simulator --workspace protocol --include-workspace-root
Set-Location incident-response
npm ci
npm run local
~~~

Open http://localhost:4173. The launcher starts the starter video container, the starter backend and simulator, and the room app. Existing services are reused. Ctrl+C stops the Node processes started by the launcher. The video container can be stopped with `docker compose stop video` from the starter root.

The starter's control panel is at http://localhost:4000/dashboard. The room is a separate client of the same starter backend and simulator. The original Docker Compose workflow remains available in the starter README.

## Explore

Use **Room options** to start or end an incident. **Invite** copies a room link that another browser can open. The demonstration room includes clearly simulated participants. People can share a map position, select a drone, place a point or area, update an annotation, send a direct or room message, and share a site photo. Messages sent while offline are queued in the current browser session and retried with a stable identifier.

The map uses an attributed Esri World Imagery mosaic cached for the starter's default location. Its georeference is in `public/map-metadata.json`. Other sites need a corresponding mosaic. Video uses the starter's WHEP streams. The simulator controls are separate from the room.

## Validate

Open **Validation**, then select **Run checks**. The browser runner performs the same checks regardless of which product defects are switched on. It collects screenshots, Playwright traces and a JSON report under `artifacts`. It uses two browser contexts, the room API, the socket-derived source view and the simulator snapshot. It temporarily uses the starter's telemetry-drop and video-freeze controls and moves a simulated drone. These checks affect the shared local simulator, so run them on a dedicated local stack.

Three switches deliberately introduce double join, stale telemetry labelled live, and duplicate replay. Turn on a switch, run the checks, and inspect the failed check and evidence. Clear the switches and rerun to verify recovery. The runner never reads the switch values.

For CLI runs use `npm test`. The runner uses installed Chrome or Edge on Windows. Set `CHROME_PATH` to another Chromium executable when needed. A Playwright-installed browser can also be used.

The project download includes reports and screenshots. Full Playwright traces can be generated by running the checker. To package the existing traces with the project, run `python tools/package-project.py --with-traces` from this folder.

## Deliverables

**Submit** opens the review panel with the two-page PDF, speaking guide, silent visual preview and recording studio. Use the guide while recording the live room in Loom, or use **Record your voice** to capture a browser tab and microphone locally. The studio downloads a WebM. Review the recording, upload the PDF and narrated video to a public-link service, and paste their links into the FlytBase portal. The silent preview cannot satisfy the voice requirement.

## Limitations

This is a demonstration. Joining uses a display name and room link. The local JSON record is confined to one process. Device location is requested only when the user selects it. The checks cover selected workflows and a short stability sample, with additional work needed for long-duration load and accessibility. The cached map and local video use the starter’s default setup. The hosted service uses a coordinate grid for a configured live feed until a site map is provided.
