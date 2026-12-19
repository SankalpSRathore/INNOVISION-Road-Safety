import React, { useState, useEffect, useRef } from "react";
import {
  corrected,
  finite,
  fit,
  key,
  median,
  Packet,
  Point,
  Probe,
  Profile,
  valid,
} from "./core";
import type { Box } from "./serial";
export const distance = (n: unknown) => (finite(n) ? n.toFixed(3) + " m" : "—");
export type Profiles = Record<string, Profile>;
function Calibration({
  box,
  s,
  save,
}: {
  box: Box;
  s: Probe;
  save: (profile: Profile) => void;
}) {
  const [points, update] = useState<Point[]>([]),
    [target, input] = useState(""),
    [linear, choose] = useState(false);
  const [confirmed, confirm] = useState(false),
    [index, select] = useState<number | null>(null);
  const [progress, report] = useState(""),
    [started, start] = useState(false);
  const ready = box.p && valid(s, box.age);
  const ref = useRef({ values: [] as number[], rejected: 0, last: 0, seq: -1 });
  const id = key(box.last?.p.deviceId ?? "", s);
  const targetM = Number(target);
  const allowed =
    targetM >= s.min &&
    targetM <= s.max &&
    !points.some((p, i) => i !== index && Math.abs(p.target - targetM) < 0.001);
  useEffect(() => {
    if (!started || index === null) return;
    function abort() {
      box.receive.current = undefined;
      start(false);
      report("Collection interrupted. Repeat this point.");
    }
    box.receive.current = (p: Packet) => {
      const next = p.sensors.find((t) => key(p.deviceId, t) === id),
        r = ref.current;
      const time = performance.now();
      if (!next || next.age >= 1000 || time - r.last >= 1000) {
        abort();
        return;
      }
      if (!valid(next, 0) || (p.seq <= r.seq && r.seq >= 0)) {
        r.values = [];
        r.rejected++;
      } else r.values.push(next.distanceM!);
      r.seq = p.seq;
      r.last = time;
      report(
        r.values.length + " / 15 consecutive • " + r.rejected + " rejected",
      );
      if (r.values.length === 15) {
        const values = r.values;
        const point = {
          target: targetM,
          raw: median(values),
          spread: Math.max(...values) - Math.min(...values),
          rejected: r.rejected,
        };
        update((old) =>
          [...old.slice(0, index), point, ...old.slice(index + 1)].slice(
            0,
            index < 3 ? 3 : 4,
          ),
        );
        start(false);
        select(null);
        choose(false);
        input("");
        report("");
        box.receive.current = undefined;
      }
    };
    const timer = setInterval(() => {
      if (performance.now() - ref.current.last >= 1000) abort();
    }, 100);
    return () => {
      clearInterval(timer);
      box.receive.current = undefined;
    };
  }, [started, index, id]);
  useEffect(() => {
    if ((!box.open || !box.p) && started) {
      start(false);
      report("Disconnected. Repeat this point.");
    }
  }, [box.open, box.p, started]);
  const fits = fit(points.slice(0, 3)),
    model = linear && fits.linear ? fits.linear : fits.offset;
  const test = points[3];
  return (
    <div className="cal">
      <h3>Bench calibration</h3>
      <label>
        <input
          type="checkbox"
          checked={confirmed}
          disabled={started}
          onChange={(e) => confirm(e.target.checked)}
        />{" "}
        Confirm the model, documented limits and mount above match the
        stationary fixture.
      </label>
      <p>
        Place a flat target square to the probe. Measure from the probe face.
        Use three references and a fourth independent check.
      </p>
      {points.map((pt, i) => (
        <div className="row" key={i}>
          {i === 3 ? "Check" : "P" + (i + 1)} · {distance(pt.target)} → median{" "}
          {distance(pt.raw)} · spread {distance(pt.spread)} · 15 valid /{" "}
          {pt.rejected} rejected{" "}
          <button
            disabled={started}
            onClick={() => {
              select(i);
              input(String(pt.target));
            }}
          >
            Repeat
          </button>
        </div>
      ))}
      {(points.length < 4 || index !== null) && (
        <div className="row">
          <label>
            {(index ?? points.length) === 3
              ? "Verification"
              : "Target " + ((index ?? points.length) + 1)}{" "}
            (m){" "}
            <input
              type="number"
              step=".01"
              min={s.min}
              max={s.max}
              value={target}
              disabled={started}
              onChange={(e) => input(e.target.value)}
            />
          </label>
          <button
            className="accent"
            disabled={!ready || !confirmed || !allowed || started}
            onClick={() => {
              select(index ?? points.length);
              ref.current = {
                values: [],
                last: performance.now(),
                seq: -1,
                rejected: 0,
              };
              start(true);
            }}
          >
            {points.length ? "Collect samples" : "Start Calibration"}
          </button>
          {started && (
            <button
              onClick={() => {
                start(false);
                report("Stopped");
              }}
            >
              Stop
            </button>
          )}{" "}
          {progress}
        </div>
      )}
      {points.length >= 3 && (
        <>
          <label>
            <input
              type="checkbox"
              checked={linear}
              disabled={!fits.linear || started}
              onChange={(e) => choose(e.target.checked)}
            />{" "}
            Scale + offset{" "}
            {fits.linear ? "available" : "unsupported by samples"}
          </label>
          <p>
            Range × {model.a.toFixed(4)} + {distance(model.b)}
          </p>
        </>
      )}
      {test && (
        <div className="row">
          Absolute check error · raw{" "}
          {distance(Math.abs(test.raw - test.target))} · corrected{" "}
          {distance(Math.abs(model.a * test.raw + model.b - test.target))}
          <button
            disabled={!ready || !confirmed || started || index !== null}
            onClick={() =>
              save({
                ...model,
                id: crypto.randomUUID(),
                saved: new Date().toISOString(),
              })
            }
          >
            Save dashboard profile
          </button>
        </div>
      )}
    </div>
  );
}
export function Device({
  box,
  profiles,
  setProfiles,
}: {
  box: Box;
  profiles: Profiles;
  setProfiles: (p: Profiles) => void;
}) {
  const [selection, pick] = useState(""),
    [cached, cache] = useState<Packet>();
  useEffect(() => {
    if (box.p) cache(box.p);
  }, [box.p]);
  const p = box.last?.p ?? cached;
  const s = p?.sensors.find((t) => t.id === selection) ?? p?.sensors[0];
  const id = s && p ? key(p.deviceId, s) : "";
  function store(next: Profiles) {
    try {
      localStorage.setItem("profiles", JSON.stringify(next));
      setProfiles(next);
    } catch {
      alert("Unable to save in browser storage");
    }
  }
  return (
    <div className="page">
      <h2>Vehicle hardware</h2>
      <div className="row">
        <button
          className="accent"
          onClick={box.open ? box.disconnect : () => box.connect()}
        >
          {box.open ? "Disconnect" : "Connect via USB"}
        </button>
        {!box.open && (
          <button onClick={() => box.connect(true)}>Connect via Wi-Fi</button>
        )}
        <select
          disabled={box.open}
          value={box.baud}
          onChange={(e) => box.change(+e.target.value)}
        >
          {[9600, 57600, 115200, 230400, 460800].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
        {box.message}
      </div>
      <p>
        ID {p?.deviceId ?? "—"}　 Firmware {p?.firmware ?? "—"}　{" "}
        {box.p ? box.last?.rate : 0} packets/s　 Last update{" "}
        {box.last ? Math.floor(box.age) + " ms ago" : "—"}　 Sequence{" "}
        {box.last?.p.seq ?? "—"}
      </p>
      <table>
        <thead>
          <tr>
            {["Probe", "Raw", "Filtered", "Dashboard", "Echo", "Age"].map(
              (h) => (
                <th key={h}>{h}</th>
              ),
            )}
          </tr>
        </thead>
        <tbody>
          {p?.sensors.map((t) => (
            <tr key={t.id}>
              <td>
                <button aria-pressed={s === t} onClick={() => pick(t.id)}>
                  {t.id} · {t.sector}
                </button>
              </td>
              <td>{box.p ? distance(t.distanceM) : "—"}</td>
              <td>{box.p ? distance(t.filteredM) : "—"}</td>
              <td>
                {distance(corrected(t, box.age, profiles[key(p.deviceId, t)]))}
              </td>
              <td>
                {box.p && box.age + t.age < 1000 ? t.status : "Unavailable"}
              </td>
              <td>{box.last ? Math.floor(box.age + t.age) + " ms" : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {s && (
        <>
          <h3>
            {s.model} · {s.output}
          </h3>
          <p>
            {s.min}–{s.max} m　 Mount x {s.x} m / z {s.z} m　 Yaw {s.yaw}°　
            Beam {s.beam}°　 Edit probe configuration in firmware.
          </p>
          {profiles[id] && (
            <div className="row">
              Dashboard calibration applied {profiles[id].saved} ·{" "}
              {profiles[id].id}{" "}
              {box.p && s.profile === profiles[id].id
                ? " · Device calibration applied"
                : ""}
              <button
                onClick={() => {
                  const next = { ...profiles };
                  delete next[id];
                  store(next);
                }}
              >
                Remove
              </button>
            </div>
          )}
        </>
      )}
      {s ? (
        <Calibration
          key={id}
          box={box}
          s={s}
          save={(profile) => store({ ...profiles, [id]: profile })}
        />
      ) : (
        <div className="row">
          <button disabled>Start Calibration</button>Waiting for a verified
          sensor stream
        </div>
      )}
    </div>
  );
}
