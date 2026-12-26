// Add-an-event form. Needs auth.js and components.js.
(async function () {
  const me = await Auth.require();
  const form = document.getElementById("form");
  const status = document.getElementById("status");
  const f = form.elements;

  // ----- tags, image -----
  let names = [];
  try { names = await UI.tagNames(); } catch (e) { /* suggestions are optional */ }
  const tags = UI.tagPicker(document.getElementById("tags"), names);
  const image = UI.imageField(document.getElementById("image"));

  // ----- hosts and places (existing ones only) -----
  const [pl, ho] = await Promise.all([
    sb.from("places").select("id,title,address").order("title"),
    sb.from("hosts").select("id,title").order("title"),
  ]);
  const hosts = UI.chooser(document.getElementById("hosts"), {
    items: UI.uniqueLabels(ho.data || [], (h) => h.title), max: 10, noun: "host",
  });
  const places = UI.chooser(document.getElementById("places"), {
    items: UI.uniqueLabels(pl.data || [], (p) => `${p.title} (${p.address})`), max: 5, noun: "place",
  });
  const editId = new URLSearchParams(location.search).get("id");
  let existingImage = null;
  if (editId) {
    const { data, error } = await sb.from("events")
      .select("*, event_tags(tags(name)), event_hosts(host_id), event_places(place_id)")
      .eq("id", editId).maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("Event not found.");
    if (window.ME && window.ME.uuid !== data.created_by && window.ME.role !== "admin") throw new Error("You cannot edit this event.");
    f["title"].value = data.title || "";
    f["event_status"].value = data.status || "on-schedule";
    f["description"].value = data.description || "";
    f["sources"].value = (data.sources || []).join("\n");
    f["contact"].value = data.contact || "";
    f["cost"].value = data.cost == null ? "" : data.cost;
    f["age"].value = data.age || "";
    existingImage = data.image_url;
    const etFmt = new Intl.DateTimeFormat("sv-SE", {
      timeZone: "America/New_York", hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
    if (data.start_at) f["start"].value = etFmt.format(new Date(data.start_at)).replace(" ", "T").slice(0, 16);
    if (data.end_at) f["end"].value = etFmt.format(new Date(data.end_at)).replace(" ", "T").slice(0, 16);
    tags.set((data.event_tags || []).map((x) => x.tags && x.tags.name).filter(Boolean));
    hosts.set((data.event_hosts || []).map((x) => x.host_id));
    places.set((data.event_places || []).map((x) => x.place_id));
    document.querySelector("#form button[type=submit]").textContent = "Save changes";
  }

  // ----- repeat options -----
  const mode = f["repeat"];
  const panels = form.querySelectorAll("[data-rep]");
  function showPanel() {
    panels.forEach((p) => (p.hidden = p.dataset.rep !== mode.value));
  }
  mode.addEventListener("change", showPanel);
  showPanel();

  // ----- extra addresses (up to 5) -----
  const addrBox = document.getElementById("addresses");
  const addBtn = document.getElementById("add-address");
  function syncAddBtn() { addBtn.disabled = addrBox.children.length >= 5; }
  function addAddressRow() {
    if (addrBox.children.length >= 5) return;
    const text = UI.el("input", { type: "text", maxlength: "200", placeholder: 'Street address, coordinates, or "DM for address"', "aria-label": "Event address" });
    const dm = UI.el("input", { type: "text", maxlength: "200", placeholder: "Who to message for the address (handle or link)", "aria-label": "Who to contact for this address" });
    const rm = UI.el("button", { type: "button", class: "btn quiet small", text: "Remove this address" });
    const row = UI.el("div", { class: "addr-row" }, text, dm, rm);
    rm.addEventListener("click", () => { row.remove(); syncAddBtn(); });
    addrBox.append(row);
    syncAddBtn();
    text.focus();
  }
  addBtn.addEventListener("click", addAddressRow);

  function collectAddresses() {
    return [...addrBox.querySelectorAll(".addr-row")]
      .map((row) => {
        const [t, d] = row.querySelectorAll("input");
        const out = {};
        if (t.value.trim()) out.text = t.value.trim();
        if (d.value.trim()) out.dm = d.value.trim();
        return out;
      })
      .filter((a) => a.text || a.dm);
  }

  // ----- submit -----
  form.addEventListener("submit", async (e) => {
    e.preventDefault();

    const title = f["title"].value.trim();
    const statusVal = f["event_status"].value;
    const startLocal = f["start"].value;
    const endLocal = f["end"].value;
    const sources = UI.parseLines(f["sources"].value);
    const costRaw = f["cost"].value.trim();
    const cost = costRaw === "" ? null : Number(costRaw);

    let rrule = null, rruleError = null;
    try {
      rrule = UI.buildRrule({
        mode: mode.value,
        interval: f["interval"].value,
        days: [...form.querySelectorAll('input[name="day"]:checked')].map((c) => c.value),
        monthDay: f["monthday"].value,
        nth: f["nth"].value,
        nthDay: f["nthday"].value,
        startLocal,
      });
    } catch (err) { rruleError = err.message; }

    const problem =
      (!title && "Title is required.") ||
      (!startLocal && statusVal !== "waiting for interest" && "Pick a start date and time. Only events waiting for interest can skip it.") ||
      (endLocal && !startLocal && "Add a start time too.") ||
      (endLocal && startLocal && endLocal < startLocal && "The end can't be before the start.") ||
      (mode.value !== "none" && !startLocal && "Repeating events need a start date.") ||
      rruleError ||
      (cost !== null && (!Number.isInteger(cost) || cost < 0 || cost > 1000) && "Cost must be a whole number from 0 to 1000.") ||
      UI.checkUrls(sources) ||
      image.check();
    if (problem) return UI.setStatus(status, problem, "error");

    const row = {
      title,
      status: statusVal,
      description: UI.blankToNull(f["description"].value),
      sources,
      contact: UI.blankToNull(f["contact"].value),
      cost,
      age: UI.blankToNull(f["age"].value),
      addresses: collectAddresses(),
      start_at: UI.etToIso(startLocal),
      end_at: UI.etToIso(endLocal),
      rrule,
    };
    const hostIds = hosts.get();
    const placeIds = places.get();
    const tagList = tags.get();

    UI.busy(form, true);
    UI.setStatus(status, "Saving...");
    let id = null;
    try {
      const uploaded = await image.upload(me.uuid);
      row.image_url = uploaded || existingImage;
      if (editId) {
        const { error } = await sb.from("events").update(row).eq("id", editId);
        if (error) throw error;
        id = editId;
        await Promise.all([
          sb.from("event_hosts").delete().eq("event_id", editId),
          sb.from("event_places").delete().eq("event_id", editId),
          sb.from("event_tags").delete().eq("event_id", editId),
        ]);
      } else {
        const { data, error } = await sb.from("events").insert(row).select("id").single();
        if (error) throw error;
        id = data.id;
      }

      if (hostIds.length) {
        const r = await sb.from("event_hosts").insert(hostIds.map((host_id) => ({ event_id: id, host_id })));
        if (r.error) throw r.error;
      }
      if (placeIds.length) {
        const r = await sb.from("event_places").insert(placeIds.map((place_id) => ({ event_id: id, place_id })));
        if (r.error) throw r.error;
      }
      await UI.saveTags("event_tags", "event_id", id, tagList);

      form.reset(); tags.reset(); image.reset(); hosts.reset(); places.reset();
      addrBox.replaceChildren(); syncAddBtn(); showPanel();
      UI.setStatus(status, "Event added.", "ok");
    } catch (err) {
      if (id) await sb.from("events").delete().eq("id", id);
      UI.setStatus(status, UI.errText(err), "error");
    } finally {
      UI.busy(form, false);
      syncAddBtn();
    }
  });
})();
