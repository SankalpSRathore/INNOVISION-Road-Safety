import { metres } from "./src/route.mjs";
export function rank(elements, center) {
  const places = [],
    seen = new Set();
  for (const element of elements) {
    const t = element.tags || {},
      pos = element.center || element;
    const kind =
      t.emergency === "ambulance_station" ||
      t.healthcare === "ambulance_station"
        ? "Ambulance"
        : t.amenity === "police"
          ? "Police"
          : t.amenity === "fire_station"
            ? "Fire"
            : t.shop === "car_repair" || t.craft === "car_repair"
              ? "Mechanic"
              : t.amenity === "hospital" || t.healthcare === "hospital"
                ? "Hospital"
                : "";
    if (!kind || !Number.isFinite(pos.lon) || !Number.isFinite(pos.lat))
      continue;
    const name =
      t["name:en"] ||
      t.name ||
      (kind === "Fire" ? "Fire station" : kind + " · unnamed");
    const key = kind + name + pos.lat.toFixed(3) + pos.lon.toFixed(3);
    if (seen.has(key)) continue;
    seen.add(key);
    const phone = (t["contact:phone"] || t.phone || "")
      .split(";")[0]
      .replace(/[ ()-]/g, "");
    places.push({
      kind,
      name,
      lat: pos.lat,
      lon: pos.lon,
      address:
        t["addr:full"] ||
        ["street", "suburb", "city"]
          .map((k) => t["addr:" + k])
          .filter(Boolean)
          .join(", "),
      phone: /^\+?\d{6,15}$/.test(phone) ? phone : "",
      metres: Math.round(metres(center, [pos.lon, pos.lat])),
    });
  }
  const counts = {};
  return places
    .sort((a, b) => a.metres - b.metres)
    .filter((p) => (counts[p.kind] = (counts[p.kind] || 0) + 1) <= 4);
}
export function directory(env, changed) {
  let cache,
    busy = false,
    retry = 0,
    failed = false,
    generation = 0;
  function clear() {
    cache = undefined;
    generation++;
    failed = false;
    retry = 0;
    busy = false;
  }
  function read(g) {
    if (!g || g.accuracy > 100 || !Number.isFinite(g.accuracy))
      return { status: "Waiting for precise GPS", places: [] };
    const center = [g.lon, g.lat],
      now = Date.now();
    const moved = cache ? metres(center, cache.center) : Infinity;
    const valid = moved < 2500 && now - cache.time < 1800000;
    if (
      !busy &&
      now >= retry &&
      (!valid || moved > 1000 || now - cache.time > 600000)
    ) {
      const id = generation;
      busy = true;
      retry = now + 60000;
      const location =
        "(around:6500," + g.lat.toFixed(3) + "," + g.lon.toFixed(3) + ")";
      const query =
        "[out:json][timeout:15];(" +
        [
          'amenity~"^(hospital|police|fire_station)$"',
          'healthcare~"^(hospital|ambulance_station)$"',
          "emergency=ambulance_station",
          "shop=car_repair",
          "craft=car_repair",
        ]
          .map((k) => "nwr[" + k + "]" + location + ";")
          .join("") +
        ");out center;";
      fetch(env.OVERPASS_URL || "https://overpass-api.de/api/interpreter", {
        method: "POST",
        body: new URLSearchParams({ data: query }),
        signal: AbortSignal.timeout(19000),
        headers: {
          "User-Agent": "INNOVISION-Live/2.0 (local vehicle console)",
        },
      })
        .then(async (r) => {
          if (!r.ok) throw Error();
          const json = await r.json();
          if (json.remark || !Array.isArray(json.elements)) throw Error();
          if (id === generation) {
            cache = {
              center,
              time: Date.now(),
              places: rank(json.elements, center),
            };
            failed = false;
          }
        })
        .catch(() => {
          if (id === generation) failed = true;
        })
        .finally(() => {
          if (id === generation) {
            busy = false;
            changed();
          }
        });
    }
    const places = valid
      ? cache.places
          .map((p) => ({
            ...p,
            metres: Math.round(metres(center, [p.lon, p.lat])),
          }))
          .sort((a, b) => a.metres - b.metres)
      : [];
    return {
      status: valid
        ? failed
          ? "Cached · lookup unavailable"
          : busy
            ? "Cached · refreshing"
            : places.length
              ? "Nearby"
              : "No listings found"
        : busy
          ? "Searching nearby…"
          : failed
            ? "Lookup unavailable · check internet"
            : "Waiting to refresh",
      time: valid ? cache.time : null,
      places,
    };
  }
  return { read, clear };
}
