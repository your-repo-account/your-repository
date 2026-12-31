(async function () {
  const etFmt = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/New_York", hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
  const toEtWall = (iso) => etFmt.format(new Date(iso)).replace(" ", "T");
  const DAY = 86400000;
  const compact = (wall) => wall.replace(/[-:]/g, "") + "Z";
  function endWall(startWall, ev) {
    if (ev.end_at) return toEtWall(ev.end_at);
    const d = new Date(startWall.slice(0, 10) + "T00:00:00Z").getTime() + DAY;
    return new Date(d).toISOString().slice(0, 19);
  }

  const [evRes, exRes] = await Promise.all([
    sb.from("events").select("*, event_tags(tags(name)), event_places(places(address,lat,lng))"),
    sb.from("event_exceptions").select("*"),
  ]);
  if (evRes.error) {
    const status = document.getElementById("calendar-status");
    status.textContent = evRes.error.message;
    status.hidden = false;
    return;
  }
  const events = (evRes.data || []).map((ev) => ({
    ...ev,
    tags: (ev.event_tags || []).map((x) => x.tags && x.tags.name).filter(Boolean),
  }));
  const exceptions = exRes.data || [];

  function oneYearOutWall() {
    const d = new Date();
    d.setFullYear(d.getFullYear() + 1);
    return toEtWall(d.toISOString());
  }
  function toCalendarEvents(ev) {
    if (!ev.start_at) return [];
    const start = toEtWall(ev.start_at);
    const end = endWall(start, ev);
    const base = { id: ev.id, title: ev.title, extendedProps: { ev }, classNames: ev.status === "canceled" ? ["canceled"] : [] };
    if (!ev.rrule) return [{ ...base, start, end }];
    const until = ev.rrule.includes("UNTIL=") ? "" : ";UNTIL=" + compact(oneYearOutWall());
    const ex = exceptions.filter((x) => x.event_id === ev.id);
    const timeOfDay = start.slice(10);
    const out = [{
      ...base,
      rrule: `DTSTART:${compact(start)}\nRRULE:${ev.rrule}${until}`,
      duration: Date.parse(end + "Z") - Date.parse(start + "Z"),
      exdate: ex.map((x) => compact(x.occurrence_date + timeOfDay)),
    }];
    ex.filter((x) => !x.canceled && x.overrides && x.overrides.start_at).forEach((x) => {
      const overrideStart = toEtWall(x.overrides.start_at);
      out.push({
        ...base, id: ev.id + ":" + x.occurrence_date,
        title: x.overrides.title || ev.title,
        start: overrideStart,
        end: x.overrides.end_at ? toEtWall(x.overrides.end_at) : endWall(overrideStart, {}),
      });
    });
    return out;
  }

  function addText(parent, tag, text, cls) {
    if (!text) return;
    const n = document.createElement(tag);
    n.textContent = text;
    if (cls) n.className = cls;
    parent.append(n);
  }
  function addLink(parent, text, href) {
    if (!text || !href) return;
    const a = document.createElement("a");
    a.textContent = text; a.href = href;
    parent.append(a);
  }

  function openDetail(ev, occurrence) {
    const root = document.getElementById("event-detail");
    root.replaceChildren();
    addText(root, "h2", ev.title);
    const statusLabels = {
      canceled: ["Canceled", "event-status-canceled"],
      "waiting for interest": ["Waiting for interest", "event-status-waiting"],
      "on-schedule": ["On schedule", "event-status-scheduled"],
    };
    if (statusLabels[ev.status]) {
      const [label, color] = statusLabels[ev.status];
      addText(root, "p", label, `event-status ${color}`);
    }
    if (ev.start_at) {
      const fmt = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York", month: "short", day: "numeric",
        hour: "numeric", minute: "2-digit",
      });
      const start = new Date(ev.start_at);
      let dateText = fmt.format(start);
      if (ev.end_at) {
        const end = new Date(ev.end_at);
        const sameDay = new Intl.DateTimeFormat("en-CA", {
          timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
        }).format(start) === new Intl.DateTimeFormat("en-CA", {
          timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
        }).format(end);
        const endText = sameDay
          ? new Intl.DateTimeFormat("en-US", {
            timeZone: "America/New_York", hour: "numeric", minute: "2-digit",
          }).format(end)
          : fmt.format(end);
        dateText += " - " + endText;
      }
      addText(root, "p", dateText, "event-date");
    }
    addText(root, "p", ev.description);
    if (ev.cost === 0) addText(root, "p", "Cost: Free");
    else if (ev.cost != null) addText(root, "p", `Cost: $${ev.cost}`);
    if (ev.status === "waiting for interest") addText(root, "p", "Interested in joining? Contact them, check the sources, or ask the host.");
    if (ev.image_url) {
      const img = document.createElement("img"); img.src = ev.image_url; img.alt = ev.title; root.append(img);
    }
    if (ev.age) addText(root, "p", `Age: ${ev.age}`);
    const placeAddresses = (ev.event_places || [])
      .map((x) => x.places)
      .filter((place) => place && (place.address || (place.lat != null && place.lng != null)))
      .map((place) => ({ text: place.address, lat: place.lat, lng: place.lng }));
    const addresses = [...(ev.addresses || []), ...placeAddresses];
    if (addresses.some((address) => address.text || address.dm || (address.lat != null && address.lng != null))) {
      addText(root, "h3", "Addresses");
      const shownAddresses = new Set();
      addresses.forEach((address) => {
        if (address.text && !shownAddresses.has(address.text)) {
          addText(root, "p", address.text);
          shownAddresses.add(address.text);
        }
        if (address.dm) addLink(root, "Message for address", /^https?:/.test(address.dm) ? address.dm : null);
        const lat = Number(address.lat), lng = Number(address.lng);
        if (address.lat != null && address.lng != null && Number.isFinite(lat) && Number.isFinite(lng)) {
          addText(root, "p", `Coordinates: ${lat}, ${lng}`);
          addLink(root, "Directions", `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`);
        }
      });
    }
    if ((ev.sources || []).length) {
      addText(root, "h3", "Sources");
      ev.sources.forEach((src) => addLink(root, src, src));
    }
    if (ev.contact) {
      if (/^https?:/.test(ev.contact)) addLink(root, ev.contact, ev.contact);
      else if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(ev.contact)) addLink(root, ev.contact, "mailto:" + ev.contact);
      else addText(root, "p", ev.contact);
    }
    if (ev.tags.length) {
      addText(root, "h3", "Tags");
      const chips = document.createElement("div"); chips.className = "chips";
      ev.tags.forEach((tag) => {
        const b = document.createElement("button"); b.type = "button"; b.className = "tag-chip"; b.textContent = tag;
        b.onclick = () => { document.getElementById("event-search").value = `tag:${tag}`; document.getElementById("event-dialog").close(); cal.refetchEvents(); };
        chips.append(b);
      });
      root.append(chips);
    }
    const actions = document.createElement("div"); actions.className = "detail-actions";
    const report = document.createElement("button"); report.type = "button"; report.className = "btn quiet"; report.textContent = "Report";
    report.onclick = () => UI.reportDialog("event", ev.id);
    actions.append(report);
    if (window.ME && (window.ME.uuid === ev.created_by || window.ME.role === "admin")) {
      const edit = document.createElement("a");
      edit.className = "btn quiet"; edit.href = `add-event.html?id=${ev.id}`; edit.textContent = "Edit";
      const remove = document.createElement("button");
      remove.type = "button"; remove.className = "btn quiet"; remove.textContent = "Delete";
      remove.onclick = async () => {
        if (!confirm("Delete this event? This cannot be undone.")) return;
        const { error } = await sb.from("events").delete().eq("id", ev.id);
        if (error) alert(error.message);
        else location.reload();
      };
      actions.append(edit, remove);
    }
    const close = document.createElement("button");
    close.type = "button"; close.className = "btn quiet"; close.textContent = "Close";
    close.onclick = () => document.getElementById("event-dialog").close();
    actions.append(close);
    root.append(actions);
    document.getElementById("event-dialog").showModal();
  }

  const nowWall = toEtWall(new Date().toISOString());
  const nowFloat = new Date(nowWall + "Z");
  let current = [...events];
  const mobileCalendar = matchMedia("(max-width: 759px)");
  const toolbarFor = (mobile) => mobile
    ? { left: "prev,next", center: "title", right: "today,dayGridMonth,listWeek" }
    : { left: "prev,next today", center: "title", right: "dayGridMonth,timeGridWeek,listWeek" };
  function currentEvents() {
    return current.flatMap((ev) => toCalendarEvents(ev));
  }
  const cal = new FullCalendar.Calendar(document.getElementById("cal"), {
    timeZone: "UTC", now: nowWall,
    initialView: mobileCalendar.matches ? "listWeek" : "dayGridMonth",
    headerToolbar: toolbarFor(mobileCalendar.matches),
    dayMaxEvents: mobileCalendar.matches ? 2 : false,
    events: (info, ok) => ok(currentEvents()),
    eventClassNames: (a) => ((a.event.end || a.event.start) < nowFloat ? ["past"] : []),
    eventClick: (info) => openDetail(info.event.extendedProps.ev, info.event.startStr),
  });
  cal.render();
  mobileCalendar.addEventListener("change", (event) => {
    cal.setOption("headerToolbar", toolbarFor(event.matches));
    cal.setOption("dayMaxEvents", event.matches ? 2 : false);
    if (event.matches && cal.view.type === "timeGridWeek") cal.changeView("listWeek");
  });

  function applyFilter() {
    const terms = Search.parse(document.getElementById("event-search").value);
    current = events.filter((ev) => Search.matches(ev, terms, ["title", "description", "contact"]));
    cal.refetchEvents();
  }
  const searchInput = document.getElementById("event-search");
  const suggestedFilters = [...document.querySelectorAll("[data-suggested-tag]")];
  function syncSuggestedFilters() {
    const value = searchInput.value.trim().toLowerCase();
    suggestedFilters.forEach((button) => {
      button.setAttribute("aria-pressed", String(value === `tag:${button.dataset.suggestedTag}`));
    });
  }
  searchInput.addEventListener("input", () => {
    syncSuggestedFilters();
    applyFilter();
  });
  suggestedFilters.forEach((button) => {
    button.addEventListener("click", () => {
      const active = button.getAttribute("aria-pressed") === "true";
      searchInput.value = active ? "" : `tag:${button.dataset.suggestedTag}`;
      syncSuggestedFilters();
      applyFilter();
    });
  });

  const waiting = document.getElementById("waiting-list");
  events.filter((ev) => !ev.start_at).forEach((ev) => {
    const item = document.createElement("div"); item.className = "waiting-item";
    const a = document.createElement("a"); a.href = `#event=${ev.id}`; a.textContent = ev.title;
    a.onclick = (e) => { e.preventDefault(); openDetail(ev); };
    item.append(a); waiting.append(item);
  });
  if (!waiting.children.length) waiting.hidden = true;

  const deep = location.hash.match(/^#event=([0-9a-f-]+)$/i);
  if (deep) {
    const ev = events.find((row) => row.id === deep[1]);
    if (ev) openDetail(ev);
  }
})();
