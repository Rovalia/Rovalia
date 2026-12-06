function previewProjection(canvas, points) {
  const longitudeFactor = Math.cos(points[0][1] * Math.PI / 180);
  const bounds = points.reduce((box, [longitude, latitude]) => {
    const x = longitude * longitudeFactor;
    box.left = Math.min(box.left, x);
    box.right = Math.max(box.right, x);
    box.bottom = Math.min(box.bottom, latitude);
    box.top = Math.max(box.top, latitude);
    return box;
  }, { left: Infinity, right: -Infinity, bottom: Infinity, top: -Infinity });

  const { width, height } = canvas;
  const padding = 44;
  const rangeX = bounds.right - bounds.left;
  const rangeY = bounds.top - bounds.bottom;
  const scale = Math.min(
    (width - 2 * padding) / Math.max(rangeX, .0001),
    (height - 2 * padding) / Math.max(rangeY, .0001)
  );
  const left = (width - rangeX * scale) / 2;
  const top = (height - rangeY * scale) / 2;
  return ([lon, lat]) => [
    left + (lon * longitudeFactor - bounds.left) * scale,
    top + (bounds.top - lat) * scale
  ];
}

export function drawRoutePreview(canvas, route) {
  const context = canvas.getContext("2d");
  if (!context) return false;
  const lines = route.geojson.features.map(feature => feature.geometry.coordinates);
  const pauses = route.safepoints.map(place => [place.lon, place.lat]);
  const project = previewProjection(canvas, [...lines.flat(), ...pauses, route.origin, route.destination]);
  const { width, height } = canvas;

  context.fillStyle = "#fffdf4";
  context.fillRect(0, 0, width, height);
  context.beginPath();
  for (const line of lines) {
    context.moveTo(...project(line[0]));
    for (const point of line.slice(1)) context.lineTo(...project(point));
  }
  context.strokeStyle = "#146283";
  context.lineWidth = 6;
  context.lineJoin = "round";
  context.lineCap = "round";
  context.stroke();

  function mark(point, color, label) {
    const [x, y] = project(point);
    context.fillStyle = color;
    context.strokeStyle = "#fffdf4";
    context.lineWidth = 2;
    context.beginPath();
    context.arc(x, y, label ? 15 : 7, 0, 2 * Math.PI);
    context.fill();
    context.stroke();
    if (label) {
      context.fillStyle = "#fff";
      context.font = "bold 17px system-ui, sans-serif";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText(label, x, y);
    }
  }

  pauses.forEach(point => mark(point, "#376948"));
  mark(route.origin, "#235660", "A");
  mark(route.destination, "#843941", "B");
  return true;
}

export function drawPlacesPreview(canvas, places) {
  if (!places.length) return false;
  const context = canvas.getContext("2d");
  if (!context) return false;
  const project = previewProjection(canvas, places.map(place => place.position));
  context.fillStyle = "#fffdf4";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.font = "bold 18px system-ui, sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.strokeStyle = "#fffdf4";
  context.lineWidth = 3;
  for (const place of places) {
    const [x, y] = project(place.position);
    context.beginPath();
    context.arc(x, y, 17, 0, 2 * Math.PI);
    context.fillStyle = place.access ? "#71334e" : "#346647";
    context.fill();
    context.stroke();
    context.fillStyle = "#fff";
    context.fillText(String(place.number), x, y);
  }
  return true;
}
