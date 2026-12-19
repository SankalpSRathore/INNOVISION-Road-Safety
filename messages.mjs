// Server-side only. No phone numbers or Twilio credentials in ESP firmware.
export const validPhone = (n) =>
  typeof n === "string" && /^\+[1-9]\d{7,14}$/.test(n);
export function messages(env, db, get, save, notify, transport = fetch) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS family_sms(id TEXT,kind TEXT,created INTEGER,contacts TEXT,PRIMARY KEY(id,kind))",
  );
  const sql = (q) => db.prepare(q);
  const account = env.TWILIO_ACCOUNT_SID,
    from = env.TWILIO_FROM;
  const configured = !!(
    /^AC[0-9a-f]{32}$/i.test(account) &&
    env.TWILIO_AUTH_TOKEN &&
    validPhone(from)
  );
  const base =
    "https://api.twilio.com/2010-04-01/Accounts/" + account + "/Messages";
  const headers = {
    Authorization:
      "Basic " +
      Buffer.from(account + ":" + env.TWILIO_AUTH_TOKEN).toString("base64"),
  };
  const settings = () => ({
    configured,
    numbers: JSON.parse(get("familyNumbers") || "[]"),
    enabled: get("smsEnabled") === "yes",
    auto: get("smsImpact") === "yes",
  });
  function configure(data) {
    if (
      !Array.isArray(data?.numbers) ||
      data.numbers.length > 5 ||
      !data.numbers.every(validPhone)
    )
      return false;
    const numbers = [...new Set(data.numbers)];
    if (data.enabled && (!configured || !numbers.length)) return false;
    save("familyNumbers", JSON.stringify(numbers));
    save("smsEnabled", data.enabled === true ? "yes" : "no");
    save("smsImpact", data.auto === true ? "yes" : "no");
    return true;
  }
  const read = (id, kind) =>
    sql("SELECT * FROM family_sms WHERE id=? AND kind=?").get(id, kind);
  function report(id, kind) {
    const row = read(id, kind);
    if (!row) return null;
    const result = JSON.parse(row.contacts);
    const sent = result.filter((v) =>
      ["sent", "delivered"].includes(v.status),
    ).length;
    const delivered = result.filter((v) => v.status === "delivered").length;
    const failed = result.filter((v) =>
      ["failed", "undelivered", "canceled", "unknown"].includes(v.status),
    ).length;
    return {
      id,
      kind,
      created: row.created,
      sent,
      delivered,
      failed,
      total: result.length,
      complete: sent === result.length && sent > 0,
      details: result.map((v) => ({
        ending: v.to?.slice(-4),
        status: v.status,
      })),
    };
  }
  function latest() {
    const row = sql(
      "SELECT id,kind FROM family_sms ORDER BY created DESC,rowid DESC LIMIT 1",
    ).get();
    return row ? report(row.id, row.kind) : null;
  }
  const delay = (ms) => new Promise((r) => setTimeout(r, ms));
  async function submit(id, kind, index, to, body) {
    function update(status) {
      const row = read(id, kind);
      if (!row) return;
      const results = JSON.parse(row.contacts);
      results[index].status = status;
      sql("UPDATE family_sms SET contacts=? WHERE id=? AND kind=?").run(
        JSON.stringify(results),
        id,
        kind,
      );
      notify();
    }
    const opts = () => ({
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(7000),
    });
    try {
      let response = await transport(base + ".json", {
        ...opts(),
        method: "POST",
        body: new URLSearchParams({ From: from, To: to, Body: body }),
      });
      let sid;
      for (let i = 0; i < 25; i++) {
        if (!response.ok) {
          update(!sid && response.status < 500 ? "failed" : "unknown");
          return;
        }
        const data = await response.json();
        if (
          !/^SM[0-9a-f]{32}$/i.test(data.sid) ||
          (sid && data.sid !== sid) ||
          data.to !== to
        )
          throw Error();
        sid = data.sid;
        const status = data.status;
        if (
          ![
            "queued",
            "accepted",
            "sending",
            "sent",
            "delivered",
            "failed",
            "undelivered",
            "canceled",
          ].includes(status)
        )
          throw Error();
        update(status);
        if (
          ["sent", "delivered", "failed", "undelivered", "canceled"].includes(
            status,
          )
        )
          return;
        await delay(2000);
        response = await transport(base + "/" + sid + ".json", opts());
      }
      update("unknown");
    } catch {
      update("unknown");
    }
  }
  function enqueue(packet, entry) {
    const id = packet.incident;
    const kind =
      packet.stage === "queued"
        ? "sos"
        : ["reported", "resolved"].includes(packet.stage)
          ? "ok"
          : null;
    if (
      !kind ||
      read(id, kind) ||
      packet.firmware !== "ESP32-3.0" ||
      packet.product !== "INNOVISION" ||
      packet.type !== "telemetry"
    )
      return;
    const cfg = settings();
    let reason =
      !cfg.enabled || !configured
        ? "SMS disabled"
        : !cfg.numbers.length
          ? "No numbers saved"
          : null;
    if (
      !Number.isFinite(packet.stageAge) ||
      packet.stageAge < 0 ||
      packet.stageAge > 30000
    )
      reason = "Event too old";
    if (kind === "sos" && packet.trigger === "impact_rotation" && !cfg.auto)
      reason = "Automatic crash SMS disabled";
    if (
      !["button", "phone", "impact_rotation", "ok_button"].includes(
        packet.trigger,
      )
    )
      reason = "Unknown trigger";
    if (kind === "sos" && packet.trigger === "ok_button") return;
    const results = reason
      ? [{ status: reason }]
      : cfg.numbers.map((to) => ({ to, status: "submitting" }));
    sql("INSERT INTO family_sms VALUES (?,?,?,?)").run(
      id,
      kind,
      entry.time,
      JSON.stringify(results),
    );
    if (reason) return;
    const g = entry.phone?.gps;
    const fix =
      g &&
      Number.isFinite(g.lat) &&
      Number.isFinite(g.lon) &&
      entry.time - g.time >= -2000 &&
      entry.time - g.time < 5000 &&
      g.accuracy <= 100;
    const location = fix
      ? " https://maps.google.com/?q=" +
        g.lat.toFixed(6) +
        "," +
        g.lon.toFixed(6)
      : " Location unavailable.";
    const body =
      kind === "ok"
        ? "INNOVISION: I am fine. This is my OK update."
        : "INNOVISION SOS: " +
          (packet.trigger === "impact_rotation" ? "Possible crash. " : "") +
          "Please contact me and arrange help." +
          location;
    cfg.numbers.forEach((n, i) => void submit(id, kind, i, n, body));
  }
  return {
    settings,
    configure,
    latest,
    report,
    enqueue,
    remove: (id) => sql("DELETE FROM family_sms WHERE id=?").run(id),
  };
}
