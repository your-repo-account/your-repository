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
  const markers = new Map();
  const geocodeCacheKey = "lancasterpa.events.place-coordinates.v1";
  let geocodeCache = {};
  try {
    const cached = JSON.parse(localStorage.getItem(geocodeCacheKey) || "{}");
    if (cached && typeof cached === "object" && !Array.isArray(cached)) geocodeCache = cached;
  } catch (error) {
    console.warn("Could not read cached place coordinates.", error);
  }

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

  function saveGeocodeCache() {
    try {
      localStorage.setItem(geocodeCacheKey, JSON.stringify(geocodeCache));
    } catch (error) {
      console.warn("Could not cache place coordinates.", error);
    }
  }

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  async function geocodeAddress(address) {
    const query = address.trim();
    if (!query || /@|^(dm|message|contact)\b/i.test(query)) return null;
    const key = query.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(geocodeCache, key)) {
      const cached = geocodeCache[key];
      return cached && Number.isFinite(cached.lat) && Number.isFinite(cached.lng) ? cached : null;
    }

    await wait(1100);
    const url = "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=us" +
      "&viewbox=-77.0,40.5,-75.6,39.6&bounded=1&q=" + encodeURIComponent(query);
    const response = await fetch(url);
    if (!response.ok) {
      const error = new Error(`Address lookup failed (${response.status}).`);
      error.status = response.status;
      throw error;
    }
    const hits = await response.json();
    if (!Array.isArray(hits)) throw new Error("Address lookup returned an invalid response.");
    const hit = hits[0];
    const position = hit ? { lat: Number(hit.lat), lng: Number(hit.lon) } : null;
    const valid = position && Number.isFinite(position.lat) && Number.isFinite(position.lng) &&
      UI.withinRange(position.lat, position.lng) ? position : null;
    geocodeCache[key] = valid;
    saveGeocodeCache();
    return valid;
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
      place.events.forEach((ev) => appendLink(list, ev.title, Search.href("events", ev.title)));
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

  async function locateMissingPlaces(priorityPlace) {
    const missing = rows.filter((place) => !markers.has(place.id));
    if (!missing.length) return;
    if (priorityPlace) {
      const index = missing.findIndex((place) => place.id === priorityPlace.id);
      if (index > 0) missing.unshift(missing.splice(index, 1)[0]);
    }

    let found = 0, failed = 0, processed = 0, rateLimited = false;
    mapStatus.textContent = `Finding coordinates for ${missing.length} places without map pins...`;
    for (const place of missing) {
      try {
        const position = await geocodeAddress(place.address || "");
        if (position) {
          makeMarker(place, position);
          found++;
          const marker = markers.get(place.id);
          const terms = Search.parse(document.getElementById("place-search").value);
          if (Search.matches(place, terms, ["title", "description", "address"])) cluster.addLayer(marker);
          renderUnmappedPlaces();
        } else {
          failed++;
        }
      } catch (error) {
        console.error(`Could not find coordinates for ${place.title}.`, error);
        failed++;
        if (error.status === 429) {
          rateLimited = true;
        }
      }
      if (priorityPlace && place.id === priorityPlace.id) {
        if (place.mapPosition) showPlace(place);
        else openPlace(place);
      }
      processed++;
      mapStatus.textContent = `Located ${found} places; checked ${processed} of ${missing.length} without map pins...`;
      if (rateLimited) break;
    }
    applyFilter();
    mapStatus.textContent = failed
      ? `Found coordinates for ${found} places. Could not locate ${failed} by address; add or correct coordinates by editing those places.${rateLimited ? " Address lookup is temporarily rate-limited." : ""}`
      : `Found coordinates for ${found} places from their addresses.`;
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

  document.getElementById("place-search").addEventListener("input", applyFilter);
  applyFilter();
  const deep = location.hash.match(/^#place=([0-9a-f-]+)$/i);
  const deepPlace = deep && rows.find((row) => row.id === deep[1]);
  if (deepPlace && markers.has(deepPlace.id)) showPlace(deepPlace);
  locateMissingPlaces(deepPlace);
})();
