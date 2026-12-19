import { test } from "node:test";
import assert from "node:assert/strict";
import { parse, stream, corrected, key, fit } from "../src/core.ts";
const sensor = {
  id: "F1",
  model: "fixture",
  sector: "front",
  min: 0.2,
  max: 4,
  x: 0,
  z: -2.18,
  beam: 42,
  yaw: 0,
  output: "pulse",
  age: 80,
  status: "ok",
  distanceM: 1.2,
};
const packet = {
  product: "INNOVISION",
  deviceId: "unit",
  firmware: "1",
  seq: 0,
  type: "telemetry",
  sensors: [sensor],
};
test("Protocol gate and split lines", () => {
  const list = [],
    read = stream((p) => list.push(p)),
    line = JSON.stringify(packet);
  read("bad\n{}\n" + line.slice(0, 12));
  assert.equal(list.length, 0);
  read(line.slice(12) + "\r\n");
  assert.deepEqual(list, [packet]);
  assert.equal(parse(JSON.stringify({ ...packet, product: "Other" })), null);
});
test("Drop expired, missing and invalid echoes", () => {
  assert.equal(corrected(sensor, 920), null);
  assert.equal(corrected({ ...sensor, status: "no_echo" }, 0), null);
  assert.equal(corrected({ ...sensor, distanceM: 222 }, 0), null);
  assert.equal(corrected(sensor, 10, { a: 1, b: -0.2, id: "one" }), 1);
});
test("Mount or device changes isolate profiles", () => {
  assert.notEqual(key("one", sensor), key("two", sensor));
  assert.notEqual(key("one", sensor), key("one", { ...sensor, yaw: 20 }));
});
test("Scale requires improvement over offset", () => {
  const points = [1, 2, 3].map((target) => ({
    target,
    raw: target + 0.1,
    spread: 0.002,
  }));
  assert.equal(fit(points).linear, null);
  assert.ok(fit(points.map((p) => ({ ...p, raw: p.target * 1.08 }))).linear);
});
import { roadOffset } from "../src/core.ts";
test("Road phase stops on zero or unavailable speed", () => {
  assert.equal(roadOffset(2, 0, 0.1), 2);
  assert.equal(roadOffset(2, undefined, 0.1), 2);
  assert.equal(roadOffset(2, 36, 0.1), 3);
});
