/** Display interface: shows the currently called appointment in real time. */
import { api, subscribe } from "./api.js";
import { spec, mount, statusBadge, formatTime } from "./ui.js";
import { enableSound, isSoundReady, setVoiceEnabled, notify } from "./sound.js";

const els = {
  current: document.getElementById("current"),
  nextList: document.getElementById("next-list"),
  soundBtn: document.getElementById("sound-btn"),
  voice: document.getElementById("voice"),
  link: document.getElementById("link-state"),
};

let currentAppointment = null;

// ---------- rendering ----------
const renderCurrent = (appointment, { flash = false } = {}) => {
  if (!appointment) {
    mount(els.current, [
      spec("p", { class: "current-label", text: "No appointment called yet" }),
      spec("p", { class: "current-name muted", text: "Waiting for the doctor…" }),
    ]);
    els.current.className = "current-card";
    return;
  }
  mount(els.current, [
    spec("p", { class: "current-label", text: "Appointment number" }),
    spec("p", { class: "current-number", text: appointment.appointmentNumber }),
    spec("p", { class: "current-name", text: appointment.name }),
    spec("div", { class: "current-meta" }, [
      statusBadge(appointment.status),
      spec("span", { class: "muted", text: `Called at ${formatTime(appointment.calledAt)}` }),
    ]),
  ]);
  els.current.className = `current-card status-${appointment.status.toLowerCase()}${flash ? " flash" : ""}`;
};

const renderNext = (appointments) => {
  const waiting = appointments
    .filter((a) => a.status === "Waiting")
    .sort((a, b) => a.pk - b.pk)
    .slice(0, 6);
  if (waiting.length === 0) {
    mount(els.nextList, [spec("li", { class: "next-empty", text: "Nobody is waiting" })]);
    return;
  }
  mount(
    els.nextList,
    waiting.map((a) =>
      spec("li", {}, [
        spec("strong", { text: a.appointmentNumber }),
        spec("span", { text: a.name }),
      ])
    )
  );
};

const loadQueue = async () => {
  try {
    renderNext((await api.list()).appointments);
  } catch {
    /* the next list is a nice-to-have; ignore transient errors */
  }
};

/** Initial load and after a reconnect: recover the current call after a browser refresh. */
const resync = async () => {
  try {
    const { current } = await api.current();
    currentAppointment = current;
    renderCurrent(current);
  } catch {
    /* will retry on the next event / reconnect */
  }
  await loadQueue();
};

// ---------- live updates ----------
subscribe({
  onStatus: (online) => {
    els.link.textContent = online ? "● Live" : "● Reconnecting…";
    els.link.className = `link-state ${online ? "link-on" : "link-off"}`;
  },
  onReconnect: resync,
  onChange: ({ kind, appointment, current }) => {
    const newCall =
      kind === "called" &&
      appointment &&
      (!currentAppointment ||
        currentAppointment.pk !== appointment.pk ||
        currentAppointment.callCount !== appointment.callCount);

    currentAppointment = current;
    renderCurrent(current, { flash: newCall });
    if (newCall) notify(appointment); // sound + voice only when a NEW call arrives
    loadQueue();
  },
});

// ---------- sound controls ----------
els.voice.addEventListener("change", () => setVoiceEnabled(els.voice.checked));

els.soundBtn.addEventListener("click", async () => {
  const ok = await enableSound();
  els.soundBtn.textContent = ok ? "🔊 Sound on (test)" : "Sound unavailable";
});

if (!isSoundReady()) els.soundBtn.classList.add("pulse");
els.soundBtn.addEventListener("click", () => els.soundBtn.classList.remove("pulse"));

resync();
