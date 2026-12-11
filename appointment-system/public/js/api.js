/** Small fetch wrapper + live-update subscription shared by both interfaces. */

const request = async (url, options = {}) => {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
};

export const api = {
  list: () => request("/api/appointments"),
  current: () => request("/api/current"),
  register: (body) => request("/api/appointments", { method: "POST", body }),
  update: (pk, body) => request(`/api/appointments/${pk}`, { method: "PATCH", body }),
  call: (pk) => request(`/api/appointments/${pk}/call`, { method: "POST" }),
  remove: (pk) => request(`/api/appointments/${pk}`, { method: "DELETE" }),
};

/**
 * Subscribe to server pushes (Server-Sent Events).
 * EventSource reconnects automatically; `onStatus(true|false)` reports the link
 * state and every (re)connect triggers `onReconnect` so the page can resync.
 */
export const subscribe = ({ onChange, onStatus = () => {}, onReconnect = () => {} }) => {
  const source = new EventSource("/api/events");
  source.addEventListener("open", () => {
    onStatus(true);
    onReconnect();
  });
  source.addEventListener("error", () => onStatus(false));
  source.addEventListener("change", (event) => onChange(JSON.parse(event.data)));
  return source;
};
