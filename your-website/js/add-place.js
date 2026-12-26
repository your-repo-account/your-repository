// Add-a-place form. Needs auth.js, components.js and Leaflet.
(async function () {
  const me = await Auth.require();
  const form = document.getElementById("form");
  const status = document.getElementById("status");
  const f = form.elements;

  let names = [];
  try { names = await UI.tagNames(); } catch (e) { /* suggestions are optional */ }
  const tags = UI.tagPicker(document.getElementById("tags"), names);
  const image = UI.imageField(document.getElementById("image"));
  const editId = new URLSearchParams(location.search).get("id");
  let existingImage = null;
  if (editId) {
    const { data, error } = await sb.from("places")
      .select("*, place_tags(tags(name))").eq("id", editId).maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("Place not found.");
    if (window.ME && window.ME.uuid !== data.created_by && window.ME.role !== "admin") throw new Error("You cannot edit this place.");
    f["title"].value = data.title || "";
    f["description"].value = data.description || "";
    f["address"].value = data.address || "";
    f["lat"].value = data.lat == null ? "" : data.lat;
    f["lng"].value = data.lng == null ? "" : data.lng;
    f["sources"].value = (data.sources || []).join("\n");
    existingImage = data.image_url;
    tags.set((data.place_tags || []).map((x) => x.tags && x.tags.name).filter(Boolean));
    document.querySelector("#form button[type=submit]").textContent = "Save changes";
  }

  // ----- map pin picker -----
  const map = L.map("map", { scrollWheelZoom: false }).setView([UI.CENTER.lat, UI.CENTER.lng], 10);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);

  let marker = null;
  function setPin(lat, lng, zoomIn) {
    if (marker) marker.setLatLng([lat, lng]);
    else marker = L.marker([lat, lng]).addTo(map);
    if (zoomIn) map.setView([lat, lng], Math.max(map.getZoom(), 16));
    f["lat"].value = lat.toFixed(6);
    f["lng"].value = lng.toFixed(6);
  }
  if (editId && isFinite(parseFloat(f["lat"].value)) && isFinite(parseFloat(f["lng"].value))) {
    setPin(parseFloat(f["lat"].value), parseFloat(f["lng"].value), true);
  }
  map.on("click", (e) => setPin(e.latlng.lat, e.latlng.lng, false));

  function pinFromInputs() {
    const lat = parseFloat(f["lat"].value), lng = parseFloat(f["lng"].value);
    if (isFinite(lat) && isFinite(lng)) setPin(lat, lng, true);
  }
  f["lat"].addEventListener("change", pinFromInputs);
  f["lng"].addEventListener("change", pinFromInputs);

  const findStatus = document.getElementById("find-status");
  document.getElementById("find").addEventListener("click", async () => {
    const q = f["address"].value.trim();
    if (!q) return UI.setStatus(findStatus, "Type the address first.", "error");
    UI.setStatus(findStatus, "Looking...");
    try {
      const url = "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=us" +
        "&viewbox=-77.0,40.5,-75.6,39.6&q=" + encodeURIComponent(q);
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Address lookup failed (${res.status}).`);
      const hits = await res.json();
      if (!hits.length) return UI.setStatus(findStatus, "Couldn't find that address. Click the map to place the pin instead.", "error");
      setPin(parseFloat(hits[0].lat), parseFloat(hits[0].lon), true);
      UI.setStatus(findStatus, "Pin placed. Click the map to move it.", "ok");
    } catch (err) {
      UI.setStatus(findStatus, UI.errText(err), "error");
    }
  });

  // ----- submit -----
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const title = f["title"].value.trim();
    const address = f["address"].value.trim();
    const sources = UI.parseLines(f["sources"].value);
    const lat = parseFloat(f["lat"].value), lng = parseFloat(f["lng"].value);

    const problem =
      (!title && "Title is required.") ||
      (!address && "Address is required.") ||
      (!(isFinite(lat) && isFinite(lng)) && "Place the pin: use Find on map, or click the map.") ||
      (!UI.withinRange(lat, lng) && "That location is too far from Lancaster County for this site.") ||
      UI.checkUrls(sources) ||
      image.check();
    if (problem) return UI.setStatus(status, problem, "error");

    UI.busy(form, true);
    UI.setStatus(status, "Saving...");
    let id = null;
    try {
      const uploaded = await image.upload(me.uuid);
      const image_url = uploaded || existingImage;
      const row = { title, description: UI.blankToNull(f["description"].value), image_url, sources, address, lat, lng };
      if (editId) {
        const { error } = await sb.from("places").update(row).eq("id", editId);
        if (error) throw error;
        id = editId;
        await sb.from("place_tags").delete().eq("place_id", editId);
      } else {
        const { data, error } = await sb.from("places").insert(row).select("id").single();
        if (error) throw error;
        id = data.id;
      }
      await UI.saveTags("place_tags", "place_id", id, tags.get());

      form.reset(); tags.reset(); image.reset();
      if (marker) { map.removeLayer(marker); marker = null; }
      UI.setStatus(findStatus, "");
      UI.setStatus(status, "Place added.", "ok");
    } catch (err) {
      if (id) await sb.from("places").delete().eq("id", id);
      UI.setStatus(status, UI.errText(err), "error");
    } finally {
      UI.busy(form, false);
    }
  });
})();
