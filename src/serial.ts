import { useEffect, useRef, useState } from "react";
import { Packet, stream } from "./core";
export function useBox(now: number) {
  const [last, set] = useState<{ p: Packet; time: number; rate: number }>();
  const [message, msg] = useState("Disconnected"),
    [open, active] = useState(false);
  const [baud, change] = useState(115200);
  const activePort = useRef<SerialPort>();
  const wireless = useRef(false);
  const receive = useRef<(p: Packet) => void>();
  const session = useRef<{
    cancel: boolean;
    reader?: ReadableStreamDefaultReader<Uint8Array>;
  }>();
  function disconnect() {
    if (session.current) {
      session.current.cancel = true;
      void session.current.reader?.cancel().catch(() => {});
    }
    set(undefined);
  }
  useEffect(() => disconnect, []);
  async function connect(wifi = false) {
    if (session.current) return;
    if (!wifi && !navigator.serial)
      return msg("Use Chrome or Edge on localhost for USB.");
    const job: {
      cancel: boolean;
      reader?: ReadableStreamDefaultReader<Uint8Array>;
    } = { cancel: false };
    wireless.current = wifi;
    session.current = job;
    active(true);
    msg("Choose a serial port");
    let port: SerialPort | undefined;
    try {
      let prev: Packet | undefined,
        times: number[] = [];
      const consume = stream((p) => {
        if (
          job.cancel ||
          (prev &&
            (p.deviceId !== prev.deviceId ||
              (p.seq <= prev.seq && p.boot === prev.boot)))
        )
          return;
        prev = p;
        const time = performance.now();
        times = times.filter((t) => time - t < 1000);
        times.push(time);
        receive.current?.(p);
        set({ p, time, rate: times.length });
      });
      if (wifi) {
        msg("Connecting over Wi-Fi");
        while (!job.cancel) {
          try {
            const before = performance.now();
            const response = await fetch("/api/box");
            if (response.ok) {
              const frame = await response.json();
              frame.latency = Math.round(performance.now() - before);
              consume(JSON.stringify(frame) + "\n");
            } else msg("Check BOX_IP and BOX_TOKEN");
          } catch {
            msg("Reconnecting");
          }
          await new Promise((resolve) => setTimeout(resolve, 140));
        }
        msg("Disconnected");
        return;
      }
      port = await navigator.serial.requestPort();
      if (job.cancel) return;
      await port.open({ baudRate: baud });
      activePort.current = port;
      msg("Waiting for INNOVISION packet");
      const reader = (job.reader = port.readable!.getReader());
      const decoder = new TextDecoder();
      while (!job.cancel) {
        const { done, value } = await reader.read();
        if (done) break;
        consume(decoder.decode(value, { stream: true }));
      }
      msg(job.cancel ? "Disconnected" : "USB stream ended");
    } catch (e: any) {
      msg(
        job.cancel || e.name === "NotFoundError"
          ? "Disconnected"
          : "USB unavailable. Close Serial Monitor, check the cable and retry.",
      );
    } finally {
      set(undefined);
      job.reader?.releaseLock();
      await port?.close().catch(() => {});
      activePort.current = undefined;
      wireless.current = false;
      session.current = undefined;
      active(false);
    }
  }
  const age = last ? Math.max(0, now - last.time) : Infinity;
  return {
    async confirmSent(id: string) {
      if (!/^[a-zA-Z0-9_-]{4,90}$/.test(id)) return;
      if (wireless.current) {
        await fetch("/api/box-sent", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id }),
        });
      } else {
        const writer = activePort.current?.writable?.getWriter();
        if (!writer) return;
        try {
          await writer.write(new TextEncoder().encode("sent:" + id + "\n"));
        } finally {
          writer.releaseLock();
        }
      }
    },
    receive,
    last,
    age,
    p: age < 1500 ? last?.p : undefined,
    open,
    message: last
      ? age < 1500
        ? last.p.firmware.startsWith("ESP32")
          ? "ESP32 connected"
          : "INNOVISION connected"
        : "Telemetry stale • reconnect if restarted"
      : message,
    baud,
    change,
    connect,
    disconnect,
  };
}
export type Box = ReturnType<typeof useBox>;
