import React, { useEffect, useState, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Loader } from "@googlemaps/js-api-loader";
import { Crosshair, Layers, Navigation, CloudSun } from "lucide-react";
import { analyze } from "./route.mjs";
type Props = {
  route: number[][];
  fix?: number[];
  heading?: number;
  source: string;
  accuracy?: number;
};
const apiKey = import.meta.env.VITE_GOOGLE_MAPS_KEY;
const loader = apiKey ? new Loader({ apiKey, version: "weekly" }) : null;
const latlng = (p: number[]): [number, number] => [p[1], p[0]];
export function MapPane(props: Props) {
  const { route, fix, heading, source } = props;
  const [terrain, toggle] = useState(false),
    [follow, track] = useState(true),
    [failed, fail] = useState(false),
    [offline, off] = useState(false);
  const accuracy = useRef(props.accuracy);
  accuracy.current = props.accuracy;
  const node = useRef<HTMLDivElement>(null),
    move = useRef<(f?: number[], h?: number, follow?: boolean) => void>();
  const recenter = useRef<() => void>();
  useEffect(() => {
    let gone = false,
      dispose = () => {};
    const start = fix ?? route[0];
    const bends = analyze(route).bends;
    off(false);
    function fallback() {
      const map = L.map(node.current!, { zoomControl: false }).setView(
        latlng(start),
        16,
      );
      L.control.zoom({ position: "bottomright" }).addTo(map);
      L.tileLayer(
        terrain
          ? "https://tile.opentopomap.org/{z}/{x}/{y}.png"
          : "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
        {
          maxZoom: terrain ? 17 : 19,
          attribution:
            '© <a href="https://openstreetmap.org/copyright">OpenStreetMap</a> contributors' +
            (terrain
              ? ' · SRTM · <a href="https://opentopomap.org">OpenTopoMap CC BY-SA</a>'
              : ""),
        },
      )
        .on("tileerror", () => off(true))
        .addTo(map);
      L.polyline(route.map(latlng), { weight: 6, color: "#00897d" }).addTo(map);
      for (const b of bends)
        L.circleMarker(latlng(route[b.i]), {
          radius: 5,
          color: "#223",
          fillColor: "#ffbf51",
          fillOpacity: 1,
        }).addTo(map);
      const ring = L.circle(latlng(start), {
        radius: 0,
        color: "#247eb0",
        weight: 1,
      });
      const marker = L.marker(latlng(start), {
        icon: L.divIcon({
          className: "vehicle",
          iconSize: [32, 32],
          html: "<div></div>",
        }),
      });
      map.on("dragstart", () => track(false));
      move.current = (f, h, focus) => {
        if (!f) {
          ring.remove();
          marker.remove();
          return;
        }
        ring
          .setLatLng(latlng(f))
          .setRadius(accuracy.current ?? 0)
          .addTo(map);
        marker.setLatLng(latlng(f)).addTo(map);
        const icon = marker.getElement()?.firstElementChild as HTMLElement;
        if (icon) {
          icon.style.transform = "rotate(" + (h ?? 0) + "deg)";
          icon.className = h === undefined ? "dot" : "";
        }
        if (focus) map.panTo(latlng(f), { animate: false });
      };
      recenter.current = () =>
        map.fitBounds(route.map(latlng), { padding: [30, 30] });
      const observer = new ResizeObserver(() => map.invalidateSize());
      observer.observe(node.current!);
      dispose = () => {
        observer.disconnect();
        map.remove();
      };
    }
    async function init() {
      if (!loader || failed) fallback();
      else
        try {
          await loader.load();
          if (gone) return;
          const point = (p: number[]) => ({ lat: p[1], lng: p[0] });
          const map = new google.maps.Map(node.current!, {
            center: point(start),
            zoom: 16,
            mapTypeId: terrain ? "terrain" : "roadmap",
            mapTypeControl: true,
            streetViewControl: false,
            fullscreenControl: false,
          });
          map.addListener("dragstart", () => track(false));
          new google.maps.Polyline({
            map,
            path: route.map(point),
            strokeColor: "#00897d",
            strokeWeight: 6,
          });
          bends.forEach(
            (b) =>
              new google.maps.Circle({
                map,
                center: point(route[b.i]),
                radius: 6,
                fillColor: "#ffbd57",
                fillOpacity: 1,
                strokeWeight: 1,
              }),
          );
          new google.maps.TrafficLayer().setMap(map);
          const ring = new google.maps.Circle({
            map,
            strokeWeight: 1,
            fillOpacity: 0.07,
          });
          const marker = new google.maps.Marker({ map });
          move.current = (f, h, focus) => {
            marker.setVisible(!!f);
            if (f) {
              ring.setCenter(point(f));
              ring.setRadius(accuracy.current ?? 0);
              marker.setPosition(point(f));
              marker.setIcon({
                path:
                  h === undefined
                    ? google.maps.SymbolPath.CIRCLE
                    : google.maps.SymbolPath.FORWARD_CLOSED_ARROW,
                rotation: h,
                scale: 6,
                fillColor: "#00897d",
                fillOpacity: 1,
                strokeColor: "white",
                strokeWeight: 2,
              });
              if (focus) map.setCenter(point(f));
            }
          };
          recenter.current = () => {
            const bounds = new google.maps.LatLngBounds();
            route.forEach((p) => bounds.extend(point(p)));
            map.fitBounds(bounds);
          };
          dispose = () => google.maps.event.clearInstanceListeners(map);
        } catch {
          if (!gone) fail(true);
        }
      move.current?.(fix, heading, follow);
    }
    void init();
    return () => {
      gone = true;
      dispose();
      move.current = undefined;
      if (node.current) node.current.innerHTML = "";
    };
  }, [terrain, route, failed]);
  useEffect(() => {
    move.current?.(fix, heading, follow);
  }, [fix, heading, follow]);
  return (
    <section className="left">
      <Weather fix={fix} />
      <div className="map">
        <div className="tiles" ref={node} />
        <div className="tools">
          <button onClick={() => toggle(!terrain)}>
            <Layers size={16} />
            {terrain ? "Roads" : "Terrain"}
          </button>
          <button aria-pressed={follow} onClick={() => track(!follow)}>
            Follow
          </button>
          <button
            title="Recenter"
            onClick={() => {
              if (fix) {
                track(true);
                move.current?.(fix, heading, true);
              } else recenter.current?.();
            }}
          >
            <Crosshair size={17} />
          </button>
        </div>
        <div className="location">
          <Navigation size={14} />
          {source}
          {offline ? " · Tiles unavailable" : ""}
        </div>
      </div>
    </section>
  );
}
function Weather({ fix }: { fix?: number[] }) {
  const zone = fix?.map((n) => n.toFixed(2)).join(",");
  const [alert, setAlert] = useState<{
    event: string;
    sender: string;
    checked: string;
    end: number;
    details: string;
  } | null>();
  const [data, set] = useState<any>(),
    [show, expand] = useState(false);
  useEffect(() => {
    set(undefined);
    expand(false);
    setAlert(undefined);
    if (!zone) return;
    const [lon, lat] = zone.split(",");
    const ctrl = new AbortController();
    const load = () => {
      const token = import.meta.env.VITE_OPENWEATHER_KEY;
      if (token)
        fetch(
          "https://api.openweathermap.org/data/3.0/onecall?lat=" +
            lat +
            "&lon=" +
            lon +
            "&exclude=current,minutely,hourly,daily&appid=" +
            encodeURIComponent(token),
          { signal: ctrl.signal },
        )
          .then(async (response) => {
            if (!response.ok) throw Error();
            const json = await response.json();
            if (ctrl.signal.aborted) return;
            if (!Array.isArray(json.alerts)) {
              setAlert(undefined);
              return;
            }
            const a = json.alerts.find(
              (a: any) =>
                typeof a.event === "string" &&
                typeof a.sender_name === "string" &&
                a.sender_name.trim() &&
                a.start * 1000 <= Date.now() &&
                a.end * 1000 > Date.now(),
            );
            setAlert(
              a
                ? {
                    event: a.event,
                    sender: a.sender_name,
                    checked: new Date().toLocaleString(),
                    end: a.end * 1000,
                    details: String(a.description ?? ""),
                  }
                : null,
            );
          })
          .catch(() => {
            if (!ctrl.signal.aborted) setAlert(undefined);
          });
      fetch(
        "https://api.open-meteo.com/v1/forecast?latitude=" +
          lat +
          "&longitude=" +
          lon +
          "&current=temperature_2m,weather_code,precipitation,wind_speed_10m,visibility&timeformat=unixtime",
        { signal: ctrl.signal },
      )
        .then((r) => r.json())
        .then((d) => {
          if (d.current && Math.abs(Date.now() / 1000 - d.current.time) < 3600)
            set(d.current);
          else set(undefined);
        })
        .catch(() => {
          if (!ctrl.signal.aborted) set(undefined);
        });
    };
    load();
    const interval = setInterval(load, 600000);
    return () => {
      clearInterval(interval);
      ctrl.abort();
    };
  }, [zone]);
  const code = data?.weather_code;
  const condition =
    code >= 95
      ? "Thunderstorm"
      : code >= 80
        ? "Showers"
        : code >= 70
          ? "Snow"
          : code >= 51
            ? "Rain / drizzle"
            : code >= 45
              ? "Fog"
              : code >= 1
                ? "Cloud cover"
                : "Clear";
  const active = alert && alert.end > Date.now() ? alert : null;
  return (
    <div className="weather">
      <CloudSun size={22} />
      {data ? (
        <a
          href="https://open-meteo.com/"
          target="_blank"
          title={new Date(data.time * 1000).toLocaleString()}
        >
          {Math.round(data.temperature_2m)}°C · {condition} ·{" "}
          {data.wind_speed_10m} km/h · {data.precipitation} mm ·{" "}
          {data.visibility ?? "—"} m
        </a>
      ) : (
        "Weather unavailable"
      )}
      {active ? (
        <button className="alert" onClick={() => expand(!show)}>
          {active.event} ▾
        </button>
      ) : (
        <span>
          {alert === undefined
            ? "Alerts unavailable"
            : "No active alerts returned"}
        </span>
      )}
      {show && active && (
        <aside>
          <b>{active.sender} · OpenWeather</b>
          <br />
          Feed updated {active.checked}
          <br />
          {active.details}
        </aside>
      )}
    </div>
  );
}
