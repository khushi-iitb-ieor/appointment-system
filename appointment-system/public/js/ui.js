/**
 * Thin helper over @keshavsoft/json-to-tag.
 *
 * json-to-tag compiles a plain JSON spec ({ tagName, classList, attributes,
 * properties, textContent, children }) into real DOM nodes. `h()` just makes
 * writing those specs shorter. Text always goes through textContent, so
 * patient names are never interpreted as HTML (no XSS).
 */
import { buildSpecElement } from "@keshavsoft/json-to-tag";

/** Build a spec object. children may be specs, strings or null/false (skipped). */
export const spec = (tagName, opts = {}, children = []) => {
  const { class: classList, text, attrs, props } = opts;
  const out = { tagName };
  if (classList) out.classList = classList;
  if (text !== undefined) out.textContent = String(text);
  if (attrs) out.attributes = attrs;
  if (props) out.properties = props;
  const kids = children.filter(Boolean);
  if (kids.length) out.children = kids;
  return out;
};

/** Build a live DOM element from a spec. */
export const render = (inSpec) => buildSpecElement({ inSpec });

/** Replace all children of `container` with the rendered specs. */
export const mount = (container, specs) => {
  container.replaceChildren(...specs.map(render));
};

export const statusBadge = (status) =>
  spec("span", { class: `badge badge-${status.toLowerCase()}`, text: status });

export const formatTime = (iso) =>
  iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—";
