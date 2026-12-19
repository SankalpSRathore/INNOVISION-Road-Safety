// Partner credentials live only on the laptop. A local record is not an acknowledgment.
export function dispatch(env, sql, broadcast) {
  const enabled =
    env.DISPATCH_SEND === "true" &&
    env.DISPATCH_URL?.startsWith("https://") &&
    !!env.DISPATCH_TOKEN;
  const endpoint = env.DISPATCH_URL?.replace(/\/+$/, "");
  const read = (id) =>
    sql("SELECT id,status,updated FROM ambulance WHERE id=?").get(id);
  function enqueue(packet, entry) {
    const id = packet.incident;
    if (["reported", "resolved"].includes(packet.stage)) {
      sql(
        "UPDATE ambulance SET status='Stopped locally',updated=? WHERE id=? AND status='Pending'",
      ).run(Date.now(), id);
      return;
    }
    if (
      !enabled ||
      packet.stage !== "queued" ||
      !(
        ["button", "phone"].includes(packet.trigger) ||
        (packet.trigger === "impact_rotation" && env.AUTO_VALIDATED === "true")
      )
    )
      return;
    const g = entry.phone?.gps;
    const location =
      g &&
      Date.now() - g.time < 5000 &&
      Date.now() - g.time >= -2000 &&
      g.accuracy <= 100
        ? {
            lat: g.lat,
            lon: g.lon,
            accuracy: g.accuracy,
            fixTime: g.time,
            ageMs: Math.max(0, Date.now() - g.time),
          }
        : null;
    const payload = JSON.stringify({
      id,
      trigger: packet.trigger,
      recordedAt: entry.time,
      location,
    });
    sql("INSERT OR IGNORE INTO ambulance VALUES(?,?,?,?,?,?,?)").run(
      id,
      entry.time,
      entry.time,
      location ? "Pending" : "No fresh location · call 112",
      0,
      entry.time,
      payload,
    );
  }
  let busy = false;
  async function pump() {
    if (!enabled || busy) return;
    const now = Date.now();
    const row = sql(
      "SELECT * FROM ambulance WHERE status IN ('Pending','Provider received','Responder acknowledged') AND next<=? ORDER BY next LIMIT 1",
    ).get(now);
    if (!row) return;
    busy = true;
    const send = row.status === "Pending";
    let status = row.status,
      delay = send ? 2 ** row.tries * 2000 : 15000;
    try {
      if (send && (now - row.created > 60000 || row.tries >= 4))
        status = "Unconfirmed · call 112";
      else if (!send && now - row.created > 3600000)
        delay = Number.MAX_SAFE_INTEGER - now;
      else {
        const r = await fetch(
          endpoint + (send ? "" : "/" + encodeURIComponent(row.id)),
          {
            method: send ? "POST" : "GET",
            redirect: "error",
            signal: AbortSignal.timeout(5000),
            headers: {
              Authorization: "Bearer " + env.DISPATCH_TOKEN,
              "Content-Type": "application/json",
              "Idempotency-Key": row.id,
            },
            body: send ? row.payload : undefined,
          },
        );
        const result = r.ok ? await r.json() : null;
        const stages = [
          "Provider received",
          "Responder acknowledged",
          "Ambulance assigned",
        ];
        const stage = { received: 0, acknowledged: 1, assigned: 2 }[
          result?.status
        ];
        if (
          result?.id === row.id &&
          Number.isInteger(stage) &&
          stage > stages.indexOf(status)
        )
          status = stages[stage];
      }
    } catch {
    } finally {
      busy = false;
      sql(
        "UPDATE ambulance SET status=?,updated=?,tries=tries+?,next=? WHERE id=? AND status=?",
      ).run(status, Date.now(), send ? 1 : 0, now + delay, row.id, row.status);
      if (status !== row.status) broadcast({ changed: true });
    }
  }
  setInterval(pump, 1000).unref();
  return { read, enqueue, enabled: !!enabled };
}
