import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { messages } from "../messages.mjs";
const env = {
  TWILIO_ACCOUNT_SID: "AC" + "a".repeat(32),
  TWILIO_AUTH_TOKEN: "fixture",
  TWILIO_FROM: "+12025550100",
};
const sensor = {
  product: "INNOVISION",
  type: "telemetry",
  incident: "bench-321",
  trigger: "button",
  stageAge: 44,
  stage: "queued",
  firmware: "ESP32-3.0",
};
const settings = {
  numbers: ["+12025550101", "+12025550102"],
  enabled: true,
  auto: false,
};
const tick = () => new Promise((r) => setImmediate(r));
function fixture(fail = false) {
  const sent = [],
    prefs = {};
  const app = messages(
    env,
    new DatabaseSync(":memory:"),
    (k) => prefs[k],
    (k, v) => (prefs[k] = v),
    () => {},
    async (_, opt) => {
      const data = Object.fromEntries(opt.body);
      sent.push(data);
      return {
        ok: true,
        json: async () => ({
          sid: "SM" + "b".repeat(32),
          to: data.To,
          status: fail && data.To.endsWith("2") ? "failed" : "sent",
        }),
      };
    },
  );
  return { app, sent };
}
test("Two contacts, repeated telemetry and separate OK confirmation", async () => {
  const { app, sent } = fixture();
  assert(!app.configure({ ...settings, numbers: ["112"] }));
  assert(app.configure(settings));
  for (let i = 0; i < 20; i++) app.enqueue(sensor, { time: Date.now() });
  await tick();
  assert.equal(sent.length, 2);
  assert(app.latest().complete);
  app.enqueue({ ...sensor, stage: "reported" }, { time: Date.now() });
  await tick();
  assert.equal(sent.length, 4);
  assert.match(sent[3].Body, /I am fine/);
  assert.equal(app.latest().kind, "ok");
});
test("Partial is never sent to all. Stale events, countdown and impact without consent do not send.", async () => {
  const { app, sent } = fixture(true);
  app.configure(settings);
  app.enqueue({ ...sensor, stage: "countdown" }, { time: Date.now() });
  app.enqueue({ ...sensor, trigger: "impact_rotation" }, { time: Date.now() });
  app.enqueue(
    { ...sensor, incident: "expired", stageAge: 65000 },
    { time: Date.now() },
  );
  assert.equal(sent.length, 0);
  app.enqueue({ ...sensor, incident: "two" }, { time: Date.now() });
  await tick();
  assert.equal(app.latest().sent, 1);
  assert.equal(app.latest().failed, 1);
  assert(!app.latest().complete);
});
