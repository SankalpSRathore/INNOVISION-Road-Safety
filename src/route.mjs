const rad = Math.PI / 180;
export function metres(a, b) {
  return (
    111195 *
    Math.hypot(b[1] - a[1], (b[0] - a[0]) * Math.cos(((b[1] + a[1]) * rad) / 2))
  );
}
export function bearing(a, b) {
  return (
    Math.atan2(
      (b[0] - a[0]) * Math.cos(((a[1] + b[1]) * rad) / 2),
      b[1] - a[1],
    ) / rad
  );
}
export function analyze(points) {
  const lengths = [0],
    bends = [];
  for (let i = 1; i < points.length; i++)
    lengths.push(lengths[i - 1] + metres(points[i - 1], points[i]));
  for (let i = 1; i < points.length - 1; i++) {
    if (lengths[i] - lengths[i - 1] < 8 || lengths[i + 1] - lengths[i] < 8)
      continue;
    const angle =
      ((bearing(points[i], points[i + 1]) -
        bearing(points[i - 1], points[i]) +
        540) %
        360) -
      180;
    if (Math.abs(angle) >= 40) bends.push({ i, angle });
  }
  return { lengths, bends };
}
export function getRoute(data) {
  const geometry =
    data.type === "FeatureCollection"
      ? data.features?.find(
          (feature) => feature.geometry?.type === "LineString",
        )?.geometry
      : data.type === "Feature"
        ? data.geometry
        : data;
  if (geometry?.type !== "LineString" || !Array.isArray(geometry.coordinates))
    throw Error("Choose a GeoJSON LineString.");
  const points = geometry.coordinates;
  if (
    points.length < 2 ||
    points.length > 15000 ||
    points.some(
      (point) =>
        !Array.isArray(point) ||
        !Number.isFinite(point[0]) ||
        Math.abs(point[0]) > 180 ||
        !Number.isFinite(point[1]) ||
        Math.abs(point[1]) > 85 ||
        (point.length > 2 && !Number.isFinite(point[2])),
    )
  )
    throw Error(
      "Use 2–15,000 valid longitude / latitude points with optional elevation.",
    );
  const clean = points.filter(
    (point, i) => i === 0 || metres(points[i - 1], point) > 0.05,
  );
  if (clean.length < 2) throw Error("Route coordinates must cover a distance.");
  return clean;
}
