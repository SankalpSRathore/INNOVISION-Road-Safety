import React from "react";
import {
  Hospital,
  Ambulance,
  ShieldPlus,
  Flame,
  Wrench,
  ArrowUpRight,
  Navigation2,
  Phone,
} from "lucide-react";
import type { Band } from "./Scene";
const categories = [
  ["Hospital", Hospital, "#007769"],
  ["Ambulance", Ambulance, "#b6414f"],
  ["Police", ShieldPlus, "#355eb0"],
  ["Fire", Flame, "#c05019"],
  ["Mechanic", Wrench, "#536278"],
] as const;
export function Assistance({
  nearby,
  open,
  navigate,
}: {
  nearby: any;
  open?: (k: string) => void;
  navigate?: (place: any) => void;
}) {
  const places: any[] = nearby?.places || [];
  return (
    <section className={open ? "quick" : "listings"}>
      <div className="heading">
        <b>Nearby help</b>
        <small>
          {nearby?.status || "Waiting for GPS"}
          {nearby?.time
            ? " · " +
              new Date(nearby.time).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              })
            : ""}
        </small>
      </div>
      {open ? (
        <div className="shortcuts">
          {categories.map(([name, Icon, color]) => {
            const first = places.find((p) => p.kind === name);
            return (
              <button
                onClick={() => open(name)}
                key={name}
                style={{ color }}
                title={first?.name || name}
              >
                <Icon size={21} />
                <span>{name}</span>
                {first && <small>{(first.metres / 1000).toFixed(1)} km</small>}
              </button>
            );
          })}
        </div>
      ) : (
        <>
          <p>
            Straight-line distances within about 6.5 km. Listings do not confirm
            availability or ambulance dispatch.
          </p>
          {categories.map(([name, Icon, color]) => {
            const group = places.filter((p) => p.kind === name);
            return (
              <div key={name} id={"help-" + name}>
                <h3 className="row">
                  <Icon color={color} />
                  {name}{" "}
                  <small>{group.length ? "" : "· No listing available"}</small>
                </h3>
                {group.map((r, i) => (
                  <article key={i} className="facility">
                    <div>
                      <b>{r.name}</b>
                      <small>
                        {r.address || "Address unavailable"} · {r.metres} m
                      </small>
                    </div>
                    {r.phone ? (
                      <a href={"tel:" + r.phone}>
                        <Phone size={14} /> {r.phone}
                      </a>
                    ) : (
                      <small>No public number</small>
                    )}
                    <button onClick={() => navigate?.(r)}>
                      <Navigation2 size={15} />
                      Route
                    </button>
                    <a
                      href={
                        "https://www.google.com/maps/dir/?api=1&destination=" +
                        r.lat +
                        "," +
                        r.lon
                      }
                      target="_blank"
                      rel="noreferrer"
                    >
                      Maps <ArrowUpRight size={14} />
                    </a>
                  </article>
                ))}
              </div>
            );
          })}
        </>
      )}
      {nearby?.time && (
        <small>
          Air distance ·{" "}
          <a href="https://www.openstreetmap.org/copyright" target="_blank">
            © OpenStreetMap contributors
          </a>
        </small>
      )}
    </section>
  );
}
export function Scope({ bands }: { bands: Band[] }) {
  if (!bands.length) return null;
  const first = bands[0];
  const extent = Math.max(
    3.2,
    ...bands.map((b) => Math.hypot(b.s.x, b.s.z) + b.d + 0.26),
  );
  const scale = 72 / extent;
  return (
    <div className="scope" aria-label="Measured range from probe">
      <svg viewBox="-80 -80 160 160">
        {[1, 2, 3].map((i) => (
          <circle
            key={i}
            cx="0"
            cy="0"
            r={i * 24}
            fill="none"
            stroke="#ffffff29"
            strokeDasharray="3 4"
          />
        ))}
        <g transform={"scale(" + scale + ")"}>
          <rect
            x="-.93"
            y="-2.18"
            width="1.86"
            height="4.34"
            rx=".42"
            fill="#e5ecf4"
          />
          <rect
            x="-.74"
            y="-1.36"
            width="1.48"
            height="2.81"
            rx=".35"
            fill="#36485d"
          />
          <rect
            x="-.62"
            y="-.56"
            width="1.24"
            height="1.34"
            rx=".15"
            fill="#b7c8d9"
          />
          <path d="M-.73 1.93H.73" stroke="#ff6258" strokeWidth=".13" />
          {bands.map(({ s, d, color }) => {
            const a = (s.beam * Math.PI) / 360,
              x = d * Math.sin(a),
              z = -d * Math.cos(a);
            const arc =
              "M " +
              -x +
              " " +
              z +
              " A " +
              d +
              " " +
              d +
              " 0 0 1 " +
              x +
              " " +
              z;
            return (
              <g
                key={s.id}
                transform={
                  "translate(" + s.x + " " + s.z + ") rotate(" + s.yaw + ")"
                }
              >
                <path d={arc + " L0 0Z"} fill={color} fillOpacity=".28" />
                <path
                  d={arc}
                  stroke={color}
                  strokeWidth={3 / scale}
                  fill="none"
                  strokeLinecap="round"
                />
                <path
                  d={"M0 0V" + -d + "m-.10 0h.20"}
                  stroke="white"
                  strokeWidth={1.3 / scale}
                />
                <circle r={2.5 / scale} fill={color} />
              </g>
            );
          })}
        </g>
      </svg>
      <b style={{ color: first.color }}>{first.d.toFixed(2)} m</b>
      <small>
        {first.s.sector} probe · {first.s.beam}°
      </small>
    </div>
  );
}
