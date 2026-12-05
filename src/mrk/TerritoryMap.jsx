import React, { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import boundaries from "./territoryBoundaries.json";
import { neighbors } from "./neighbors.js";

const colors = ["#2563eb", "#b45309", "#7c3aed", "#047857", "#b91c1c", "#0e7490", "#be185d", "#4d7c0f"];
const districtColors = new Map();
for (const { properties: { id } } of boundaries.features) {
  const preferred = colors[[...id].reduce((sum, char) => sum + char.charCodeAt(0), 0) % colors.length];
  const used = new Set(neighbors[id].map(other => districtColors.get(other)));
  districtColors.set(id, used.has(preferred) ? colors.find(color => !used.has(color)) : preferred);
}
function label(territory) {
  const content = document.createElement("span");
  content.textContent = territory.name + " · " + (territory.inspectorName || "Инспектор не назначен");
  return content;
}

export function TerritoryMap({ directory, inspector, selected, onSelect }) {
  const host = useRef(null);
  const own = new Set(inspector ? directory.filter(t => t.inspector === inspector).map(t => t.id) : []);
  const adjacent = new Set([...own].flatMap(id => neighbors[id] || []));
  const layers = useRef(new Map());
  const choose = useRef(onSelect);
  choose.current = onSelect;
  useEffect(() => {
    const map = L.map(host.current, { scrollWheelZoom: false });
    map.attributionControl.addAttribution('© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>');
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom:19 }).addTo(map);
    const geometry = L.geoJSON(boundaries, {
      onEachFeature(feature, layer) {
        const { id } = feature.properties;
        layers.current.set(id, layer);
        layer.on("click", () => choose.current(id));
      },
    }).addTo(map);
    map.fitBounds(geometry.getBounds(), { padding: [14, 14] });
    const activeLayers = layers.current;
    return () => { map.remove(); activeLayers.clear(); };
  }, []);
  useEffect(() => {
    for (const territory of directory) {
      const layer = layers.current.get(territory.id);
      if (!layer) continue;
      const isOwn = own.has(territory.id), isNeighbor = adjacent.has(territory.id);
      const muted = inspector && own.size && !isOwn && !isNeighbor;
      layer.setStyle({ color: selected === territory.id ? "#111827" : "#334155",
        weight: selected === territory.id ? 4 : isOwn ? 3 : 1,
        fillColor: muted ? "#64748b" : districtColors.get(territory.id),
        fillOpacity: muted ? .16 : .57 });
      layer.unbindTooltip().bindTooltip(label(territory), { sticky: true });
    }
    if (selected) layers.current.get(selected)?.bringToFront();
  }, [directory, inspector, selected]);
  return <div className="mrk-stack">
    <div className="mrk-territory-map" ref={host} aria-label="Интерактивная карта округов Калининградской области" />
    <p className="mrk-sub">{inspector && own.size ? "Ваши территории выделены толстой границей. Соседние показаны цветом, остальные приглушены." : "Цвета различают территории."} Нажмите на район, чтобы увидеть ответственного.</p>
  </div>;
}
