export type Probe = {
  id: string;
  sector: "front" | "rear";
  model: string;
  output: "pulse" | "distance";
  min: number;
  max: number;
  x: number;
  z: number;
  yaw: number;
  beam: number;
  age: number;
  status: string;
  distanceM: number | null;
  filteredM?: number;
  profile?: string;
};
export type Packet = {
  io?: boolean;
  storage?: boolean;
  boot?: string;
  latency?: number;
  imu?: number[];
  incident?: string;
  smsAck?: boolean;
  stageAge?: number;
  hz?: number;
  type: "telemetry";
  product: "INNOVISION";
  deviceId: string;
  firmware: string;
  seq: number;
  sensors: Probe[];
  lat?: number;
  lon?: number;
  heading?: number;
  speedKmh?: number;
  navAge?: number;
  leds?: { red: boolean; green: boolean; yellow: boolean };
  buzzer?: boolean;
  stage?: string;
  seconds?: number;
};
export type Profile = { saved?: string; a: number; b: number; id: string };
export const finite = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);
const name = (s: any) =>
  typeof s === "string" && s.trim().length > 0 && s.length < 90;
export function parse(line: string): Packet | null {
  try {
    const p = JSON.parse(line);
    if (
      p?.product !== "INNOVISION" ||
      p.type !== "telemetry" ||
      !name(p.deviceId) ||
      !name(p.firmware) ||
      !Number.isSafeInteger(p.seq) ||
      p.seq < 0 ||
      !Array.isArray(p.sensors) ||
      !p.sensors.length ||
      p.sensors.length > 12
    )
      return null;
    const ids = new Set();
    for (const s of p.sensors) {
      if (
        !name(s.id) ||
        ids.has(s.id) ||
        !name(s.model) ||
        !["pulse", "distance"].includes(s.output) ||
        !["front", "rear"].includes(s.sector) ||
        ![s.min, s.max, s.x, s.z, s.yaw, s.beam, s.age].every(finite) ||
        s.min <= 0 ||
        s.max <= s.min ||
        s.age < 0 ||
        s.beam <= 0 ||
        s.beam > 180 ||
        !name(s.status)
      )
        return null;
      ids.add(s.id);
      if (
        s.status === "ok" &&
        (!finite(s.distanceM) || s.distanceM < s.min || s.distanceM > s.max)
      )
        s.status = "invalid";
    }
    if (typeof p.stage !== "string") delete p.stage;
    if (!finite(p.seconds)) delete p.seconds;
    return p;
  } catch {
    return null;
  }
}
export function key(device: string, s: Probe) {
  return JSON.stringify([
    device,
    s.id,
    s.model,
    s.output,
    s.sector,
    s.x,
    s.z,
    s.yaw,
    s.beam,
    s.min,
    s.max,
  ]);
}
export function valid(s: Probe, elapsed: number) {
  return (
    elapsed >= 0 &&
    elapsed + s.age < 1000 &&
    s.status === "ok" &&
    finite(s.distanceM) &&
    s.distanceM >= s.min &&
    s.distanceM <= s.max
  );
}
export function corrected(s: Probe, elapsed: number, profile?: Profile) {
  if (!valid(s, elapsed)) return null;
  const base = finite(s.filteredM) ? s.filteredM : s.distanceM!;
  if (base < s.min || base > s.max) return null;
  const value = profile ? profile.a * base + profile.b : base;
  return value >= s.min && value <= s.max ? value : null;
}
export function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return (
    (sorted[Math.floor((sorted.length - 1) / 2)] +
      sorted[Math.floor(sorted.length / 2)]) /
    2
  );
}
export type Point = {
  target: number;
  raw: number;
  spread: number;
  rejected: number;
};
export function fit(points: Point[]) {
  const mean = (list: number[]) =>
    list.reduce((a, b) => a + b, 0) / list.length;
  const x = mean(points.map((p) => p.raw)),
    y = mean(points.map((p) => p.target));
  const a =
    points.reduce((v, p) => v + (p.raw - x) * (p.target - y), 0) /
    points.reduce((v, p) => v + (p.raw - x) ** 2, 0);
  const error = (scale: number) =>
    Math.sqrt(
      mean(points.map((p) => (scale * (p.raw - x) + y - p.target) ** 2)),
    );
  const justify =
    points.length === 3 &&
    a > 0.8 &&
    a < 1.2 &&
    error(1) - error(a) > Math.max(0.005, ...points.map((p) => p.spread / 2));
  return {
    offset: { a: 1, b: y - x },
    linear: justify ? { a, b: y - a * x } : null,
  };
}
export const levels: Record<string, string> = {
  ready: "Ready",
  countdown: "Possible crash",
  sending: "Sending SOS",
  queued: "SOS active",
  received: "Server received",
  ack: "Responder acknowledged",
  reported: "Driver reports OK",
  resolved: "Countdown cancelled",
};
export function stream(onPacket: (p: Packet) => void) {
  let buffer = "",
    discard = false;
  return (text: string) => {
    for (const ch of text) {
      if (ch === "\n") {
        const packet = discard ? null : parse(buffer);
        buffer = "";
        discard = false;
        if (packet) onPacket(packet);
      } else if (buffer.length >= 16384) discard = true;
      else if (!discard) buffer += ch;
    }
  };
}
export function roadOffset(z: number, speed: number, dt: number) {
  return speed > 0 && finite(speed)
    ? (z + (speed / 3.6) * Math.min(dt, 0.1)) % 6
    : z;
}
