# Appointment Registration & Notification System

A small Node.js application with two interfaces that work together in real time:

| Interface | URL | Purpose |
|---|---|---|
| **Registration / Doctor** | `http://localhost:3000/` | Register patients, generate appointment numbers, list / edit / delete appointments, **call** an appointment, change its status (Waiting → Called → Completed). |
| **Display** | `http://localhost:3000/display` | Shows the currently called appointment (number, patient name, status) and plays a notification sound when a new appointment is called. |

Built with the KeshavSoft libraries **`@keshavsoft/kschema`** (JSON-file CRUD) and **`@keshavsoft/json-to-tag`** (UI), on plain Node.js + HTML/CSS/JavaScript.

---

## Screenshots

**Registration / Doctor interface**

![Registration and doctor interface](docs/screenshots/01-registration-doctor-interface.png)

**Display interface**

![Display interface](docs/screenshots/02-display-interface.png)

---

## Installation & execution

**Prerequisites:** Node.js 18 or newer, npm. (Tested on Node 22.)

```bash
git clone <your-repository-url>
cd appointment-system
npm install        # installs the two KeshavSoft packages and their dependencies
npm start          # starts the server on http://localhost:3000
```

Then open:

1. `http://localhost:3000/` — the Registration / Doctor interface
2. `http://localhost:3000/display` — the Display interface (open on a second window / screen)

Click **🔊 Enable sound** once on the display page (browsers block audio until the page has been clicked).

Optional:

```bash
PORT=4000 npm start   # use another port
npm test              # run the automated end-to-end check (25 assertions)
```

### How to try the workflow (2 minutes)

1. Open both pages side by side. On the display page click **Enable sound**.
2. On the doctor page register a patient (name + 10-digit mobile). An appointment number such as `A-001` is generated and shown.
3. Press **Call** on a row. The display page instantly shows the number and name, flashes, plays a chime and announces it.
4. Press **Complete** (or use the status dropdown) — the display shows the new status.
5. Refresh the display page — the current appointment is recovered from the saved data.

---

## KeshavSoft repositories, libraries and packages used

Source organisation: <https://github.com/keshavsoft>

| Package / repository | Version | Used for | Where |
|---|---|---|---|
| **[`@keshavsoft/kschema`](https://github.com/keshavsoft/kschema)** ([npm](https://www.npmjs.com/package/@keshavsoft/kschema)) | 1.18.x | **CRUD on a JSON file.** `insertGenPk` (auto primary key), `findAll`, `findByPk`, `updateWithChecks`, `deleteWithChecks`, `aggregate`-style reads. Column rules (enum for status, pattern for mobile, primary key) are declared in `schema/appointments.json`. | `src/store.js` |
| **[`@keshavsoft/json-to-tag`](https://github.com/keshavsoft/json-to-tag)** ([npm](https://www.npmjs.com/package/@keshavsoft/json-to-tag)) | 1.13.x | **UI.** Every table row, badge, button, stat chip and the whole display card is described as a JSON spec and compiled to DOM by `buildSpecElement`. No `innerHTML` anywhere. | `public/js/ui.js`, `doctor.js`, `display.js` |
| `json-traversal`, `json-to-tag-validate` | auto-installed | Runtime dependencies of `json-to-tag` (not chosen by me). Served to the browser through an import map. | `package-lock.json` |

**Communication:** I looked through the KeshavSoft organisation / npm scope for a real-time or messaging library and did not find one that fits, so I used the "basic implementation" option: **Server-Sent Events** (`/api/events`) written with Node's built-in `http` module. See *Architecture* for why.

**No additional dependencies were introduced.** `package.json` lists only the two KeshavSoft packages. No Express, no WebSocket package, no bundler, no CSS framework.

### Note about `@keshavsoft/kschema`

The README on npm describes an older API (`table.insert(...)`). The installed version (1.18) exposes `table.query.*` and `table.mutate.*` and needs a schema file per table. I read the package source to get this right. Two behaviours I designed around:

* `loadConfig` needs the keys `DataPath` **and** `SchemaPath`.
* `updateWithChecks` / `deleteWithChecks` match the record field literally named `pk` with strict equality, so the primary-key column is named `pk` and ids are always converted to `Number`.

---

## Architecture

```
┌──────────────────────┐          ┌──────────────────────┐
│ Registration/Doctor  │          │   Display screen     │
│ public/doctor.html   │          │ public/display.html  │
│ js/doctor.js         │          │ js/display.js        │
│ UI = json-to-tag     │          │ UI = json-to-tag     │
└─────────┬────────────┘          └─────────┬────────────┘
          │ REST (fetch)        SSE (EventSource) + REST
          ▼                                 ▲
┌────────────────────────────────────────────────────────┐
│ server.js  — Node `http`                               │
│  • REST API  /api/appointments…                        │
│  • SSE       /api/events  (broadcast on every change)  │
│  • static files + /vendor (json-to-tag ES modules)     │
└─────────┬──────────────────────────────────────────────┘
          ▼
┌────────────────────────────────────────────────────────┐
│ src/store.js  — service layer                          │
│  validation, appointment numbers, call/status rules    │
│  └── @keshavsoft/kschema ──► data/appointments.json    │
│                  schema/appointments.json              │
└────────────────────────────────────────────────────────┘
```

**Flow of a "Call":** doctor presses *Call* → `POST /api/appointments/:id/call` → `store.call()` sets `status = "Called"`, `calledAt = now`, `callCount + 1` through kschema → the server broadcasts a `change` event (`kind: "called"`) to every connected page → the display re-renders, flashes, and plays the chime + voice announcement.

**Key design decisions**

* **Layers:** UI (browser) → HTTP/routes (`server.js`) → business rules (`src/store.js`) → KeshavSoft persistence (kschema). Each file has one job.
* **Single source of truth is the JSON file.** The "current appointment" is *derived* (the appointment with the latest `calledAt`), not stored separately. That is why a browser refresh or server restart recovers it automatically.
* **Server-Sent Events instead of WebSocket.** The display only needs server → browser pushes, SSE is built into browsers (`EventSource`, auto-reconnect), needs zero dependencies, and supports any number of display screens. After every reconnect the page re-syncs from the API so no update is lost.
* **Validation lives in the service layer** (name 2–60 chars, mobile exactly 10 digits, status must be one of three values). kschema's schema also enforces enum/pattern as a second line of defence.
* **Safety:** all dynamic text is set through `textContent` (json-to-tag), so a patient named `<img onerror=…>` is shown as text; request bodies are size-limited; static / vendor file serving blocks path traversal and only whitelists the three browser-side packages.

### Project structure

```
appointment-system/
├── server.js                 HTTP server: REST + SSE + static files
├── src/store.js              Service layer on top of @keshavsoft/kschema
├── schema/appointments.json  kschema table definition (columns, enum, pattern, pk)
├── data/appointments.json    The JSON data file (created automatically)
├── public/
│   ├── doctor.html           Registration / Doctor interface
│   ├── display.html          Display interface
│   ├── css/styles.css
│   └── js/
│       ├── ui.js             json-to-tag helper (spec → DOM)
│       ├── api.js            fetch wrapper + SSE subscription
│       ├── doctor.js         doctor page logic
│       ├── display.js        display page logic
│       └── sound.js          chime (Web Audio) + voice announcement
├── scripts/smoke-test.mjs    End-to-end API / SSE / security check
└── docs/screenshots/         Screenshots of both interfaces
```

### REST API

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/appointments` | List all appointments + counts |
| `POST` | `/api/appointments` | Register `{ name, mobile }` → returns generated `appointmentNumber` |
| `GET` | `/api/appointments/:id` | One appointment |
| `PATCH` | `/api/appointments/:id` | Update `name`, `mobile` and/or `status` |
| `DELETE` | `/api/appointments/:id` | Delete |
| `POST` | `/api/appointments/:id/call` | Call the appointment (sets *Called*, notifies displays) |
| `GET` | `/api/current` | Currently called appointment (used by the display on load/refresh) |
| `GET` | `/api/events` | Server-Sent Events stream |

### Data model (`data/appointments.json`)

```json
{
  "pk": 1,
  "appointmentNumber": "A-001",
  "name": "Anita Sharma",
  "mobile": "9876543210",
  "status": "Waiting",
  "createdAt": "2026-12-12T00:56:10.123Z",
  "calledAt": null,
  "callCount": 0
}
```

---

## Requirements checklist

| Requirement | Done |
|---|---|
| Register a patient with name and mobile number | ✅ |
| Generate an appointment number (`A-001`, `A-002`, …) | ✅ |
| Save appointment details in a JSON file | ✅ `data/appointments.json` via kschema |
| Display registered appointments | ✅ |
| Call an appointment using a button | ✅ (including *Call again*) |
| Update status: Waiting, Called, Completed | ✅ buttons + dropdown |
| Display: currently called appointment, patient name, number | ✅ |
| Display updates when the doctor calls | ✅ real time |
| Display shows the latest status | ✅ |
| Notification sound on new call *(bonus)* | ✅ chime + voice |
| Backend Node.js / Frontend HTML, CSS, JS / JSON storage | ✅ |
| KeshavSoft libraries for CRUD, UI | ✅ kschema, json-to-tag |
| Communication | ✅ basic implementation (SSE) |

**Optional bonus features also implemented:** real-time updates (SSE instead of WebSocket), audio announcements (voice), multiple display screens (open `/display` in as many windows/devices as you like), recovery of the current appointment after a browser refresh.

---

## Testing

`npm test` starts the server on a random port with a temporary data folder and checks 25 things: registration and numbering, validation, JSON persistence, calling and status rules, edit/delete, the SSE stream, static/vendor files and path-traversal protection. The UI was additionally exercised in Chrome (register → call → display updates → refresh recovery) with no console errors other than the intentional validation `400`.

## Limitations / possible next steps

* A single JSON file is fine for one clinic but is not meant for concurrent multi-process writes.
* No authentication — intended to run on a trusted clinic network.
* Mobile validation expects a 10-digit number (Indian format); change `schema/appointments.json` and `src/store.js` for other formats.
* Voice announcements depend on the browser's built-in speech voices.
