import React, { useState, useEffect } from "react";
import {
  ShieldCheck,
  TriangleAlert,
  CheckCircle2,
  Plus,
  Trash2,
} from "lucide-react";
import "./family.css";
export function TrustedNumbers() {
  const [numbers, change] = useState([""]),
    [enabled, enable] = useState(false),
    [configured, setup] = useState(false),
    [auto, automatic] = useState(false),
    [notice, say] = useState(""),
    [ready, loaded] = useState(false);
  function reset(c: any) {
    change(c.numbers.length ? c.numbers : [""]);
    enable(c.enabled);
    setup(c.configured);
    automatic(c.auto);
    loaded(true);
  }
  useEffect(() => {
    fetch("/api/family")
      .then((r) => r.json())
      .then(reset)
      .catch(() => say("Could not load settings."));
  }, []);
  async function save() {
    const all = numbers.map((n) => n.replace(/[ ()-]/g, "")).filter(Boolean);
    if (
      all.some((n) => !/^\+[1-9]\d{7,14}$/.test(n)) ||
      new Set(all).size !== all.length
    )
      return say(
        "Use unique international numbers, including + and country code.",
      );
    if (enabled && (!all.length || !configured))
      return say("Add a contact and configure Twilio first.");
    try {
      const r = await fetch("/api/family", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ numbers: all, enabled, auto }),
      });
      if (!r.ok) throw Error();
      reset(await r.json());
      say(
        enabled
          ? "Saved · automatic button texts enabled"
          : "Saved · texting off",
      );
    } catch {
      say("Not saved. Check the server and numbers.");
    }
  }
  return (
    <article className="trusted">
      <h3 className="row">
        <ShieldCheck />
        Trusted contacts
      </h3>
      <p>
        Up to five people who agreed to receive your alerts. Use +91 followed by
        the ten-digit number for India. Never add emergency service numbers.
      </p>
      {numbers.map((n, i) => (
        <div className="row" key={i}>
          <input
            type="tel"
            placeholder="+91…"
            aria-label={"Contact " + (i + 1)}
            value={n}
            onChange={(e) => {
              change(numbers.map((old, j) => (j === i ? e.target.value : old)));
              say("");
            }}
          />
          <button
            aria-label="Remove contact"
            onClick={() => {
              change(numbers.filter((_, j) => j !== i));
              say("");
            }}
          >
            <Trash2 size={16} />
          </button>
        </div>
      ))}
      <button
        disabled={numbers.length >= 5}
        onClick={() => {
          change([...numbers, ""]);
          say("");
        }}
      >
        <Plus size={16} />
        Add number
      </button>
      <p>
        {configured
          ? "Twilio credentials configured · sending may incur charges"
          : "Texting unavailable · set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM in .env.local and restart."}
      </p>
      <label>
        <input
          type="checkbox"
          disabled={!configured && !enabled}
          checked={enabled}
          onChange={(e) => {
            enable(e.target.checked);
            say("");
          }}
        />{" "}
        Send SOS with available location and “I am fine” texts from the ESP32
        buttons
      </label>
      <label>
        <input
          type="checkbox"
          disabled={!enabled}
          checked={auto}
          onChange={(e) => {
            automatic(e.target.checked);
            say("");
          }}
        />{" "}
        Also text after an uncancelled 10-second motion alert (experimental)
      </label>
      <p>
        The OK button also texts when cancelling a countdown. It cannot recall a
        sent SOS or cancel an ambulance. These contacts are separate from the
        phone's manual share contact.
      </p>
      <div className="row">
        <button disabled={!ready} className="accent" onClick={save}>
          Save contacts
        </button>
        <span role="status">{notice}</span>
      </div>
    </article>
  );
}
export function summary(r: any) {
  if (!r) return "Waiting for the laptop service";
  if (!r.details[0]?.ending) return r.details[0]?.status || "No confirmation";
  return r.details
    .map((d: any) => "••" + d.ending + " " + d.status)
    .join("  ·  ");
}
export function PanelAlert({
  p,
  sms,
  auto,
  online,
}: {
  p: any;
  sms: any;
  auto: boolean;
  online: boolean;
}) {
  const [hidden, hide] = useState("");
  const current =
    p?.firmware === "ESP32-3.0" && p.incident && p.stage !== "ready";
  const timed = p?.stage === "countdown";
  const ok = current
    ? ["reported", "resolved"].includes(p.stage)
    : sms?.kind === "ok";
  const info =
    sms &&
    (!current || (sms.id === p.incident && sms.kind === (ok ? "ok" : "sos"))) &&
    !timed
      ? sms
      : null;
  const done = info?.complete;
  const key =
    (current ? p.incident : sms?.id) +
    "-" +
    (timed ? "wait" : ok ? "ok" : "sos") +
    "-" +
    (done ? "sent" : info?.failed ? "failed" : "pending");
  const recent = info && Date.now() - info.created < 30000;
  if ((!current && !recent) || hidden === key) return null;
  const title = timed
    ? "Possible crash"
    : ok
      ? done
        ? "I’m OK message sent"
        : "I’m OK pressed"
      : done
        ? "SOS sent"
        : info?.failed
          ? "SOS · check delivery"
          : "SOS activated";
  const pending = info?.details[0]?.ending
    ? info.sent + " of " + info.total + " texts sent"
    : "No SMS confirmed";
  const Icon = ok ? CheckCircle2 : TriangleAlert;
  return (
    <div className="alarmShade" role="alertdialog" aria-label={title}>
      <section className={"panelAlert " + (ok ? "fine" : "")}>
        <Icon size={50} />
        <div className="alarmTag">
          {timed ? "MOTION ALERT" : "TRUSTED CONTACTS"}
        </div>
        <h1>{title}</h1>
        {timed ? (
          <>
            <strong>{p.seconds} s</strong>
            <p>Press the physical I’m OK button to stop the countdown.</p>
            <p>
              {!online
                ? "Messaging server offline"
                : auto
                  ? "Contact texts will be requested at zero."
                  : "Automatic crash texts are off."}
            </p>
          </>
        ) : (
          <>
            <p>{pending}</p>
            <div>{online ? summary(info) : "Laptop service offline"}</div>
            <p>
              {ok
                ? "I am fine. Contact responders separately."
                : "Ambulance dispatch is separate. Call 112 in an emergency."}
            </p>
          </>
        )}
        <button onClick={() => hide(key)}>Minimise alert</button>
      </section>
    </div>
  );
}
