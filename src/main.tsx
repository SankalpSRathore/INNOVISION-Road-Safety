import { TrustedNumbers, PanelAlert, summary } from "./Family";
import { Assistance, Scope } from "./Assist";
import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Maximize,
  Smartphone,
  MapPin,
  Navigation2,
  Radio,
  ScanLine,
  Cable,
  HeartPulse,
  Map as MapIcon,
  Settings,
  Route,
  FileClock,
  LifeBuoy,
  Gauge,
} from "lucide-react";
import { Scene } from "./Scene";
import { MapPane } from "./Map";
import { useBox } from "./serial";
import { Device, Profiles } from "./Device";
import { finite, corrected, key, levels, median } from "./core";
import { metres } from "./route.mjs";
import "./style.css";
const tabs = [
  "Drive",
  "Connect",
  "Navigation",
  "Vehicle Health",
  "Emergency",
  "Incident Records",
  "Settings",
];
const icons = [
  Gauge,
  Smartphone,
  Route,
  HeartPulse,
  LifeBuoy,
  FileClock,
  Settings,
];
const fmt = (n: unknown, d = 1) => (finite(n) ? n.toFixed(d) : "—");
const empty: number[][] = [];
async function api(url: string, method = "GET", data?: unknown) {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok)
    throw Error(
      (await res.json().catch(() => null))?.error ||
        "Service unavailable. Check connection and settings.",
    );
  return res.json();
}
function trace(samples: number[][], offset: number) {
  const values = samples.map((row) =>
    Math.hypot(...row.slice(offset, offset + 3)),
  );
  const peak = Math.max(...values, 1);
  return (
    <svg width="130" height="30">
      <polyline
        stroke={offset ? "#60ead1" : "#80ceff"}
        strokeWidth="2"
        fill="none"
        points={values
          .map((v, i) => [(i * 130) / 80, 28 - (25 * v) / peak].join(","))
          .join(" ")}
      />
    </svg>
  );
}
function App() {
  const [now, tick] = useState(performance.now()),
    [tab, go] = useState(0),
    [view, setView] = useState("Exterior");
  const [adapters, interfaces] = useState<any[]>([]),
    [ip, chooseIp] = useState("");
  useEffect(() => {
    if (tab === 1)
      api("/api/adapters")
        .then(interfaces)
        .catch(() => interfaces([]));
  }, [tab]);
  const [session, setSession] = useState<any>({}),
    [pair, setPair] = useState<any>(),
    [events, list] = useState<any[]>([]);
  const [profiles, store] = useState<Profiles>(() =>
    JSON.parse(localStorage.profiles || "{}"),
  );
  const [message, say] = useState(""),
    [route, path] = useState(empty),
    [steps, turns] = useState<any[]>([]),
    [places, found] = useState<any[]>([]),
    [address, locate] = useState("");
  const [low, reduce] = useState(localStorage.low === "true"),
    [fov, setFov] = useState(58),
    [samples, sample] = useState<number[][]>([]),
    [partner, status] = useState<any>();
  const box = useBox(now),
    p = box.p;
  const imu = p?.imu?.length === 6 && p.imu.every(finite) ? p.imu : undefined;
  const phone = Date.now() - session.phoneAt < 5500 ? session.phone : null;
  const raw = session.phone?.gps;
  const gps =
    phone &&
    raw &&
    Date.now() - raw.time < 5000 &&
    Date.now() - raw.time >= -2000
      ? raw
      : null;
  const nearby = gps ? session.nearby : null;
  const fix = gps ? [gps.lon, gps.lat] : undefined;
  const speed =
    gps &&
    gps.accuracy <= 40 &&
    gps.speed >= 0 &&
    (gps.speedAccuracy ?? 0) <= 3 &&
    finite(gps.speed)
      ? gps.speed
      : undefined;
  const previousFix = useRef<any>();
  const [grade, setGrade] = useState<number>();
  useEffect(() => {
    if (!gps || !finite(gps.altitude)) {
      previousFix.current = undefined;
      setGrade(undefined);
      return;
    }
    const prev = previousFix.current;
    if (!prev) {
      previousFix.current = gps;
      return;
    }
    const length = metres([gps.lon, gps.lat], [prev.lon, prev.lat]);
    if (length > Math.max(50, gps.accuracy * 3)) {
      setGrade(((gps.altitude - prev.altitude) * 100) / length);
      previousFix.current = gps;
    }
  }, [gps?.time]);
  const bands = (p?.sensors ?? [])
    .flatMap((s) => {
      const d = corrected(s, box.age, profiles[key(p!.deviceId, s)]);
      return d === null
        ? []
        : [
            {
              s,
              d,
              color: p?.leds?.red
                ? "#fa443b"
                : p?.leds?.yellow
                  ? "#ffc235"
                  : "#07d3c1",
            },
          ];
    })
    .sort((a, b) => a.d - b.d);
  const ackAttempt = useRef(0);
  useEffect(() => {
    const m = session.sms;
    if (
      p?.stage === "queued" &&
      !p.smsAck &&
      m?.complete &&
      m.kind === "sos" &&
      m.id === p.incident &&
      Date.now() - ackAttempt.current > 1500
    ) {
      ackAttempt.current = Date.now();
      box
        .confirmSent(m.id)
        .catch(() => say("SMS sent · box confirmation pending"));
    }
  }, [p, session.sms]);
  const latest = events[0];
  const stage = p?.stage ?? (phone?.connected ? phone.stage : undefined);
  const [bias, setBias] = useState<Record<string, number[]>>(() =>
    JSON.parse(localStorage.bias || "{}"),
  );
  const identity = p?.deviceId + "-" + p?.boot;
  const offset = bias[p?.deviceId ?? ""];
  const adjusted = imu?.map((x, i) => x - (offset?.[i] || 0));
  const averages =
    imu && samples.length
      ? samples[0].map(
          (_, i) =>
            median(samples.slice(-7).map((row) => row[i])) - (offset?.[i] || 0),
        )
      : null;
  const tilt = averages
    ? [
        Math.atan2(-averages[0], Math.hypot(averages[1], averages[2])),
        Math.atan2(averages[1], averages[2]),
      ]
        .map((n) => fmt((n * 180) / Math.PI) + "°")
        .join(" / ")
    : "—";
  function calibrate() {
    const rows = samples.slice(-40);
    const means = rows[0].map((_, i) => median(rows.map((r) => r[i])));
    if (
      rows.some((r) =>
        r.some((x, i) => Math.abs(x - means[i]) > (i < 3 ? 0.25 : 1)),
      ) ||
      Math.abs(means[2] - 9.81) > 0.65 ||
      means.slice(0, 2).some((x) => Math.abs(x) > 0.6) ||
      means.slice(3).some((x) => Math.abs(x) > 5)
    )
      return say("Unstable or tilted. Level the fixture with Z up and retry.");
    means[2] -= 9.80665;
    const updated = { ...bias, [p!.deviceId]: means };
    localStorage.bias = JSON.stringify(updated);
    setBias(updated);
    say("Dashboard bias saved");
  }
  useEffect(() => sample([]), [identity]);
  useEffect(() => {
    if (p) {
      sample((old) => (imu ? [...old.slice(-79), imu] : []));
      api("/api/frame", "POST", {
        ...p,
        displayProbe: bands[0]
          ? {
              sector: bands[0].s.sector,
              distanceM: bands[0].d,
              buzzer: p.buzzer,
              until: Date.now() + 1000 - bands[0].s.age - box.age,
            }
          : null,
        registration: localStorage.registration,
        road: address,
      }).catch(() => say("Recorder unavailable"));
    }
  }, [p]);
  const refresh = () =>
    api("/api/events")
      .then(list)
      .catch(() => say("Recorder offline"));
  useEffect(() => {
    let running = true,
      socket: WebSocket;
    function connect() {
      if (!running) return;
      socket = new WebSocket("ws://localhost:5173/events");
      socket.onmessage = (e) => {
        const s = JSON.parse(e.data);
        setSession(s);
        if (s.changed) refresh();
      };
      socket.onclose = () => {
        if (running) {
          setSession({});
          setTimeout(connect, 2000);
        }
      };
    }
    connect();
    refresh();
    const id = setInterval(() => tick(performance.now()), 150);
    return () => {
      running = false;
      clearInterval(id);
      socket.close();
    };
  }, []);
  useEffect(() => {
    if (session.paired) setPair(undefined);
  }, [session.paired]);
  useEffect(() => {
    if (!latest || !session.partner || tab !== 4) return;
    const load = () =>
      api("/api/dispatch/" + latest.id)
        .then(status)
        .catch(() => status(null));
    load();
    const id = setInterval(load, 10000);
    return () => clearInterval(id);
  }, [tab, latest?.id, session.partner]);
  const zone = fix?.map((n) => n.toFixed(3)).join(",");
  useEffect(() => {
    locate("");
    if (!zone || !fix) return;
    const timer = setTimeout(
      () =>
        fetch(
          "https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=17&lat=" +
            fix[1] +
            "&lon=" +
            fix[0],
        )
          .then((r) => r.json())
          .then((d) => locate(d.display_name ?? ""))
          .catch(() => {}),
      1700,
    );
    return () => clearTimeout(timer);
  }, [zone]);
  async function search(q: string) {
    if (!fix) return;
    say("Searching…");
    try {
      const results = await api(
        "https://nominatim.openstreetmap.org/search?format=jsonv2&extratags=1&limit=5&viewbox=" +
          [fix[0] - 0.16, fix[1] + 0.16, fix[0] + 0.16, fix[1] - 0.16] +
          "&bounded=1&q=" +
          encodeURIComponent(q),
      );
      if (results.length) {
        const url =
          "https://router.project-osrm.org/table/v1/driving/" +
          [fix, ...results.map((r: any) => [r.lon, r.lat])].join(";") +
          "?sources=0&annotations=duration,distance";
        const table = await api(url).catch(() => null);
        results.forEach((r: any, i: number) => {
          r.distance = table?.distances?.[0]?.[i + 1];
          r.seconds = table?.durations?.[0]?.[i + 1];
        });
      }
      found(results);
      say(results.length ? "" : "No nearby results returned");
    } catch {
      say("Place lookup unavailable");
    }
  }
  async function navigate(place: any) {
    if (!fix) return;
    try {
      const data = await api(
        "https://router.project-osrm.org/route/v1/driving/" +
          fix.join(",") +
          ";" +
          place.lon +
          "," +
          place.lat +
          "?overview=full&geometries=geojson&steps=true",
      );
      const r = data.routes[0];
      path(r.geometry.coordinates);
      turns(r.legs[0].steps);
      go(0);
    } catch {
      say("Route unavailable");
    }
  }
  const stepIndex =
    fix && steps.length
      ? steps.reduce(
          (best, s, i) =>
            metres(fix, s.maneuver.location) <
            metres(fix, steps[best].maneuver.location)
              ? i
              : best,
          0,
        )
      : 0;
  const next = steps[stepIndex + 1];
  function openHelp(kind: string) {
    go(4);
    say("");
    requestAnimationFrame(() =>
      document
        .getElementById("help-" + kind)
        ?.scrollIntoView({ block: "start" }),
    );
  }
  const map = fix ? (
    <MapPane
      route={route}
      fix={fix}
      heading={gps.heading ?? undefined}
      accuracy={gps.accuracy}
      source={
        "Phone GPS ±" +
        fmt(gps.accuracy, 0) +
        " m · " +
        (address.split(",")[0] || "Locating")
      }
    />
  ) : (
    <div className="waiting">
      <div className="maphead">
        <MapIcon size={17} /> Live navigation{" "}
        <small>
          {phone
            ? "Awaiting fix"
            : session.paired
              ? "Phone offline"
              : "GPS offline"}
        </small>
      </div>
      <div className="locate">
        <Navigation2 size={42} fill="currentColor" />
      </div>
      <h2>
        {phone
          ? raw
            ? "GPS signal lost"
            : "Acquiring GPS"
          : session.paired
            ? "Reconnect your phone"
            : "Connect your phone"}
      </h2>
      <p>
        {phone
          ? "Enable precise location and move into open sky."
          : session.paired
            ? "Open INNOVISION 2 and resume sharing on the same Wi-Fi."
            : "Pair once to see your route, live speed and nearby services."}
      </p>
      <button className="accent" onClick={() => go(1)}>
        <ScanLine size={18} />
        {session.paired ? "Connection details" : "Pair with QR code"}
      </button>
    </div>
  );
  const incident = latest ? JSON.parse(latest.body) : null;
  const point = incident?.phone?.gps;
  const signals = (
    <div className="strip">
      <div className="row">
        {(["green", "yellow", "red"] as const).map((c, i) => (
          <i
            key={c}
            style={{
              background:
                p?.leds?.[c] === true
                  ? ["#18b884", "#f4b433", "#f25551"][i]
                  : "#d5dfe1",
            }}
          />
        ))}{" "}
        Buzzer{" "}
        {typeof p?.buzzer === "boolean" ? (p.buzzer ? "on" : "off") : "—"}
      </div>
      <b>
        {stage ? levels[stage] || stage : "SOS unavailable"}{" "}
        {stage === "countdown" ? p?.seconds + "s" : ""}{" "}
      </b>
    </div>
  );
  const nav = (
    <>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          search(String(new FormData(e.currentTarget).get("q")));
        }}
      >
        <input required name="q" placeholder="Nearby destination" />
        <button disabled={!fix}>Search</button>
        <button
          type="button"
          disabled={!fix}
          onClick={() => search("hospital")}
        >
          Find hospitals
        </button>
        <button
          type="button"
          disabled={!fix}
          onClick={() => search("ambulance")}
        >
          Ambulance services
        </button>
      </form>
      {places.map((r) => (
        <article key={r.place_id}>
          {r.display_name}
          <p>
            {finite(r.distance)
              ? fmt(r.distance / 1000) +
                " km by road · " +
                Math.round(r.seconds / 60) +
                " min"
              : "Road ETA unavailable"}{" "}
            ·{" "}
            {r.extratags?.phone ||
              r.extratags?.["contact:phone"] ||
              "Phone unavailable"}
          </p>
          <button onClick={() => navigate(r)} disabled={!fix}>
            Route here
          </button>
        </article>
      ))}
    </>
  );
  const [registration, reg] = useState(localStorage.registration || "");
  async function exportEvent(row: any, type: string) {
    const frames = await api("/api/events/" + row.id);
    const data =
      type === "json"
        ? JSON.stringify({ row, frames }, null, 2)
        : type === "csv"
          ? "time,packetJSON,phoneJSON\n" +
            frames
              .map((r: any) =>
                [
                  r.time,
                  ...[r.packet, r.phone].map(
                    (x) => '"' + JSON.stringify(x).replaceAll('"', '""') + '"',
                  ),
                ].join(","),
              )
              .join("\n")
          : [
              row.id,
              new Date(row.created).toLocaleString(),
              row.stage,
              row.delivery,
              row.body,
            ].join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([data]));
    a.download = row.id + "." + type;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <main>
      <header>
        <strong>
          <img src="/team.webp" width="50" height="50" alt="Team Innovision" />
          INNOVISION
        </strong>
        <nav>
          {tabs.map((t, i) => (
            <button
              key={t}
              aria-pressed={tab === i}
              onClick={() => {
                go(i);
                say("");
              }}
            >
              {React.createElement(icons[i], { size: 16 })}
              {t}
            </button>
          ))}
        </nav>
        <button
          className="linkstate"
          onClick={() => go(1)}
          title="Phone connection"
        >
          <Smartphone size={16} />
          {phone ? "Live" : session.paired ? "Saved" : "Pair"}
        </button>
        <button
          title="Fullscreen"
          onClick={() =>
            document.fullscreenElement
              ? document.exitFullscreen()
              : document.documentElement.requestFullscreen()
          }
        >
          <Maximize size={18} />
        </button>
      </header>
      <PanelAlert
        p={p}
        sms={session.sms}
        auto={session.crashSms}
        online={typeof session.paired === "boolean"}
      />
      {stage && stage !== "ready" && (
        <button className="urgent" onClick={() => go(4)}>
          {levels[stage] ?? stage}{" "}
          {stage === "countdown" ? p?.seconds + "s" : ""} · {p?.incident}{" "}
          {session.sms?.id === p?.incident ? summary(session.sms) : ""}
        </button>
      )}
      {latest?.id?.startsWith("mobile-") &&
        Date.now() - latest.created < 120000 && (
          <button className="urgent" onClick={() => go(4)}>
            Phone SOS ·{" "}
            {session.ambulance?.id === latest.id
              ? session.ambulance.status
              : "Saved locally"}{" "}
            · Call 112
          </button>
        )}
      {message && <button onClick={() => say("")}>{message} ×</button>}
      <div
        className="drive"
        style={{ display: tab === 0 ? undefined : "none" }}
      >
        <section className="geo">
          {map}
          <Assistance nearby={nearby} open={openHelp} />
        </section>
        <section className="right">
          <div className={view === "Driver" ? "scene cockpit" : "scene"}>
            <Scene
              view={view}
              fov={fov}
              speed={speed ?? 0}
              bands={bands}
              visible={tab === 0}
              low={low}
            />
            <Scope bands={bands} />
            {bands.length > 0 && (
              <div
                className="beamLegend"
                style={{ borderLeftColor: bands[0].color }}
              >
                Echo · {bands[0].s.sector} · {bands[0].d.toFixed(2)} m
              </div>
            )}
            <div className="modes">
              {["Driver", "Exterior", "Sensors"].map((v) => (
                <button
                  key={v}
                  aria-pressed={view === v}
                  onClick={() => setView(v)}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>
          <button className="instrument" onClick={() => go(3)}>
            <div>
              <div className="kmh">
                <strong>{fmt(speed, 0)}</strong> km/h
              </div>
              <small>
                {speed === undefined
                  ? gps
                    ? "Weak or missing speed"
                    : "Speed unavailable"
                  : finite(gps.speedAccuracy)
                    ? "GPS ±" + fmt(gps.speedAccuracy * 3.6) + " km/h"
                    : "Phone GPS"}
              </small>
            </div>
            <div>
              {bands[0]?.s.sector || "Nearest"} probe
              <br />
              <b className="rangeval" style={{ color: bands[0]?.color }}>
                {fmt(bands[0]?.d, 2)} m
              </b>
            </div>
            <div>
              XYZ m/s²
              {adjusted
                ?.slice(0, 3)
                .map((x) => fmt(x))
                .join("  ") || "—"}
              <br />
              XYZ °/s
              {adjusted
                ?.slice(3)
                .map((x) => fmt(x))
                .join("  ") || "—"}
              <br />
              Pitch / roll · {tilt}
            </div>
            <div>
              {imu && trace(samples, 0)}
              {imu && trace(samples, 3)}
              <small>
                {fmt(p?.hz, 0)} Hz · {fmt(box.age, 0)} ms
              </small>
            </div>
          </button>
          <div className="ranges">
            <div className="row">
              <Radio size={18} />
              {bands.map((b) => (
                <b key={b.s.id}>
                  {b.s.sector} · {fmt(b.d, 2)} m
                </b>
              ))}
              {!bands.length &&
                (p
                  ? p.sensors
                      .map((s) =>
                        box.age + s.age >= 1000
                          ? "Stale echo"
                          : s.status === "no_echo"
                            ? "No echo"
                            : s.status === "range"
                              ? "Out of range"
                              : "Unavailable",
                      )
                      .join(" · ")
                  : "Waiting for ESP32")}
            </div>
            <small>
              {bands.length
                ? "Range from probe · bearing unknown"
                : "No verified range"}
            </small>
          </div>
          {signals}
        </section>
      </div>
      <div hidden={tab !== 1} className="device">
        <div className="connect">
          <Device box={box} profiles={profiles} setProfiles={store} />
          <article className="pair">
            <h2>
              <Smartphone size={20} /> Pair smartphone
            </h2>
            <p>
              {phone?.model ||
                (session.paired
                  ? "Paired · offline"
                  : "INNOVISION 2 for Android")}
            </p>
            {!session.paired && (
              <>
                <p>
                  Join the same private Wi-Fi. In <b>INNOVISION 2</b>, tap Scan
                  laptop QR, then Pair &amp; share. Allow precise location.
                </p>
                <select
                  value={ip}
                  onChange={(e) => {
                    chooseIp(e.target.value);
                    setPair(undefined);
                  }}
                >
                  <option value="">Automatic · all laptop addresses</option>
                  {adapters.map((a) => (
                    <option value={a.ip} key={a.ip}>
                      {a.name} · {a.ip}
                    </option>
                  ))}
                </select>
              </>
            )}
            {!session.paired && (
              <button
                className="accent"
                onClick={() =>
                  api("/api/pair", "POST", { ip })
                    .then(setPair)
                    .catch((e) => say(e.message))
                }
              >
                {pair ? "Regenerate QR" : "Generate QR"}
              </button>
            )}
            {pair && pair.expires > Date.now() && (
              <>
                <img width="268" alt="Laptop pairing QR" src={pair.qr} />
                <p>
                  {pair.ips.join(" · ")} · Expires in{" "}
                  {Math.ceil((pair.expires - Date.now()) / 1000)} s
                </p>
                <small>Fingerprint {pair.pin.match(/.{1,8}/g).join(" ")}</small>
                <details>
                  <summary>Manual pairing code</summary>
                  {pair.code}
                </details>
              </>
            )}
            {pair && pair.expires <= Date.now() && (
              <p>QR expired. Generate another to continue.</p>
            )}
            {session.paired && (
              <button
                onClick={() =>
                  api("/api/revoke", "POST").catch(() => say("Service offline"))
                }
              >
                Remove phone
              </button>
            )}
            <details>
              <summary>Connection help</summary>
              <p>
                Use a private Wi-Fi network with client communication. Allow
                Node.js inbound TCP 8443 on the private network. Check both
                clocks. Choose your laptop Wi-Fi address above if a VPN
                interferes. Remove the saved phone to pair again.
              </p>
            </details>
            <h3>Readiness</h3>
            {[
              box.message,
              p?.storage === false ? "Storage unavailable" : "",
              p?.io === false ? "Control panel missing" : "",
              session.configured
                ? "Wi-Fi configured"
                : "Box Wi-Fi unconfigured",
              imu ? "IMU online" : "IMU unavailable",
              bands.length ? "Echo valid" : "Range unavailable",
              phone?.permission ? "GPS permitted" : "GPS permission unknown",
              phone?.connected ? "Direct link active" : "Phone link unverified",
              phone?.contact ? "Contact configured" : "Contact unavailable",
              phone?.trip ? "Trip active" : "Trip inactive",
              "Phone battery " + fmt(phone?.battery, 0) + "%",
              phone?.battery < 20 ? "Low battery" : "",
              "Last fix " +
                (raw ? new Date(raw.time).toLocaleTimeString() : "—"),
              "Wi-Fi round trip " + fmt(p?.latency, 0) + " ms",
            ].map((s, i) => (
              <p key={i}>{s}</p>
            ))}
          </article>
        </div>
      </div>
      {tab > 1 && (
        <section className="page">
          <h2>{tabs[tab]}</h2>
          {tab === 2 && (
            <>
              {nav}
              {!!route.length && (
                <button
                  onClick={() => {
                    path(empty);
                    turns([]);
                  }}
                >
                  Clear route
                </button>
              )}
              {steps.map((s, i) => (
                <p key={i}>
                  {s.maneuver.type} {s.maneuver.modifier} · {s.name} ·{" "}
                  {s.distance} m
                </p>
              ))}
            </>
          )}
          {tab === 3 && (
            <>
              {signals}
              <h3>MPU6050 · raw measurements</h3>
              <p>
                Acceleration m/s²　
                {imu?.slice(0, 3).join(" / ") || "Unavailable"}
              </p>
              <p>Rotation °/s · {imu?.slice(3).join(" / ") || "Unavailable"}</p>
              <p>
                Pitch / roll · {tilt} ·{" "}
                {offset ? "Bias applied" : "Uncalibrated"}
              </p>
              <button
                disabled={!imu || samples.length < 40}
                onClick={calibrate}
              >
                Calibrate stationary · Z up
              </button>
              <p>{samples.length} recent samples</p>
              {imu && (
                <div className="charts">
                  {trace(samples, 0)}
                  {trace(samples, 3)}
                </div>
              )}
              <button onClick={() => go(1)}>Probe calibration</button>
            </>
          )}
          {tab === 4 && (
            <>
              {signals}
              <p>
                {registration} · {address || "Road unavailable"} ·{" "}
                {gps
                  ? gps.lat +
                    ", " +
                    gps.lon +
                    " at " +
                    new Date(gps.time).toLocaleString()
                  : "Location unavailable"}
              </p>
              <p>
                Request medical help using Call 112 on the paired phone. Use its
                share control to send your location.
              </p>
              <p>
                Trusted-contact provider{" "}
                {session.webhook ? "configured" : "unavailable"} ·{" "}
                {latest?.delivery}
              </p>
              <p>
                Ambulance provider{" "}
                {partner?.id === latest?.id && partner
                  ? partner.status +
                    " · " +
                    new Date(partner.updated).toLocaleTimeString()
                  : session.partner
                    ? "configured · no confirmation"
                    : "not configured · use Call 112"}
              </p>
              {point ? (
                <>
                  <p>
                    Incident fix · {new Date(point.time).toLocaleString()} · ±
                    {fmt(point.accuracy)} m
                  </p>
                  <div style={{ height: 330, display: "grid" }}>
                    <MapPane
                      route={empty}
                      fix={[point.lon, point.lat]}
                      accuracy={point.accuracy}
                      source="Recorded incident location"
                    />
                  </div>
                </>
              ) : (
                fix && <div style={{ height: 330, display: "grid" }}>{map}</div>
              )}
              <Assistance nearby={nearby} navigate={navigate} />
              {nav}
            </>
          )}
          {tab === 5 &&
            (!events.length ? (
              <p>No incidents recorded</p>
            ) : (
              events.map((r: any) => (
                <article key={r.id}>
                  <h3>
                    {r.id} · {r.stage}
                  </h3>
                  {r.family?.map((m: any) => (
                    <p key={m.kind}>
                      {m.kind.toUpperCase()} SMS · {summary(m)}
                    </p>
                  ))}
                  {new Date(r.created).toLocaleString()} · {r.delivery}
                  <div className="row">
                    {["json", "csv", "txt"].map((t) => (
                      <button key={t} onClick={() => exportEvent(r, t)}>
                        Export {t}
                      </button>
                    ))}
                    <button
                      onClick={async () => {
                        if (confirm("Delete incident and recordings?")) {
                          await api("/api/events/" + r.id, "DELETE");
                          refresh();
                        }
                      }}
                    >
                      Delete
                    </button>
                  </div>
                </article>
              ))
            ))}
          {tab === 6 && (
            <>
              <TrustedNumbers />
              <label>
                Vehicle registration{" "}
                <input
                  value={registration}
                  onChange={(e) => {
                    reg(e.target.value);
                    localStorage.registration = e.target.value;
                  }}
                />
              </label>
              <p>
                Pairing shares phone position with your laptop. Online maps,
                routing, weather and nearby service queries share location with
                external providers. Stop sharing from your phone.
              </p>
              <p>Camera field of view {fov}°</p>
              <input
                type="range"
                min="48"
                max="85"
                value={fov}
                onChange={(e) => setFov(+e.target.value)}
              />
              <button
                aria-pressed={low}
                onClick={() => {
                  localStorage.low = String(!low);
                  reduce(!low);
                }}
              >
                Reduced effects
              </button>
            </>
          )}
        </section>
      )}
      <footer>
        <span>
          {p ? "● ESP32" : "○ ESP32"} ·{" "}
          {phone
            ? "● Phone online"
            : session.paired
              ? "○ Phone offline"
              : "○ Phone unpaired"}{" "}
          ·{gps ? "GPS ±" + fmt(gps.accuracy, 0) + " m" : "GPS unavailable"} ·
          {navigator.onLine ? "Network online" : "Offline"}
        </span>
        <span>
          {next
            ? "Route step · " +
              next.maneuver.type +
              " " +
              (next.maneuver.modifier || "")
            : "Road illustration"}{" "}
          · Altitude {fmt(gps?.altitude, 0)} m · GPS grade {fmt(grade)}%
        </span>
        {new Date().toLocaleTimeString()}
      </footer>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
