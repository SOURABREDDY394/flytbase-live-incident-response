# Live Incident Response

A collaborative incident workspace built on the FlytBase Cockpit starter kit. Responders can inspect drone telemetry, coordinate on a shared map, exchange messages and review the incident timeline.

[Open the live workspace](https://flytbase-live-incident-response-two.vercel.app/) · [Design document (PDF)](incident-response/artifacts/FlytBase-Design.pdf) · [Walkthrough guide](incident-response/artifacts/Loom-Walkthrough.txt)

![Live incident workspace](incident-response/artifacts/FlytBase-Workspace.png)

## Try the workspace

1. Open the live workspace and inspect the data-source indicator. The hosted demo uses a server-timed simulation and bundled camera clips.
2. Select **Join incident** and enter a display name. Open the invite link in another tab or browser and join with a second name.
3. Select a drone to inspect its camera and telemetry. Expand **All fields** for individual field timestamps and freshness.
4. Use the map to inspect aircraft, share a position or add an annotation. Use communications to send a room message or a direct message.
5. Open **Validation** and run the checks. Enable an injected fault to see the affected check fail, then clear it and run again.

Each tab has its own participant identity, which survives a reload in that tab. The demo includes simulated participants. Room links and display names are intended for demonstration use.

## What is included

| Area | Behavior |
| --- | --- |
| Shared room | Start or end an incident, invite participants, see active presence and exchange room or direct messages. |
| Map | Select aircraft, follow the selected drone and share points or areas with the room. |
| Drone details | Inspect camera availability and telemetry freshness separately, including individual field timestamps. |
| Recovery | Queue messages while disconnected and retry with stable IDs after reconnecting. |
| History | Review room activity and optionally include telemetry checkpoints. |
| Validation | Exercise six checks and demonstrate three deliberately injected defects. |

## Architecture

```text
Browser workspace ── room transport ── room service ── Redis
                                           │
                                    telemetry source
                                           │
                           hosted simulator / optional socket adapter
```

The hosted service shares room state and ordered events through Redis. Notifications propagate updates between instances, with periodic reconciliation as a fallback. The local application can connect to the starter backend and simulator through Socket.IO. The source indicator makes the active mode visible.

The optional FlytBase socket adapter is configurable, but no real tenant was available for verification. Connecting a production feed requires approved credentials, access controls and an appropriate deployment.

## Validation

The three fault switches cover **double join**, **stale telemetry shown as live** and **duplicate replay after reconnect**. The checker evaluates observed behavior independently of the switch values. With faults off, the expected result is **6/6**.

The hosted browser checker compares the workspace with room and source views. The local Playwright suite additionally compares the starter socket-derived view and simulator snapshot, and collects screenshots and traces. Run it against a dedicated local stack because it changes simulator controls.

## Run locally

### Starter integration

Install Node.js 20 or newer and start Docker Desktop. From the repository root, run

```powershell
npm ci --workspace backend --workspace simulator --workspace protocol --include-workspace-root
Set-Location incident-response
npm ci
npm run local
```

Open [http://localhost:4173](http://localhost:4173). The starter control panel is at [http://localhost:4000/dashboard](http://localhost:4000/dashboard). The launcher starts the required starter services and reuses existing ones. Press Ctrl+C to stop the Node processes it started. From the repository root, use `docker compose stop video` to stop the video container if needed.

Run `npm test` from `incident-response` for the local browser suite. Install a Playwright Chromium browser or set `CHROME_PATH` to an installed Chromium executable if the runner cannot find one.

### Shared service

For Redis-backed development and cross-instance testing, see the [technical guide](incident-response/README.md). The hosted build uses Redis configuration supplied through environment variables. Keep credentials out of source control.

## Review materials

- [Two-page design document](incident-response/artifacts/FlytBase-Design.pdf)
- [Loom speaking guide](incident-response/artifacts/Loom-Walkthrough.txt)
- [Silent walkthrough preview](incident-response/artifacts/FlytBase-Walkthrough-Draft.mp4) — visual reference only; record your own narration for submission.
- [Technical guide](incident-response/README.md) and [original starter instructions](STARTER-README.md)

## Scope and limitations

This is an assignment prototype. The hosted demo uses simulated telemetry and video. Display-name joining and room links do not provide production authentication or authorization. History is bounded, and long-duration load, accessibility and real-tenant integration need further validation. Avoid entering private operational data.
