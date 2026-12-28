(async function () {
  const bounds = L.latLngBounds([38.1, -78.9], [41.9, -73.7]);
  const map = L.map("map", { maxBounds: bounds, maxBoundsViscosity: 1, minZoom: 8 })
    .setView([40.0379, -76.3055], 10);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
  const cluster = L.markerClusterGroup();
  map.addLayer(cluster);

  const { data, error } = await sb.from("places")
    .select("*, place_tags(tags(name)), event_places(events(id,title,start_at,end_at,status))");
  if (error) {
    document.getElementById("place-empty").textContent = error.message;
    document.getElementById("place-empty").hidden = false;
    return;
  }

  const rows = (data || []).map((row) => ({
    ...row,
    tags: (row.place_tags || []).map((x) => x.tags && x.tags.name).filter(Boolean),
    events: (row.event_places || []).map((x) => x.events).filter(Boolean),
  }));
  const mapStatus = document.getElementById("map-status");
  const backfillButton = document.getElementById("backfill-coordinates");
  const markers = new Map();

  function coordinatesFor(place) {
    if (place.lat == null || place.lng == null || place.lat === "" || place.lng === "") return null;
    const lat = Number(place.lat), lng = Number(place.lng);
    return Number.isFinite(lat) && Number.isFinite(lng) &&
      lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 &&
      UI.withinRange(lat, lng)
      ? { lat, lng }
      : null;
  }

  function pinIcon(place) {
    if (!place.image_url) return new L.Icon.Default();
    const wrap = document.createElement("div");
    const img = document.createElement("img");
    img.src = place.image_url;
    img.alt = "";
    wrap.append(img);
    return L.divIcon({ className: "pin", html: wrap, iconSize: [44, 44], iconAnchor: [22, 22] });
  }

  function makeMarker(place, position) {
    place.mapPosition = position;
    const marker = L.marker([position.lat, position.lng], { icon: pinIcon(place) });
    marker.on("click", () => openPlace(place));
    markers.set(place.id, marker);
  }

  function appendLink(parent, text, href) {
    if (!href) return;
    const a = document.createElement("a");
    a.textContent = text;
    a.href = href;
    parent.append(a);
  }

  function openPlace(place) {
    const root = document.getElementById("place-detail");
    root.replaceChildren();
    const title = document.createElement("h2");
    title.textContent = place.title;
    root.append(title);
    if (place.image_url) {
      const img = document.createElement("img");
      img.src = place.image_url;
      img.alt = place.title;
      root.append(img);
    }
    if (place.description) {
      const p = document.createElement("p");
      p.textContent = place.description;
      root.append(p);
    }
    if (place.address) {
      const p = document.createElement("p");
      p.textContent = place.address;
      root.append(p);
      const position = coordinatesFor(place) || place.mapPosition;
      if (position) appendLink(root, "Directions", `https://www.google.com/maps/search/?api=1&query=${position.lat},${position.lng}`);
    }
    if ((place.sources || []).length) {
      const h = document.createElement("h3"); h.textContent = "Sources"; root.append(h);
      const list = document.createElement("div"); list.className = "detail-list";
      place.sources.forEach((src) => appendLink(list, src, src));
      root.append(list);
    }
    if (place.tags.length) {
      const h = document.createElement("h3"); h.textContent = "Tags"; root.append(h);
      const chips = document.createElement("div"); chips.className = "chips";
      place.tags.forEach((tag) => {
        const b = document.createElement("button");
        b.type = "button"; b.className = "tag-chip"; b.textContent = tag;
        b.onclick = () => {
          document.getElementById("place-search").value = `tag:${tag}`;
          document.getElementById("place-dialog").close();
          applyFilter();
        };
        chips.append(b);
      });
      root.append(chips);
    }
    if (place.events.length) {
      const h = document.createElement("h3"); h.textContent = "Events"; root.append(h);
      const list = document.createElement("div"); list.className = "detail-list";
      place.events.forEach((ev) => appendLink(list, ev.title, Search.href(ev.title)));
      root.append(list);
    }
    const actions = document.createElement("div"); actions.className = "detail-actions";
    const report = document.createElement("button");
    report.type = "button"; report.className = "btn quiet"; report.textContent = "Report";
    report.onclick = () => UI.reportDialog("place", place.id);
    actions.append(report);
    if (window.ME && (window.ME.uuid === place.created_by || window.ME.role === "admin")) {
      const edit = document.createElement("a");
      edit.className = "btn quiet"; edit.href = `add-place.html?id=${place.id}`; edit.textContent = "Edit";
      const remove = document.createElement("button");
      remove.type = "button"; remove.className = "btn quiet"; remove.textContent = "Delete";
      remove.onclick = async () => {
        if (!confirm("Delete this place? This cannot be undone.")) return;
        const { error } = await sb.from("places").delete().eq("id", place.id);
        if (error) alert(error.message);
        else location.reload();
      };
      actions.append(edit, remove);
    }
    root.append(actions);
    document.getElementById("place-dialog").showModal();
  }

  function renderUnmappedPlaces() {
    const section = document.getElementById("unmapped-section");
    const list = document.getElementById("unmapped-list");
    const terms = Search.parse(document.getElementById("place-search").value);
    const places = rows.filter((place) =>
      !markers.has(place.id) && Search.matches(place, terms, ["title", "description", "address"]));
    list.replaceChildren();
    section.hidden = !places.length;
    places.forEach((place) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn quiet small";
      button.textContent = place.title;
      button.setAttribute("aria-label", `Open place: ${place.title}`);
      button.addEventListener("click", () => openPlace(place));
      list.append(button);
    });
  }

  function updateBackfillVisibility() {
    backfillButton.closest("[data-admin-only]").hidden =
      window.ME?.role !== "admin" || window.ME.disabled;
  }
  updateBackfillVisibility();
  document.addEventListener("auth-ready", updateBackfillVisibility);

  rows.forEach((place) => {
    const position = coordinatesFor(place);
    if (position) makeMarker(place, position);
  });

  function showPlace(place) {
    const position = coordinatesFor(place) || place.mapPosition;
    if (!position) return;
    map.flyTo([position.lat, position.lng], 16);
    setTimeout(() => openPlace(place), 300);
  }

  function applyFilter() {
    const terms = Search.parse(document.getElementById("place-search").value);
    const matches = rows.filter((place) => Search.matches(place, terms, ["title", "description", "address"]));
    cluster.clearLayers();
    matches.forEach((place) => { const marker = markers.get(place.id); if (marker) cluster.addLayer(marker); });
    const empty = document.getElementById("place-empty");
    empty.hidden = matches.length > 0;
    empty.textContent = rows.length ? "No places match your search." : "No places have been added yet.";
    renderUnmappedPlaces();
  }

  async function geocodeAddress(address) {
    const query = String(address || "").trim();
    if (!query || /@|^(dm|message|contact)\b/i.test(query)) return null;
    await new Promise((resolve) => setTimeout(resolve, 1100));
    const url = "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=us" +
      "&viewbox=-77.0,40.5,-75.6,39.6&q=" + encodeURIComponent(query);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Address lookup failed (${response.status}).`);
    const hits = await response.json();
    if (!Array.isArray(hits)) throw new Error("Address lookup returned an invalid response.");
    const hit = hits[0];
    if (!hit) return null;
    const lat = Number(hit.lat), lng = Number(hit.lon);
    return Number.isFinite(lat) && Number.isFinite(lng) && UI.withinRange(lat, lng)
      ? { lat, lng }
      : null;
  }

  async function saveCoordinates(place, position) {
    let update = sb.from("places").update(position).eq("id", place.id);
    update = place.lat == null ? update.is("lat", null) : update.eq("lat", place.lat);
    update = place.lng == null ? update.is("lng", null) : update.eq("lng", place.lng);
    const { data, error } = await update.select("id").maybeSingle();
    if (error) throw error;
    if (!data) return false;
    place.lat = position.lat;
    place.lng = position.lng;
    return true;
  }

  backfillButton.addEventListener("click", async () => {
    const pending = rows.filter((place) => !markers.has(place.id));
    if (!pending.length) {
      mapStatus.textContent = "All places already have usable map coordinates.";
      return;
    }

    backfillButton.disabled = true;
    let updated = 0, unresolved = 0;
    try {
      for (const [index, place] of pending.entries()) {
        const position = await geocodeAddress(place.address);
        if (!position) {
          unresolved++;
        } else if (await saveCoordinates(place, position)) {
          makeMarker(place, position);
          updated++;
          applyFilter();
        } else {
          unresolved++;
        }
        mapStatus.textContent = `Saved coordinates for ${updated}; checked ${index + 1} of ${pending.length} places.`;
      }
      mapStatus.textContent = unresolved
        ? `Saved coordinates for ${updated} places. ${unresolved} still need a usable address or manual pin.`
        : `Saved coordinates for all ${updated} places.`;
    } catch (error) {
      mapStatus.textContent = `Coordinate lookup stopped: ${error.message}`;
    } finally {
      backfillButton.disabled = false;
      applyFilter();
    }
  });

  document.getElementById("place-search").addEventListener("input", applyFilter);
  applyFilter();
  const deep = location.hash.match(/^#place=([0-9a-f-]+)$/i);
  const deepPlace = deep && rows.find((row) => row.id === deep[1]);
  if (deepPlace) {
    if (markers.has(deepPlace.id)) showPlace(deepPlace);
    else openPlace(deepPlace);
  }
  const unpinnedCount = rows.length - markers.size;
  mapStatus.textContent = unpinnedCount
    ? `Showing ${markers.size} places on the map. ${unpinnedCount} still need coordinates; admins can find and save them above.`
    : `Showing ${markers.size} places on the map.`;
})();
