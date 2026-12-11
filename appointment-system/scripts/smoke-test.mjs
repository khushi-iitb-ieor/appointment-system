/**
 * End-to-end smoke test. Starts the server on a throw-away port with a
 * temporary data folder, walks the full workflow through the HTTP API and
 * checks the live SSE channel. Run with:  npm test
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 3900 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = mkdtempSync(path.join(tmpdir(), "appt-test-"));

const server = spawn(process.execPath, ["server.js"], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir },
  stdio: ["ignore", "pipe", "inherit"],
});

const waitUp = async () => {
  for (let i = 0; i < 50; i++) {
    try { await fetch(`${BASE}/api/current`); return; } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  throw new Error("Server did not start");
};

const call = async (method, url, body) => {
  const res = await fetch(BASE + url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
};

let passed = 0;
const check = (label, fn) => { fn(); passed++; console.log(`  ✓ ${label}`); };

try {
  await waitUp();
  console.log("Running smoke test against", BASE);

  // live channel
  const events = [];
  const sse = await fetch(`${BASE}/api/events`);
  const reader = sse.body.getReader();
  (async () => {
    const decoder = new TextDecoder();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      for (const m of decoder.decode(value).matchAll(/data: (.+)/g)) events.push(JSON.parse(m[1]));
    }
  })().catch(() => {});

  // register
  let r = await call("POST", "/api/appointments", { name: "  Anita   Sharma ", mobile: "98765 43210" });
  check("register returns 201 with generated number A-001", () => {
    assert.equal(r.status, 201);
    assert.equal(r.body.appointment.appointmentNumber, "A-001");
    assert.equal(r.body.appointment.name, "Anita Sharma");
    assert.equal(r.body.appointment.mobile, "9876543210");
    assert.equal(r.body.appointment.status, "Waiting");
  });
  r = await call("POST", "/api/appointments", { name: "Ravi Kumar", mobile: "9123456780" });
  check("second appointment gets A-002", () => assert.equal(r.body.appointment.appointmentNumber, "A-002"));

  // validation
  r = await call("POST", "/api/appointments", { name: "X", mobile: "123" });
  check("invalid input rejected with 400", () => assert.equal(r.status, 400));
  r = await call("POST", "/api/appointments", { name: "Valid Name", mobile: "12345abcde" });
  check("non-numeric mobile rejected", () => assert.equal(r.status, 400));

  // persisted to JSON file
  const file = JSON.parse(readFileSync(path.join(dataDir, "appointments.json"), "utf8"));
  check("records are saved in the JSON file", () => {
    assert.equal(file.length, 2);
    assert.equal(file[0].appointmentNumber, "A-001");
  });

  // read
  r = await call("GET", "/api/appointments");
  check("list returns both appointments with stats", () => {
    assert.equal(r.body.appointments.length, 2);
    assert.deepEqual(r.body.stats, { total: 2, waiting: 2, called: 0, completed: 0 });
  });
  r = await call("GET", "/api/current");
  check("no current appointment before any call", () => assert.equal(r.body.current, null));

  // call
  await new Promise((res) => setTimeout(res, 20));
  r = await call("POST", "/api/appointments/1/call");
  check("call sets status Called and stamps calledAt", () => {
    assert.equal(r.body.appointment.status, "Called");
    assert.ok(r.body.appointment.calledAt);
    assert.equal(r.body.appointment.callCount, 1);
  });
  r = await call("GET", "/api/current");
  check("display endpoint returns the called appointment", () => assert.equal(r.body.current.appointmentNumber, "A-001"));

  await new Promise((res) => setTimeout(res, 20));
  await call("POST", "/api/appointments/2/call");
  r = await call("GET", "/api/current");
  check("calling another appointment replaces the current one", () => assert.equal(r.body.current.appointmentNumber, "A-002"));

  // status update
  r = await call("PATCH", "/api/appointments/2", { status: "Completed" });
  check("status can be changed to Completed", () => assert.equal(r.body.appointment.status, "Completed"));
  r = await call("PATCH", "/api/appointments/2", { status: "Bogus" });
  check("invalid status rejected", () => assert.equal(r.status, 400));
  r = await call("POST", "/api/appointments/2/call");
  check("a completed appointment cannot be called again (409)", () => assert.equal(r.status, 409));
  r = await call("GET", "/api/current");
  check("current shows latest status (Completed) after refresh", () => assert.equal(r.body.current.status, "Completed"));

  // edit + delete
  r = await call("PATCH", "/api/appointments/1", { name: "Anita S", mobile: "9000000001" });
  check("name and mobile can be edited", () => assert.equal(r.body.appointment.name, "Anita S"));
  r = await call("DELETE", "/api/appointments/1");
  check("delete removes the appointment", () => assert.equal(r.status, 200));
  r = await call("GET", "/api/appointments/1");
  check("deleted appointment returns 404", () => assert.equal(r.status, 404));
  r = await call("POST", "/api/appointments", { name: "Third Patient", mobile: "9000000002" });
  check("new appointment after delete gets a fresh number (A-003)", () => assert.equal(r.body.appointment.appointmentNumber, "A-003"));

  // live events
  await new Promise((res) => setTimeout(res, 200));
  check("SSE delivered change events incl. 'called'", () => {
    assert.ok(events.length >= 6, `expected >=6 events, got ${events.length}`);
    assert.ok(events.some((e) => e.kind === "called" && e.appointment.appointmentNumber === "A-001"));
    assert.ok(events.every((e) => "current" in e && "stats" in e));
  });

  // static pages + vendor modules + security
  for (const [url, needle] of [
    ["/", "Register patient"],
    ["/display", "Now Calling"],
    ["/vendor/@keshavsoft/json-to-tag/src/index.js", "v13"],
    ["/vendor/json-traversal/src/index.js", "export"],
  ]) {
    const res = await fetch(BASE + url);
    const text = await res.text();
    check(`GET ${url} → 200`, () => { assert.equal(res.status, 200); assert.ok(text.includes(needle)); });
  }
  const blocked = await fetch(`${BASE}/vendor/..%2f..%2fserver.js`);
  check("path traversal via /vendor is blocked", () => assert.ok([403, 404].includes(blocked.status)));
  const blocked2 = await fetch(`${BASE}/vendor/express/package.json`);
  check("non-whitelisted vendor package is blocked", () => assert.equal(blocked2.status, 403));

  console.log(`\nAll ${passed} checks passed.`);
} catch (err) {
  console.error("\nSMOKE TEST FAILED:", err.message);
  process.exitCode = 1;
} finally {
  server.kill();
  rmSync(dataDir, { recursive: true, force: true });
}
