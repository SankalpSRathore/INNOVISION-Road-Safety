import { test } from "node:test";
import assert from "node:assert/strict";
import { rank, directory } from "../help.mjs";
import { dispatch } from "../dispatch.mjs";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
test("Map categories, distance, deduplication, phone normalization", () => {
  const items = [
    { amenity: "hospital", phone: "+91 123 456 7890" },
    { amenity: "police" },
    { shop: "car_repair" },
    { emergency: "ambulance_station" },
    { amenity: "fire_station" },
  ].map((tags, i) => ({ tags, center: { lat: 18.5 + 0.001 * i, lon: 73.8 } }));
  const result = rank([...items.reverse(), items[0]], [73.8, 18.5]);
  assert.deepEqual(
    result.map((r) => r.kind),
    ["Hospital", "Police", "Mechanic", "Ambulance", "Fire"],
  );
  assert.equal(result[0].phone, "+911234567890");
  assert.equal(result[1].metres, 111);
});
test("Nearby failure and missing fix never report available services", async () => {
  let complete;
  const ready = new Promise((r) => (complete = r));
  const near = directory({ OVERPASS_URL: "http://127.0.0.1:1" }, complete);
  const g = { lat: 18.5, lon: 73.8, accuracy: 12 };
  assert.deepEqual(near.read(null).places, []);
  assert.match(near.read(g).status, /Searching/);
  await ready;
  assert.match(near.read(g).status, /unavailable/);
  assert.equal(near.read(g).places.length, 0);
});
test("Dispatch gates and receipts with a local stub only", async (t) => {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync("schema.sql", "utf8"));
  const sql = (q) => db.prepare(q);
  const id = "test-01",
    packet = { incident: id, trigger: "phone", stage: "queued" };
  const env = {
    DISPATCH_URL: "https://partner.invalid/requests",
    DISPATCH_TOKEN: "fixture",
  };
  const local = dispatch(env, sql, () => {});
  local.enqueue(packet, {});
  assert.equal(local.read(id), undefined);
  let tick;
  t.mock.method(globalThis, "setInterval", (fn) => {
    tick = fn;
    return { unref() {} };
  });
  const partner = dispatch({ ...env, DISPATCH_SEND: "true" }, sql, () => {});
  partner.enqueue({ ...packet, trigger: "impact_rotation" }, {});
  assert.equal(partner.read(id), undefined);
  partner.enqueue({ ...packet, incident: "other" }, { time: Date.now() });
  assert.match(partner.read("other").status, /No fresh location/);
  const entry = {
    time: Date.now(),
    phone: { gps: { time: Date.now(), lat: 18.5, lon: 73.8, accuracy: 10 } },
  };
  partner.enqueue(packet, entry);
  partner.enqueue(packet, entry);
  let status = "received",
    count = 0;
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    if (opts.method === "POST") count++;
    return { ok: true, json: async () => ({ id, status }) };
  });
  assert.equal(partner.read(id).status, "Pending");
  for (const [stage, want] of [
    ["received", "Provider received"],
    ["acknowledged", "Responder acknowledged"],
    ["assigned", "Ambulance assigned"],
  ]) {
    sql("UPDATE ambulance SET next=0 WHERE id=?").run(id);
    status = stage;
    await tick();
    assert.equal(partner.read(id).status, want);
  }
  assert.equal(count, 1);
});
