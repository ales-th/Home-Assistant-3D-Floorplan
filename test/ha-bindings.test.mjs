// Tests for the GLB HA metadata bindings (rooms + predefined controls).
// Uses the same prototype-only harness style as navigate-action.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";

const defined = new Map();
globalThis.HTMLElement = class {
  attachShadow() { return {}; }
  addEventListener() {}
  dispatchEvent() { return true; }
};
globalThis.customElements = { define: (name, cls) => defined.set(name, cls) };
globalThis.document = { addEventListener() {}, querySelector() { return null; } };
globalThis.window = {
  location: { pathname: "/3d-house" },
  addEventListener() {},
  dispatchEvent() { return true; },
};
globalThis.localStorage = { getItem() { return null; }, setItem() {} };
globalThis.requestAnimationFrame = () => 0;
globalThis.cancelAnimationFrame = () => {};

await import("../src/Home-Assistant-3D-Floorplan.js");
const Card = defined.get("home-assistant-3d-floorplan");

const meta = {
  schema: 1,
  floor_axes: ["x", "z"],
  vertical_axis: "y",
  rooms: [
    {
      id: "living",
      name: "Living room",
      polygon: [[0, 0], [4, 0], [4, 4], [0, 4]],
      elevation: 0,
      height: 2.5,
      orbit: [2, 1, 2],
      view: { position: [8, 5, 8], target: [2, 1, 2], zoom: 1 },
    },
    {
      id: "kitchen",
      name: "Kitchen",
      polygon: [[4, 0], [7, 0], [7, 4], [4, 4]],
      elevation: 0,
      height: 2.5,
      orbit: [5.5, 1, 2],
    },
  ],
  controls: [
    {
      role: "light",
      id: "living_ceiling",
      name: "Living ceiling",
      room: "living",
      position: [2, 2.34, 2],
      light_type: "spot",
    },
    {
      role: "cover",
      id: "door_f60",
      name: "Living door",
      room: "living",
      duration: 0.8,
      motions: [{ target: "Door_f60_Root", type: "hinge", axis: [0, 1, 0], open_deg: 0, closed_deg: 72 }],
    },
    {
      role: "device",
      id: "living_tv",
      name: "Living TV",
      room: "living",
      target: "Liv_MediaConsole",
      tap_action: "more-info",
    },
  ],
};

function makeCard(overrides = {}) {
  const card = Object.create(Card.prototype);
  card._config = {
    title: "Test",
    model: "/local/floorplans/home.glb",
    offline_states: ["unavailable", "unknown"],
    domains: [],
    integrations: [],
    areas: [],
    auto_controls: true,
    rooms_enabled: true,
    persist_layout: false,
  };
  card._markers = {};
  card._autoMarkerKeys = new Set();
  card._bindings = {};
  card._roomAreas = {};
  card._modelMeta = null;
  card._modelMetaLoaded = false;
  card._zones = {};
  card._floors = [{ id: "default", name: "Floor", model: "/local/floorplans/home.glb" }];
  card._activeFloorId = "default";
  card._areas = [{ area_id: "living", name: "Living" }];
  card._entities = [];
  card._devices = [];
  card._hass = {
    states: {
      "light.living_ceiling": { entity_id: "light.living_ceiling", state: "on", attributes: { friendly_name: "Living ceiling" } },
      "cover.living_door": { entity_id: "cover.living_door", state: "closed", attributes: { friendly_name: "Living door" } },
    },
    callService() {},
  };
  return Object.assign(card, overrides);
}

test("metadata is parsed from a glTF HA_Meta extras block", () => {
  const card = makeCard();
  const parsed = card._parseHaMetadataFromModel({ traverse(cb) { cb({ userData: { ha: meta } }); } });
  assert.equal(parsed.rooms.length, 2);
  assert.equal(parsed.controls.length, 3);
  assert.equal(parsed.rooms[0].id, "living");
  const fromString = card._parseHaMetadataFromModel({ traverse(cb) { cb({ userData: { ha: JSON.stringify(meta) } }); } });
  assert.equal(fromString.rooms.length, 2);
  const missing = card._parseHaMetadataFromModel({ traverse() {} });
  assert.equal(missing, null);
});

test("controls referencing an unknown room are dropped", () => {
  const card = makeCard();
  const bad = { ...meta, controls: [...meta.controls, { role: "light", id: "orphan", room: "nowhere" }] };
  const parsed = card._parseHaMetadataFromModel({ traverse(cb) { cb({ userData: { ha: bad } }); } });
  assert.equal(parsed.controls.some((c) => c.id === "orphan"), false);
});

test("bound light creates an auto marker without leaking into manual markers", () => {
  const card = makeCard({ _bindings: { living_ceiling: "light.living_ceiling" } });
  card._modelMeta = card._parseHaMetadataFromModel({ traverse(cb) { cb({ userData: { ha: meta } }); } });
  card._syncAutoMarkers();
  const marker = card._markers["light.living_ceiling"];
  assert.ok(marker && marker._autoHaId === "living_ceiling");
  assert.equal(marker.lightType, "spot");
  assert.equal(marker.x, 2);
  assert.equal(marker.y, 2.34);
  assert.equal(marker.z, 2);
  assert.equal(card._markers["cover.living_door"], undefined);
  assert.equal(card._markers["media_player.living_tv"], undefined);
  assert.deepEqual(Object.keys(card._manualMarkersOnly(card._markers)), []);
  delete card._bindings.living_ceiling;
  card._syncAutoMarkers();
  assert.equal(card._markers["light.living_ceiling"], undefined);
});

test("manual markers win over auto markers for the same entity", () => {
  const card = makeCard({ _bindings: { living_ceiling: "light.living_ceiling" } });
  card._markers["light.living_ceiling"] = { key: "light.living_ceiling", x: 1, y: 1, z: 1 };
  card._modelMeta = card._parseHaMetadataFromModel({ traverse(cb) { cb({ userData: { ha: meta } }); } });
  card._syncAutoMarkers();
  assert.equal(card._markers["light.living_ceiling"]._autoHaId, undefined);
});

test("room hit-testing and cover state mapping work", () => {
  const card = makeCard();
  card._modelMeta = card._parseHaMetadataFromModel({ traverse(cb) { cb({ userData: { ha: meta } }); } });
  assert.equal(card._findRoomAtModelPoint({ x: 1, y: 1, z: 1 })?.id, "living");
  assert.equal(card._findRoomAtModelPoint({ x: 5, y: 1, z: 1 })?.id, "kitchen");
  assert.equal(card._findRoomAtModelPoint({ x: 9, y: 1, z: 1 }), null);
  assert.equal(card._findRoomAtModelPoint({ x: 1, y: 9, z: 1 }), null);
  assert.equal(card._coverTargetFraction({ state: "open", attributes: {} }), 1);
  assert.equal(card._coverTargetFraction({ state: "closed", attributes: {} }), 0);
  assert.equal(card._coverTargetFraction({ state: "open", attributes: { current_position: 35 } }), 0.35);
  assert.equal(card._coverTargetFraction({ state: "on", attributes: {} }), 1);
  assert.equal(card._coverTargetFraction({ state: "off", attributes: {} }), 0);
});

test("cover animation applies hinge and slide poses to base transforms", () => {
  class V3 {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    clone() { return new V3(this.x, this.y, this.z); }
    copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
    normalize() { const l = Math.hypot(this.x, this.y, this.z) || 1; this.x /= l; this.y /= l; this.z /= l; return this; }
    lengthSq() { return this.x * this.x + this.y * this.y + this.z * this.z; }
    lerp(v, t) { this.x += (v.x - this.x) * t; this.y += (v.y - this.y) * t; this.z += (v.z - this.z) * t; return this; }
    add(v) { this.x += v.x; this.y += v.y; this.z += v.z; return this; }
  }
  class Q {
    constructor(x = 0, y = 0, z = 0, w = 1) { this.x = x; this.y = y; this.z = z; this.w = w; }
    clone() { return new Q(this.x, this.y, this.z, this.w); }
    copy(q) { this.x = q.x; this.y = q.y; this.z = q.z; this.w = q.w; return this; }
    setFromAxisAngle(axis, angle) { const h = angle / 2, s = Math.sin(h); this.x = axis.x * s; this.y = axis.y * s; this.z = axis.z * s; this.w = Math.cos(h); return this; }
    multiply(q) {
      const a = this, b = q;
      const x = a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y;
      const y = a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x;
      const z = a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w;
      const w = a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z;
      this.x = x; this.y = y; this.z = z; this.w = w;
      return this;
    }
  }
  const THREE = { Vector3: V3, Quaternion: Q };
  const node = { position: new V3(1, 2, 3), quaternion: new Q() };
  const coverMeta = {
    ...meta,
    controls: [
      { role: "cover", id: "door", room: "living", duration: 0.8, motions: [{ target: "Door_Root", type: "hinge", axis: [0, 1, 0], open_deg: 0, closed_deg: 72 }] },
      { role: "cover", id: "slide", room: "living", duration: 0.8, motions: [{ target: "Leaf", type: "slide", closed_offset: [0, 0, 0], open_offset: [0.5, 0, 0] }] },
    ],
  };
  const card = makeCard();
  card._modelMeta = card._parseHaMetadataFromModel({ traverse(cb) { cb({ userData: { ha: coverMeta } }); } });
  const fakeModel = { getObjectByName(name) { return name === "Door_Root" ? node : name === "Leaf" ? { position: new V3(1, 2, 3), quaternion: new Q() } : null; } };
  const anims = card._buildAutoCoverAnimations(fakeModel, THREE);
  assert.equal(anims.length, 2);
  const doorAnim = anims.find((a) => a.bindId === "door");
  card._applyCoverAnimation(doorAnim, THREE, 0);
  assert.ok(Math.abs(node.quaternion.w - Math.cos(36 * Math.PI / 180)) < 1e-9);
  card._applyCoverAnimation(doorAnim, THREE, 1);
  assert.ok(Math.abs(node.quaternion.w - 1) < 1e-9);
  const slideAnim = anims.find((a) => a.bindId === "slide");
  card._applyCoverAnimation(slideAnim, THREE, 1);
  assert.equal(slideAnim.motions[0].node.position.x, 1.5);
  card._applyCoverAnimation(slideAnim, THREE, 0);
  assert.equal(slideAnim.motions[0].node.position.x, 1);
});

test("bindings panel lists rooms, controls, bindings and stale keys", () => {
  const card = makeCard({
    _bindings: { living_ceiling: "light.living_ceiling", old_thing: "switch.old" },
    _roomAreas: { living: "living", old_room: "old_area" },
  });
  card._modelMeta = card._parseHaMetadataFromModel({ traverse(cb) { cb({ userData: { ha: meta } }); } });
  const html = card._bindingsPanelInner();
  assert.match(html, /Living room/);
  assert.match(html, /Kitchen/);
  assert.match(html, /data-binding-id="door_f60"/);
  assert.match(html, /Living ceiling/);
  assert.match(html, /data-room-area="living"/);
  assert.match(html, /old_thing/);
  assert.match(html, /old_room/);
  assert.match(html, /1 \/ 3 controls connected|1 \/ 3 controls/);
});

test("compact YAML contains bindings and room_areas", () => {
  const card = makeCard({
    _bindings: { living_ceiling: "light.living_ceiling", door_f60: "cover.living_door" },
    _roomAreas: { living: "living" },
  });
  const lines = card._yamlBindingLines();
  assert.deepEqual(lines, [
    "bindings:",
    "  door_f60: cover.living_door",
    "  living_ceiling: light.living_ceiling",
    "room_areas:",
    "  living: living",
  ]);
});
