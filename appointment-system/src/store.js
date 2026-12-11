/**
 * Data layer.
 *
 * All persistence goes through @keshavsoft/kschema (a schema-driven,
 * file-based JSON database). Records live in data/appointments.json and the
 * column rules (enum / pattern / primary key) live in schema/appointments.json.
 *
 * Notes about kschema v18 that shape this file:
 *  - loadConfig() needs the keys `DataPath` and `SchemaPath`.
 *  - The primary-key column is named `pk`; update/delete match `record.pk`
 *    with strict equality, so pk values must always be passed as Numbers.
 *  - Input validation that must also work for *partial* updates (like
 *    `{ status: "Called" }`) is therefore done here, in the service layer.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { kschema } from "@keshavsoft/kschema";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_PATH = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, "data");
const SCHEMA_PATH = path.join(ROOT, "schema");
const TABLE_NAME = "appointments";

export const STATUSES = ["Waiting", "Called", "Completed"];

fs.mkdirSync(DATA_PATH, { recursive: true });
const dataFile = path.join(DATA_PATH, `${TABLE_NAME}.json`);
if (!fs.existsSync(dataFile)) fs.writeFileSync(dataFile, "[]\n");

kschema.loadConfig({ DataPath: DATA_PATH, SchemaPath: SCHEMA_PATH });
const table = kschema.table(TABLE_NAME);

/** Error carrying an HTTP status so the server can map it directly. */
export class AppError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

// ---------- validation helpers ----------
const cleanName = (value) => {
  const name = String(value ?? "").trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 60) {
    throw new AppError("Patient name must be 2 to 60 characters.");
  }
  return name;
};

const cleanMobile = (value) => {
  const mobile = String(value ?? "").replace(/[\s-]/g, "");
  if (!/^[0-9]{10}$/.test(mobile)) {
    throw new AppError("Mobile number must be exactly 10 digits.");
  }
  return mobile;
};

const cleanStatus = (value) => {
  if (!STATUSES.includes(value)) {
    throw new AppError(`Status must be one of: ${STATUSES.join(", ")}.`);
  }
  return value;
};

const toPk = (value) => {
  const pk = Number(value);
  if (!Number.isInteger(pk) || pk < 1) throw new AppError("Invalid appointment id.");
  return pk;
};

const formatNumber = (pk) => `A-${String(pk).padStart(3, "0")}`;

// ---------- queries ----------
export const list = () => table.query.findAll();

export const get = (value) => {
  const row = table.query.findByPk(toPk(value));
  if (!row) throw new AppError("Appointment not found.", 404);
  return row;
};

/** The most recently called appointment (survives restarts and refreshes). */
export const current = () => {
  const called = list().filter((a) => a.calledAt);
  if (called.length === 0) return null;
  called.sort((a, b) => b.calledAt.localeCompare(a.calledAt) || b.pk - a.pk);
  return called[0];
};

export const stats = () => {
  const rows = list();
  const count = (s) => rows.filter((a) => a.status === s).length;
  return {
    total: rows.length,
    waiting: count("Waiting"),
    called: count("Called"),
    completed: count("Completed"),
  };
};

// ---------- mutations ----------
export const register = ({ name, mobile }) => {
  const record = {
    name: cleanName(name),
    mobile: cleanMobile(mobile),
    status: "Waiting",
    createdAt: new Date().toISOString(),
    calledAt: null,
    callCount: 0,
  };
  const inserted = table.mutate.insertGenPk(record); // auto-generates pk
  return table.mutate.updateWithChecks(inserted.pk, {
    appointmentNumber: formatNumber(inserted.pk),
  });
};

export const update = (value, { name, mobile, status }) => {
  const existing = get(value);
  const changes = {};
  if (name !== undefined) changes.name = cleanName(name);
  if (mobile !== undefined) changes.mobile = cleanMobile(mobile);
  if (status !== undefined) changes.status = cleanStatus(status);
  if (Object.keys(changes).length === 0) {
    throw new AppError("Nothing to update.");
  }
  return table.mutate.updateWithChecks(existing.pk, changes);
};

/** Doctor presses "Call": marks the appointment Called and stamps the time. */
export const call = (value) => {
  const existing = get(value);
  if (existing.status === "Completed") {
    throw new AppError("This appointment is already completed.", 409);
  }
  return table.mutate.updateWithChecks(existing.pk, {
    status: "Called",
    calledAt: new Date().toISOString(),
    callCount: (existing.callCount || 0) + 1,
  });
};

export const remove = (value) => {
  const existing = get(value);
  return table.mutate.deleteWithChecks(existing.pk);
};
