/** Registration / Doctor interface. */
import { api, subscribe } from "./api.js";
import { spec, mount, statusBadge, formatTime } from "./ui.js";

const STATUSES = ["Waiting", "Called", "Completed"];

const els = {
  form: document.getElementById("appointment-form"),
  name: document.getElementById("name"),
  mobile: document.getElementById("mobile"),
  submit: document.getElementById("submit-btn"),
  cancelEdit: document.getElementById("cancel-edit"),
  formTitle: document.getElementById("form-title"),
  lastRegistered: document.getElementById("last-registered"),
  body: document.getElementById("appointments-body"),
  empty: document.getElementById("empty-state"),
  stats: document.getElementById("stats"),
  toast: document.getElementById("toast"),
};

let appointments = [];
let editingPk = null;
let toastTimer = null;

// ---------- feedback ----------
const showToast = (message, isError = false) => {
  els.toast.textContent = message;
  els.toast.className = `toast ${isError ? "toast-error" : "toast-ok"}`;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (els.toast.hidden = true), 3500);
};

// ---------- rendering (specs are compiled to DOM by @keshavsoft/json-to-tag) ----------
const actionButton = (action, pk, label, variant) =>
  spec("button", {
    class: `btn btn-sm ${variant}`,
    text: label,
    attrs: { type: "button", "data-action": action, "data-pk": pk },
  });

const statusSelect = (appointment) =>
  spec(
    "select",
    {
      class: "status-select",
      attrs: { "data-action": "status", "data-pk": appointment.pk, "aria-label": "Change status" },
    },
    STATUSES.map((status) =>
      spec("option", {
        text: status,
        attrs: { value: status, ...(status === appointment.status ? { selected: true } : {}) },
      })
    )
  );

const rowSpec = (a) => {
  const callLabel = a.status === "Called" ? "Call again" : "Call";
  return spec("tr", { class: `row-${a.status.toLowerCase()}` }, [
    spec("td", { class: "num", text: a.appointmentNumber }),
    spec("td", { text: a.name }),
    spec("td", { text: a.mobile }),
    spec("td", { text: formatTime(a.createdAt) }),
    spec("td", {}, [statusBadge(a.status), statusSelect(a)]),
    spec("td", {}, [
      spec("div", { class: "actions" }, [
        a.status !== "Completed" ? actionButton("call", a.pk, callLabel, "btn-call") : null,
        a.status === "Called" ? actionButton("complete", a.pk, "Complete", "btn-ok") : null,
        actionButton("edit", a.pk, "Edit", "btn-ghost"),
        actionButton("delete", a.pk, "Delete", "btn-danger"),
      ]),
    ]),
  ]);
};

const renderStats = (stats) => {
  const chip = (label, value, cls) =>
    spec("span", { class: `chip ${cls}` }, [spec("strong", { text: value }), ` ${label}`]);
  mount(els.stats, [
    chip("Total", stats.total, ""),
    chip("Waiting", stats.waiting, "chip-waiting"),
    chip("Called", stats.called, "chip-called"),
    chip("Completed", stats.completed, "chip-completed"),
  ]);
};

const renderTable = () => {
  // Newest-called first isn't needed; queue order = registration order.
  const sorted = [...appointments].sort((a, b) => a.pk - b.pk);
  mount(els.body, sorted.map(rowSpec));
  els.empty.hidden = sorted.length > 0;
  renderStats({
    total: appointments.length,
    waiting: appointments.filter((a) => a.status === "Waiting").length,
    called: appointments.filter((a) => a.status === "Called").length,
    completed: appointments.filter((a) => a.status === "Completed").length,
  });
};

const refresh = async () => {
  try {
    appointments = (await api.list()).appointments;
    renderTable();
  } catch (err) {
    showToast(err.message, true);
  }
};

// ---------- form: register / edit ----------
const resetForm = () => {
  editingPk = null;
  els.form.reset();
  els.formTitle.textContent = "Register patient";
  els.submit.textContent = "Register & generate number";
  els.cancelEdit.hidden = true;
};

const startEdit = (pk) => {
  const a = appointments.find((x) => x.pk === pk);
  if (!a) return;
  editingPk = pk;
  els.name.value = a.name;
  els.mobile.value = a.mobile;
  els.formTitle.textContent = `Edit ${a.appointmentNumber}`;
  els.submit.textContent = "Save changes";
  els.cancelEdit.hidden = false;
  els.name.focus();
};

els.cancelEdit.addEventListener("click", resetForm);

els.form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const payload = { name: els.name.value, mobile: els.mobile.value };
  els.submit.disabled = true;
  try {
    if (editingPk === null) {
      const { appointment } = await api.register(payload);
      mount(els.lastRegistered, [
        spec("span", { text: "Appointment number generated" }),
        spec("strong", { class: "big-number", text: appointment.appointmentNumber }),
        spec("span", { class: "muted", text: `${appointment.name} · ${appointment.mobile}` }),
      ]);
      els.lastRegistered.hidden = false;
      showToast(`Registered ${appointment.name} as ${appointment.appointmentNumber}`);
    } else {
      const { appointment } = await api.update(editingPk, payload);
      showToast(`Updated ${appointment.appointmentNumber}`);
    }
    resetForm();
    els.name.focus();
    await refresh();
  } catch (err) {
    showToast(err.message, true);
  } finally {
    els.submit.disabled = false;
  }
});

// ---------- table actions (event delegation) ----------
els.body.addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const pk = Number(button.dataset.pk);
  try {
    switch (button.dataset.action) {
      case "call": {
        const { appointment } = await api.call(pk);
        showToast(`Calling ${appointment.appointmentNumber} — ${appointment.name}`);
        break;
      }
      case "complete":
        await api.update(pk, { status: "Completed" });
        showToast("Marked as completed");
        break;
      case "edit":
        startEdit(pk);
        return;
      case "delete": {
        const a = appointments.find((x) => x.pk === pk);
        if (!window.confirm(`Delete ${a?.appointmentNumber ?? "this appointment"} (${a?.name ?? ""})?`)) return;
        await api.remove(pk);
        if (editingPk === pk) resetForm();
        showToast("Appointment deleted");
        break;
      }
    }
    await refresh();
  } catch (err) {
    showToast(err.message, true);
    await refresh();
  }
});

els.body.addEventListener("change", async (event) => {
  const select = event.target.closest("select[data-action='status']");
  if (!select) return;
  try {
    await api.update(Number(select.dataset.pk), { status: select.value });
    showToast(`Status set to ${select.value}`);
  } catch (err) {
    showToast(err.message, true);
  }
  await refresh();
});

// ---------- live updates (other doctor tabs / other devices) ----------
subscribe({ onChange: refresh, onReconnect: refresh });
refresh();
