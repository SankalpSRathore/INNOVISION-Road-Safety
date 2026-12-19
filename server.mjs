import { messages } from "./messages.mjs";
import { directory } from "./help.mjs";
import { dispatch } from "./dispatch.mjs";
import express from "express";
import https from "node:https";
import http from "node:http";
import {
  randomBytes,
  createHmac,
  createHash,
  X509Certificate,
} from "node:crypto";
import { networkInterfaces, homedir } from "node:os";
import { mkdirSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { WebSocketServer } from "ws";
import selfsigned from "selfsigned";
import QR from "qrcode";
import { createServer, loadEnv } from "vite";
const env = loadEnv("development", process.cwd(), "");
const dir = homedir() + "/.innovision";
mkdirSync(dir, { recursive: true, mode: 0o700 });
const db = new DatabaseSync(dir + "/live.db");
db.exec(readFileSync("schema.sql", "utf8"));
const sql = (q) => db.prepare(q);
const get = (k) => sql("SELECT v FROM config WHERE k=?").get(k)?.v;
const save = (k, v) =>
  sql("INSERT OR REPLACE INTO config VALUES (?,?)").run(k, v);
const random = () => randomBytes(32).toString("hex");
const hash = (v) => createHash("sha256").update(v).digest("hex");
const file = dir + "/cert.json";
if (
  !existsSync(file) ||
  Date.parse(new X509Certificate(JSON.parse(readFileSync(file)).cert).validTo) <
    Date.now() + 86400000
)
  writeFileSync(
    file,
    JSON.stringify(
      await selfsigned.generate([{ name: "commonName", value: "innovision" }], {
        keySize: 2048,
        notBeforeDate: new Date(Date.now() - 3600000),
        notAfterDate: new Date(Date.now() + 365 * 86400000),
        algorithm: "sha256",
      }),
    ),
    { mode: 0o600 },
  );
const cert = JSON.parse(readFileSync(file));
const fingerprint = hash(new X509Certificate(cert.cert).raw);
function adapters() {
  try {
    return Object.entries(networkInterfaces())
      .flatMap(([name, entries]) =>
        (entries || [])
          .filter(
            (i) =>
              !i.internal &&
              i.family === "IPv4" &&
              !i.address.startsWith("169.254."),
          )
          .map((i) => ({ name, ip: i.address })),
      )
      .sort((a, b) => priority(b) - priority(a));
  } catch {
    return env.PAIR_IP ? [{ name: "Manual", ip: env.PAIR_IP }] : [];
  }
}
function priority({ ip, name }) {
  return (
    (ip === env.PAIR_IP ? 100 : 0) +
    (/wi-?fi|wireless|wlan/i.test(name) ? 20 : 0) +
    (/^(192[.]168[.]|10[.]|172[.](1[6-9]|2[0-9]|3[01])[.])/.test(ip) ? 10 : 0) -
    (/vEthernet|virtual|wsl|vpn|vmware|docker|tap-|hyper-v/i.test(name)
      ? 50
      : 0)
  );
}
const device =
  env.BOX_IP && env.BOX_TOKEN?.length >= 24
    ? { ip: env.BOX_IP, secret: env.BOX_TOKEN }
    : null;
const local = express(),
  mobile = express();
const httpd = http.createServer(local);
const ws = new WebSocketServer({ noServer: true });
const origin = "http://localhost:5173";
httpd.on("upgrade", (req, socket, head) => {
  if (req.headers.origin !== origin || req.url != "/events")
    return socket.destroy();
  ws.handleUpgrade(req, socket, head, (c) => c.send(JSON.stringify(state())));
});
local.use((req, res, next) => {
  if (
    req.headers.host !== "localhost:5173" ||
    (req.method !== "GET" && req.headers.origin !== origin)
  )
    return res.sendStatus(403);
  res.set("Cache-Control", "no-store");
  next();
});
for (const app of [local, mobile]) app.use(express.json({ limit: "48kb" }));
let lastProbe;
let pair,
  phone,
  phoneAt = 0,
  lastFrame,
  previous = [],
  activeUntil = 0;
const sms = messages(env, db, get, save, () => broadcast({ changed: true }));
local.get("/api/family", (_, res) => res.json(sms.settings()));
local.post("/api/family", (req, res) => {
  if (!sms.configure(req.body))
    return res
      .status(400)
      .json({ error: "Check numbers and Twilio configuration." });
  res.json(sms.settings());
  broadcast();
});
const partner = dispatch(env, sql, broadcast);
const nearby = directory(env, () => broadcast());
const current = () =>
  phone?.gps &&
  Date.now() - phoneAt < 5500 &&
  Date.now() - phone.gps.time < 5000
    ? phone.gps
    : undefined;
const latestSOS = () =>
  sql(
    "SELECT id,status,updated FROM ambulance ORDER BY created DESC LIMIT 1",
  ).get();
const state = () => ({
  nearby: nearby.read(current()),
  ambulance: latestSOS(),
  sms: sms.latest(),
  crashSms:
    sms.settings().enabled && sms.settings().configured && sms.settings().auto,
  phone,
  phoneAt,
  paired: !!get("token"),
  configured: !!device,
  partner: partner.enabled,
  webhook: !!env.CONTACT_TOKEN && !!env.CONTACT_URL?.startsWith("https://"),
});
function broadcast(extra = {}) {
  for (const c of ws.clients)
    if (c.readyState === 1) c.send(JSON.stringify({ ...state(), ...extra }));
}
local.get("/api/adapters", (_, res) => res.json(adapters()));
mobile.get("/hello", (_, res) => res.json({ app: "INNOVISION", v: 2 }));
local.post("/api/pair", async (req, res) => {
  const all = adapters().map((i) => i.ip);
  const ips = req.body?.ip
    ? all.filter((ip) => ip === req.body.ip)
    : all.slice(0, 8);
  const host = ips[0];
  if (!host)
    return res.status(400).json({ error: "Connect laptop to Wi-Fi first" });
  const code = randomBytes(16).toString("hex");
  pair = { code, expires: Date.now() + 180000 };
  const content = { v: 2, ip: host, ips, pin: fingerprint, code };
  res.json({
    ...content,
    expires: pair.expires,
    qr: await QR.toDataURL(JSON.stringify(content), { width: 424 }),
  });
});
let attempts = 0;
setInterval(() => (attempts = 0), 60000);
mobile.post("/pair", (req, res) => {
  if (++attempts > 15) return res.sendStatus(429);
  if (!pair || Date.now() > pair.expires) return res.sendStatus(410);
  if (req.body?.code !== pair.code) return res.sendStatus(403);
  pair = null;
  nearby.clear();
  phone = null;
  phoneAt = 0;
  const token = random();
  save("token", hash(token));
  broadcast();
  res.json({ token, device });
});
local.post("/api/revoke", (req, res) => {
  pair = null;
  nearby.clear();
  phone = null;
  phoneAt = 0;
  save("token", "");
  broadcast();
  res.json({});
});
mobile.use((req, res, next) =>
  hash((req.get("Authorization") || "").slice(7)) === get("token")
    ? next()
    : res.sendStatus(401),
);
mobile.post("/phone", (req, res) => {
  const {
    model,
    battery,
    gps,
    contact,
    connected,
    permission,
    incident,
    trip,
  } = req.body;
  if (
    typeof model !== "string" ||
    (gps &&
      (!Number.isFinite(gps.lat) ||
        Math.abs(gps.lat) > 90 ||
        !Number.isFinite(gps.lon) ||
        Math.abs(gps.lon) > 180 ||
        !Number.isFinite(gps.time)))
  )
    return res.sendStatus(400);
  if (gps) {
    if (
      !Number.isFinite(gps.accuracy) ||
      gps.accuracy < 0 ||
      gps.time > Date.now() + 2000
    )
      return res.sendStatus(400);
    if (!Number.isFinite(gps.speed) || gps.speed < 0 || gps.speed > 500)
      delete gps.speed;
    if (
      gps.speedAccuracy != null &&
      (!Number.isFinite(gps.speedAccuracy) || gps.speedAccuracy < 0)
    )
      delete gps.speed;
    if (!Number.isFinite(gps.heading)) delete gps.heading;
  }
  phone = {
    model,
    battery,
    gps,
    contact,
    connected,
    permission,
    trip,
    stage: typeof incident?.stage === "string" ? incident.stage : null,
  };
  phoneAt = Date.now();
  if (incident) record(incident);
  broadcast();
  res.json({
    received: true,
    probe:
      lastProbe && lastProbe.until > Date.now()
        ? { ...lastProbe, remainingMs: lastProbe.until - Date.now() }
        : null,
    nearby: nearby.read(current()),
    dispatch: partner.enabled,
    ambulance: latestSOS(),
  });
});
mobile.post("/sos", (req, res) => {
  const id = req.body?.id;
  if (typeof id !== "string" || !/^mobile-[a-f0-9-]{36}$/.test(id))
    return res.sendStatus(400);
  record({ incident: id, stage: "queued", trigger: "phone" });
  res.json({
    id,
    status: partner.read(id)?.status || "Recorded on laptop only · call 112",
  });
});
mobile.post("/stop", (_, res) => {
  phone = null;
  phoneAt = 0;
  nearby.clear();
  broadcast();
  res.json({});
});
const seconds = Math.max(2, Math.min(60, Number(env.WINDOW_SECONDS) || 12));
function record(packet) {
  const now = Date.now(),
    id = packet.incident;
  const entry = {
    time: now,
    packet,
    phone: now - phoneAt < 5000 ? phone : null,
  };
  const json = JSON.stringify(entry);
  if (
    typeof id === "string" &&
    /^[\w-]{4,90}$/.test(id) &&
    ["countdown", "queued", "reported", "resolved", "sending"].includes(
      packet.stage,
    )
  ) {
    const old = sql("SELECT stage FROM events WHERE id=?").get(id);
    if (!old) {
      sql(
        "INSERT INTO events(id,created,stage,body,untilMs) VALUES(?,?,?,?,?)",
      ).run(id, now, packet.stage, json, now + seconds * 1000);
      for (const frame of previous)
        if (frame.time > now - seconds * 1000)
          sql("INSERT INTO frames VALUES(?,?,?)").run(
            id,
            frame.time,
            frame.json,
          );
    }
    if (old && ["reported", "resolved"].includes(old.stage)) return;
    if (
      old?.stage === "queued" &&
      ["countdown", "sending"].includes(packet.stage)
    )
      return;
    if (!old || old.stage !== packet.stage) {
      sms.enqueue(packet, entry);
      partner.enqueue(packet, entry);
      sql("UPDATE events SET stage=?, body=?, delivery=? WHERE id=?").run(
        packet.stage,
        json,
        packet.stage === "queued" &&
          env.CONTACT_URL &&
          env.CONTACT_TOKEN &&
          (packet.trigger !== "impact_rotation" ||
            env.AUTO_VALIDATED === "true")
          ? "pending"
          : "local",
        id,
      );
      broadcast({ changed: true });
    }
  }
  if (lastFrame && now - lastFrame < 80) return;
  lastFrame = now;
  previous.push({ time: now, json });
  previous = previous.filter((f) => now - f.time < seconds * 1000);
  sql("INSERT INTO frames SELECT id,?,? FROM events WHERE untilMs>=?").run(
    now,
    json,
    now,
  );
}
local.post("/api/frame", (req, res) => {
  const v = req.body?.displayProbe;
  lastProbe =
    v &&
    Number.isFinite(v.distanceM) &&
    v.distanceM > 0 &&
    v.until > Date.now() &&
    v.until <= Date.now() + 1100 &&
    ["front", "rear"].includes(v.sector)
      ? v
      : null;
  record(req.body);
  res.json({});
});
local.get("/api/events", (req, res) =>
  res.json(
    sql("SELECT * FROM events ORDER BY created DESC LIMIT 200")
      .all()
      .map((row) => ({
        ...row,
        family: [sms.report(row.id, "sos"), sms.report(row.id, "ok")].filter(
          Boolean,
        ),
      })),
  ),
);
local.get("/api/events/:id", (req, res) =>
  res.json(
    sql("SELECT data FROM frames WHERE id=? ORDER BY time")
      .all(req.params.id)
      .map((r) => JSON.parse(r.data)),
  ),
);
function remove(id) {
  sms.remove(id);
  sql("DELETE FROM ambulance WHERE id=?").run(id);
  sql("DELETE FROM frames WHERE id=?").run(id);
  sql("DELETE FROM events WHERE id=?").run(id);
}
local.delete("/api/events/:id", (req, res) => {
  remove(req.params.id);
  res.json({});
});
setInterval(async () => {
  for (const row of sql(
    "SELECT id FROM events WHERE created<? AND delivery!='pending'",
  ).all(Date.now() - 86400000 * Math.max(1, Number(env.RETENTION_DAYS) || 30)))
    remove(row.id);
  const row = sql(
    "SELECT * FROM events WHERE delivery='pending' ORDER BY RANDOM() LIMIT 1",
  ).get();
  if (!row || !env.CONTACT_URL?.startsWith("https://") || !env.CONTACT_TOKEN)
    return;
  try {
    const r = await fetch(env.CONTACT_URL, {
      method: "POST",
      signal: AbortSignal.timeout(6000),
      redirect: "error",
      headers: {
        Authorization: "Bearer " + env.CONTACT_TOKEN,
        "Content-Type": "application/json",
        "Idempotency-Key": row.id,
      },
      body: JSON.stringify({
        id: row.id,
        stage: row.stage,
        event: JSON.parse(row.body),
      }),
    });
    if (r.ok && (await r.json()).received === row.id) {
      sql(
        "UPDATE events SET delivery='provider received' WHERE id=? AND delivery='pending'",
      ).run(row.id);
      broadcast({ changed: true });
    }
  } catch {}
}, 10000);
local.get("/api/dispatch/:id", (req, res) =>
  res.json(partner.read(req.params.id) || null),
);
local.post("/api/box-sent", async (req, res) => {
  const id = req.body?.id;
  if (!device || typeof id !== "string" || !sms.report(id, "sos")?.complete)
    return res.sendStatus(409);
  try {
    const base = "http://" + device.ip;
    const opts = () => ({
      redirect: "error",
      signal: AbortSignal.timeout(1600),
    });
    const nonce = await (
      await fetch(base + "/challenge?slot=3", opts())
    ).text();
    if (!/^[0-9a-f]{24}$/i.test(nonce)) throw Error();
    const mac = (v) =>
      createHmac("sha256", device.secret)
        .update(nonce + ":" + v)
        .digest("hex");
    const body = "sent:" + id;
    const r = await fetch(base + "/ack", {
      ...opts(),
      method: "POST",
      body,
      headers: {
        "Content-Type": "text/plain",
        Authorization: "HMAC " + mac(body),
      },
    });
    if (
      !r.ok ||
      r.headers.get("X-Auth") !== mac("OK") ||
      (await r.text()) !== "OK"
    )
      throw Error();
    res.json({ ok: true });
  } catch {
    res.sendStatus(503);
  }
});
local.get("/api/box", async (req, res) => {
  if (!device) return res.sendStatus(503);
  try {
    const base = "http://" + device.ip;
    const opts = { redirect: "error", signal: AbortSignal.timeout(1200) };
    const nonce = await (await fetch(base + "/challenge?slot=0", opts)).text();
    if (!/^[a-f0-9]{3,24}$/i.test(nonce)) throw Error();
    const sign = (data) =>
      createHmac("sha256", device.secret)
        .update(nonce + ":" + data)
        .digest("hex");
    const r = await fetch(base + "/state?slot=0", {
      ...opts,
      headers: { Authorization: "HMAC " + sign("state") },
    });
    const body = await r.text();
    if (!r.ok || r.headers.get("X-Auth")?.toLowerCase() !== sign(body))
      return res.sendStatus(502);
    res.json(JSON.parse(body));
  } catch {
    res.sendStatus(504);
  }
});
const vite = await createServer({
  server: {
    middlewareMode: true,
    hmr: false,
    fs: {
      deny: [
        ".env*",
        "**/.env*",
        "**/secrets.h",
        "**/.git/**",
        "**/*.{crt,pem}",
      ],
    },
  },
});
local.use(vite.middlewares);
https
  .createServer({ cert: cert.cert, key: cert.private }, mobile)
  .listen(8443, "0.0.0.0");
httpd.listen(5173, "127.0.0.1", () => console.log(origin));
