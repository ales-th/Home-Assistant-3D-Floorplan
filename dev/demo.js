// Browser-only demo harness for the 3D Floorplan card.
// Mocks the small slice of the Home Assistant frontend API the card uses and
// builds demo entities from the HA_Meta block inside the served GLB model.

const ICONS = {
  "mdi:lightbulb": "💡",
  "mdi:door": "🚪",
  "mdi:window-shutter": "🪟",
  "mdi:eye": "👁",
  "mdi:devices": "📺",
  "mdi:thermometer": "🌡",
  "mdi:speaker": "🔊",
  "mdi:toggle-switch": "🎚",
  "mdi:checkbox-marked-circle-outline": "●",
  "mdi:floor-plan": "▦",
  "mdi:home-floor-1": "⌂",
  "mdi:lightning-bolt": "⚡",
  "mdi:shape": "◆",
};

class DemoHaCard extends HTMLElement {
  connectedCallback() {
    // Card CSS lives in the card's shadow root, so host defaults must be inline.
    this.style.display = "block";
    this.style.background = "var(--card-background-color, #1c1c1e)";
    this.style.color = "var(--primary-text-color, #e5e7eb)";
    this.style.borderRadius = "var(--ha-card-border-radius, 0)";
    this.style.overflow = "hidden";
  }
}
class DemoHaIcon extends HTMLElement {
  static get observedAttributes() {
    return ["icon"];
  }
  connectedCallback() {
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    this._render();
  }
  attributeChangedCallback() {
    this._render();
  }
  _render() {
    if (!this.shadowRoot) return;
    const icon = this.getAttribute("icon") || "";
    const glyph = ICONS[icon] || "●";
    this.shadowRoot.innerHTML = `<span style="display:inline-flex;align-items:center;justify-content:center;font-size:var(--mdc-icon-size,16px);line-height:1;color:currentColor">${glyph}</span>`;
  }
}
class DemoHaIconPicker extends HTMLElement {
  static get observedAttributes() {
    return ["value"];
  }
  connectedCallback() {
    if (this.shadowRoot) return;
    this.style.display = "block";
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML = `
      <style>
        input {
          box-sizing: border-box;
          width: 100%;
          min-height: 28px;
          border: 1px solid rgba(255,255,255,0.2);
          border-radius: 6px;
          background: #111827;
          color: #e5e7eb;
          font: inherit;
          font-size: 12px;
          padding: 3px 7px;
        }
      </style>
      <input part="input" type="text" placeholder="mdi:..." />
    `;
    const input = root.querySelector("input");
    input.value = this.getAttribute("value") || "";
    input.addEventListener("input", () => {
      this.setAttribute("value", input.value);
      this.dispatchEvent(new CustomEvent("value-changed", { detail: { value: input.value }, bubbles: true, composed: true }));
    });
    input.addEventListener("change", () => {
      this.dispatchEvent(new CustomEvent("value-changed", { detail: { value: input.value }, bubbles: true, composed: true }));
    });
  }
  attributeChangedCallback(_name, _oldValue, newValue) {
    const input = this.shadowRoot?.querySelector("input");
    if (input && input.value !== (newValue || "")) input.value = newValue || "";
  }
}

if (!customElements.get("ha-card")) customElements.define("ha-card", DemoHaCard);
if (!customElements.get("ha-icon")) customElements.define("ha-icon", DemoHaIcon);
if (!customElements.get("ha-icon-picker")) customElements.define("ha-icon-picker", DemoHaIconPicker);

function showError(message) {
  const box = document.getElementById("dev-error");
  box.textContent = message;
  box.style.display = "grid";
}

function readGlbMetadata(buffer) {
  const view = new DataView(buffer);
  if (view.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67) throw new Error("Not a GLB file");
  const jsonLength = view.getUint32(12, true);
  const jsonType = view.getUint32(16, true);
  if (jsonType !== 0x4e4f534a) throw new Error("GLB JSON chunk missing");
  const jsonBytes = new Uint8Array(buffer, 20, jsonLength);
  const doc = JSON.parse(new TextDecoder("utf-8").decode(jsonBytes).replace(/\0+$/, ""));
  const metaNode = (doc.nodes || []).find((node) => node?.name === "HA_Meta");
  const meta = metaNode?.extras?.ha;
  if (!meta) throw new Error("The model has no HA_Meta node");
  return typeof meta === "string" ? JSON.parse(meta) : meta;
}

function makeState(entityId, state, attributes = {}) {
  const now = new Date().toISOString();
  return {
    entity_id: entityId,
    state,
    attributes,
    last_changed: now,
    last_updated: now,
    context: { id: "dev", parent_id: null, user_id: null },
  };
}

function buildDemo(meta) {
  const states = {};
  const entityRegistry = [];
  const areas = meta.rooms.map((room) => ({ area_id: room.id, name: room.name }));
  const bindings = {};
  const roomAreas = {};
  for (const room of meta.rooms) roomAreas[room.id] = room.id;

  const addEntity = (entityId, state, attributes, areaId) => {
    states[entityId] = makeState(entityId, state, attributes);
    entityRegistry.push({
      entity_id: entityId,
      area_id: areaId || null,
      platform: "demo",
      name: attributes.friendly_name || entityId,
      original_name: attributes.friendly_name || entityId,
    });
  };

  for (const control of meta.controls || []) {
    if (!control?.id) continue;
    const room = control.room || "";
    if (control.role === "light") {
      const entityId = `light.${control.id}`;
      addEntity(entityId, states[entityId]?.state === "off" ? "off" : "on", {
        friendly_name: control.name || control.id,
        brightness: 190,
        color_temp_kelvin: 3000,
      }, room);
      bindings[control.id] = entityId;
    } else if (control.role === "cover") {
      const entityId = `cover.${control.id}`;
      // Start doors/slide closed so toggling in the demo shows the motion.
      addEntity(entityId, "closed", {
        friendly_name: control.name || control.id,
        current_position: 0,
      }, room);
      bindings[control.id] = entityId;
    } else if (control.role === "device") {
      const domains = Array.isArray(control.domains) ? control.domains : [];
      const domain = domains.find((value) => ["media_player", "switch", "light", "fan", "remote"].includes(value)) || "switch";
      const entityId = `${domain}.${control.id}`;
      addEntity(entityId, "off", { friendly_name: control.name || control.id }, room);
      bindings[control.id] = entityId;
    } else if (control.role === "sensor") {
      const entityId = `sensor.${control.id}`;
      addEntity(entityId, "21.5", {
        friendly_name: control.name || control.id,
        unit_of_measurement: "°C",
      }, room);
      bindings[control.id] = entityId;
    }
  }

  return { states, entityRegistry, areas, bindings, roomAreas };
}

async function main() {
  const params = new URLSearchParams(window.location.search);
  const modelFile = params.get("model") === "home" ? "home.glb" : "home_full.glb";
  const modelUrl = `/local/floorplans/${modelFile}`;

  const response = await fetch(modelUrl);
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Could not load ${modelUrl} (${response.status}).\n${detail}`);
  }
  const meta = readGlbMetadata(await response.arrayBuffer());
  const demo = buildDemo(meta);

  const hass = {
    states: demo.states,
    user: { is_admin: true, name: "Dev preview", id: "dev" },
    callWS: async (message) => {
      if (message?.type === "config/entity_registry/list") return demo.entityRegistry;
      if (message?.type === "config/device_registry/list") return [];
      if (message?.type === "config/area_registry/list") return demo.areas;
      return [];
    },
    callService: async (domain, service, data = {}) => {
      applyService(domain, service, data);
    },
  };

  function publish() {
    // New object reference triggers the card's hass setter, like Home Assistant does.
    card.hass = { ...hass, states: { ...demo.states } };
    updateStatus();
  }

  function setEntityState(entityId, patch) {
    const current = demo.states[entityId];
    if (!current) return;
    demo.states[entityId] = {
      ...current,
      ...patch,
      attributes: { ...current.attributes, ...(patch.attributes || {}) },
      last_changed: new Date().toISOString(),
      last_updated: new Date().toISOString(),
    };
  }

  function applyService(domain, service, data) {
    const ids = data?.entity_id
      ? Array.isArray(data.entity_id)
        ? data.entity_id
        : [data.entity_id]
      : [];
    for (const item of ids) {
      const entityId = String(item);
      const state = demo.states[entityId];
      if (!state) continue;
      if (service === "toggle") {
        if (entityId.startsWith("cover.")) {
          const open = String(state.state) === "open";
          setEntityState(entityId, open
            ? { state: "closed", attributes: { current_position: 0 } }
            : { state: "open", attributes: { current_position: 100 } });
        } else {
          setEntityState(entityId, { state: String(state.state) === "on" ? "off" : "on" });
        }
      } else if (["turn_on", "open_cover"].includes(service)) {
        if (entityId.startsWith("cover.")) setEntityState(entityId, { state: "open", attributes: { current_position: 100 } });
        else setEntityState(entityId, { state: "on" });
      } else if (["turn_off", "close_cover"].includes(service)) {
        if (entityId.startsWith("cover.")) setEntityState(entityId, { state: "closed", attributes: { current_position: 0 } });
        else setEntityState(entityId, { state: "off" });
      } else if (service === "set_cover_position") {
        const position = Math.max(0, Math.min(100, Number(data.position ?? 50)));
        setEntityState(entityId, {
          state: position > 0 ? "open" : "closed",
          attributes: { current_position: position },
        });
      }
    }
    publish();
  }

  function updateStatus() {
    const status = document.getElementById("dev-status");
    if (!status) return;
    const lights = Object.keys(demo.states).filter((id) => id.startsWith("light."));
    const onLights = lights.filter((id) => demo.states[id].state === "on").length;
    const covers = Object.keys(demo.states).filter((id) => id.startsWith("cover."));
    const openCovers = covers.filter((id) => demo.states[id].state === "open").length;
    status.textContent = `${modelFile} · ${onLights}/${lights.length} lights on · ${openCovers}/${covers.length} covers open · ${meta.rooms.length} rooms`;
  }

  await import("/local/Home-Assistant-3D-Floorplan.js");
  const card = document.getElementById("card");
  card.setConfig({
    title: "BYT 4.1 — dev preview",
    model: modelUrl,
    view_mode: "3d",
    three_bundle_urls: ["/local/three.bundle.min.js"],
    bindings: demo.bindings,
    room_areas: demo.roomAreas,
  });
  card.hass = hass;
  updateStatus();

  document.getElementById("dev-toggle-lights")?.addEventListener("click", () => {
    const lights = Object.keys(demo.states).filter((id) => id.startsWith("light."));
    const anyOn = lights.some((id) => demo.states[id].state === "on");
    for (const id of lights) setEntityState(id, { state: anyOn ? "off" : "on" });
    publish();
  });
  document.getElementById("dev-toggle-covers")?.addEventListener("click", () => {
    const covers = Object.keys(demo.states).filter((id) => id.startsWith("cover."));
    const anyOpen = covers.some((id) => demo.states[id].state === "open");
    for (const id of covers) {
      setEntityState(id, anyOpen
        ? { state: "closed", attributes: { current_position: 0 } }
        : { state: "open", attributes: { current_position: 100 } });
    }
    publish();
  });
  document.getElementById("dev-reload")?.addEventListener("click", () => window.location.reload());
}

main().catch((error) => {
  console.error(error);
  showError(`Dev preview failed to start:\n${error?.message || error}`);
  const status = document.getElementById("dev-status");
  if (status) status.textContent = "error";
});
