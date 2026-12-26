// Shared helpers for the add-* forms. Needs window.sb (auth.js). Exposes window.UI.
window.UI = (function () {
  let uid = 0;
  const nextId = (p) => `${p}-${++uid}`;

  // ---------- small utilities ----------
  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => {
      if (k === "class") n.className = v;
      else if (k === "text") n.textContent = v;
      else n.setAttribute(k, v);
    });
    kids.forEach((k) => n.append(k));
    return n;
  }

  function setStatus(node, msg, kind) {
    node.textContent = msg || "";
    node.className = "status" + (kind ? " " + kind : "");
  }

  function busy(form, on) {
    form.querySelectorAll("button, input, select, textarea").forEach((c) => (c.disabled = on));
    form.setAttribute("aria-busy", String(on));
  }

  // Exact error text, plus a hint for the most common permission failure.
  function errText(err) {
    const msg = (err && err.message) || String(err);
    const hint = err && err.code === "42501" ? " (Your account may be disabled, or you are not logged in.)" : "";
    return msg + hint;
  }

  const parseLines = (text) => String(text || "").split("\n").map((s) => s.trim()).filter(Boolean);

  function checkUrls(lines, max = 10) {
    if (lines.length > max) return `Add at most ${max} links.`;
    for (const l of lines) {
      try {
        const u = new URL(l);
        if (u.protocol !== "http:" && u.protocol !== "https:") throw 0;
      } catch {
        return `Not a valid link (start with https://): ${l}`;
      }
    }
    return null;
  }

  const blankToNull = (s) => {
    const t = String(s || "").trim();
    return t === "" ? null : t;
  };

  // ---------- map area limit (about 100 miles beyond the county) ----------
  const CENTER = { lat: 40.0379, lng: -76.3055 };
  const MAX_KM = 200;
  function distanceKm(a, b) {
    const R = 6371, rad = (d) => (d * Math.PI) / 180;
    const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  const withinRange = (lat, lng) => distanceKm(CENTER, { lat, lng }) <= MAX_KM;

  // ---------- Eastern time ----------
  function etOffsetMinutes(ms) {
    const f = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York", hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
    const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
    return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - ms) / 60000;
  }
  // "2026-12-25T18:30" (Eastern wall time) -> ISO string in UTC
  function etToIso(local) {
    if (!local) return null;
    const [d, t] = local.split("T");
    const [y, m, da] = d.split("-").map(Number);
    const [h, mi] = t.split(":").map(Number);
    const wall = Date.UTC(y, m - 1, da, h, mi);
    let guess = wall - etOffsetMinutes(wall) * 60000;
    guess = wall - etOffsetMinutes(guess) * 60000;
    return new Date(guess).toISOString();
  }

  // ---------- recurrence -> iCal RRULE ----------
  const DAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
  // cfg: { mode, interval, days[], monthDay, nth, nthDay, startLocal }
  function buildRrule(cfg) {
    const mode = cfg.mode;
    if (!mode || mode === "none") return null;
    const startDate = cfg.startLocal ? cfg.startLocal.split("T")[0].split("-").map(Number) : null;
    if (mode === "daily") return "FREQ=DAILY";
    if (mode === "weekly") {
      let days = cfg.days || [];
      if (!days.length && startDate) days = [DAYS[new Date(Date.UTC(startDate[0], startDate[1] - 1, startDate[2])).getUTCDay()]];
      if (!days.length) throw new Error("Pick at least one day of the week.");
      const n = Math.max(1, Math.min(12, parseInt(cfg.interval, 10) || 1));
      return `FREQ=WEEKLY;INTERVAL=${n};BYDAY=${days.join(",")}`;
    }
    if (mode === "monthly-date") {
      let d = parseInt(cfg.monthDay, 10);
      if (!d && startDate) d = startDate[2];
      if (!d || d < 1 || d > 31) throw new Error("Enter a day of the month from 1 to 31.");
      return `FREQ=MONTHLY;BYMONTHDAY=${d}`;
    }
    if (mode === "monthly-nth") {
      const nth = cfg.nth === "last" ? "-1" : String(parseInt(cfg.nth, 10));
      if (!/^-?[1-4]$/.test(nth) || !DAYS.includes(cfg.nthDay)) throw new Error("Pick which weekday of the month.");
      return `FREQ=MONTHLY;BYDAY=${nth}${cfg.nthDay}`;
    }
    throw new Error("Unknown repeat option.");
  }

  // ---------- tags ----------
  function normalizeTag(s) {
    return String(s || "").toLowerCase().trim().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  }

  async function tagNames() {
    const { data, error } = await window.sb.from("tags").select("name").order("name");
    if (error) throw error;
    return (data || []).map((t) => t.name);
  }

  // Suggest-as-you-type tag entry. Returns { get(), reset() }.
  function tagPicker(root, existing) {
    const state = new Set();
    const listId = nextId("taglist");
    const chips = el("div", { class: "chips", "aria-live": "polite" });
    const input = el("input", { type: "text", list: listId, placeholder: "Type a tag, press Enter", autocomplete: "off", enterkeyhint: "done", "aria-label": "Add a tag" });
    const add = el("button", { type: "button", class: "btn quiet small", text: "Add tag" });
    const dl = el("datalist", { id: listId });
    (existing || []).forEach((n) => dl.append(el("option", { value: n })));
    root.replaceChildren(chips, el("div", { class: "row" }, input, add), dl);

    function draw() {
      chips.replaceChildren(...[...state].map((t) => {
        const x = el("button", { type: "button", "aria-label": `Remove tag ${t}`, text: "\u00d7" });
        x.addEventListener("click", () => { state.delete(t); draw(); });
        return el("span", { class: "chip" }, t + " ", x);
      }));
    }
    function commit() {
      input.value.split(",").map(normalizeTag).filter(Boolean).forEach((t) => state.add(t));
      input.value = "";
      draw();
    }
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === ",") { e.preventDefault(); commit(); }
    });
    input.addEventListener("change", commit);
    add.addEventListener("click", commit);

    return {
      get() { commit(); return [...state]; },
      set(names) { state.clear(); (names || []).forEach((name) => state.add(normalizeTag(name))); draw(); },
      reset() { state.clear(); input.value = ""; draw(); },
    };
  }

  // Create missing tags, then link them to a row via a join table.
  async function saveTags(joinTable, fk, rowId, names) {
    if (!names.length) return;
    const sb = window.sb;
    const up = await sb.from("tags").upsert(names.map((name) => ({ name })), { onConflict: "name", ignoreDuplicates: true });
    if (up.error) throw up.error;
    const got = await sb.from("tags").select("id,name").in("name", names);
    if (got.error) throw got.error;
    const ins = await sb.from(joinTable).insert(got.data.map((t) => ({ [fk]: rowId, tag_id: t.id })));
    if (ins.error) throw ins.error;
  }

  // ---------- choose existing items (hosts, places) ----------
  // items: [{ id, label }]. Returns { get() -> ids, reset() }.
  function chooser(root, opts) {
    const { items, max, noun } = opts;
    const picked = new Map(); // id -> label
    const listId = nextId("choose");
    const chips = el("div", { class: "chips", "aria-live": "polite" });
    const input = el("input", { type: "text", list: listId, placeholder: `Start typing to find a ${noun}`, autocomplete: "off", "aria-label": `Add a ${noun}` });
    const add = el("button", { type: "button", class: "btn quiet small", text: "Add" });
    const note = el("p", { class: "hint" });
    const dl = el("datalist", { id: listId });
    items.forEach((i) => dl.append(el("option", { value: i.label })));
    root.replaceChildren(chips, el("div", { class: "row" }, input, add), note, dl);

    function draw() {
      chips.replaceChildren(...[...picked].map(([id, label]) => {
        const x = el("button", { type: "button", "aria-label": `Remove ${label}`, text: "\u00d7" });
        x.addEventListener("click", () => { picked.delete(id); draw(); });
        return el("span", { class: "chip" }, label + " ", x);
      }));
    }
    function commit() {
      const v = input.value.trim().toLowerCase();
      if (!v) return;
      const hit = items.find((i) => i.label.toLowerCase() === v);
      if (!hit) { note.textContent = `No ${noun} called that. Pick one from the suggestions.`; return; }
      if (max && picked.size >= max && !picked.has(hit.id)) { note.textContent = `You can add up to ${max}.`; return; }
      picked.set(hit.id, hit.label);
      input.value = "";
      note.textContent = "";
      draw();
    }
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } });
    input.addEventListener("change", commit);
    add.addEventListener("click", commit);

    return {
      get: () => [...picked.keys()],
      set(ids) { picked.clear(); (ids || []).forEach((id) => { const hit = items.find((item) => item.id === id); if (hit) picked.set(hit.id, hit.label); }); draw(); },
      reset() { picked.clear(); input.value = ""; note.textContent = ""; draw(); },
    };
  }

  // Make labels unique ("Title (address)", adding #2 etc. if still duplicated)
  function uniqueLabels(rows, labelFn) {
    const seen = new Map();
    return rows.map((r) => {
      let label = labelFn(r);
      const n = (seen.get(label) || 0) + 1;
      seen.set(label, n);
      if (n > 1) label += ` #${n}`;
      return { id: r.id, label };
    });
  }

  function reportDialog(targetType, targetId) {
    if (!window.SITE || !window.SITE.turnstileSiteKey) {
      setStatus(document.getElementById("status"), "Reporting is not configured yet.", "error");
      return;
    }
    let dialog = document.getElementById("report-dialog");
    if (!dialog) {
      dialog = el("dialog", { id: "report-dialog", class: "detail-dialog report-dialog" });
      document.body.append(dialog);
    }
    const reason = el("textarea", { maxlength: "1000", required: "required", "aria-label": "Reason for report" });
    const turnstileBox = el("div", {});
    const status = el("p", { class: "status", role: "status" });
    const submit = el("button", { type: "button", class: "btn", text: "Send report" });
    const close = el("button", { type: "button", class: "btn quiet", text: "Close" });
    dialog.replaceChildren(el("h2", { text: "Report this listing" }),
      el("label", { text: "Reason" }, reason), turnstileBox, status,
      el("div", { class: "detail-actions" }, submit, close));
    close.addEventListener("click", () => dialog.close());

    const renderWidget = () => {
      if (!window.turnstile) return setTimeout(renderWidget, 100);
      turnstileBox.replaceChildren();
      const widget = window.turnstile.render(turnstileBox, { sitekey: window.SITE.turnstileSiteKey });
      submit.onclick = async () => {
        const text = reason.value.trim();
        if (!text) return setStatus(status, "A reason is required.", "error");
        submit.disabled = true;
        setStatus(status, "Sending...");
        try {
          const token = window.turnstile.getResponse(widget);
          const res = await fetch(window.SITE.supabaseUrl + "/functions/v1/submit-report", {
            method: "POST",
            headers: { "Content-Type": "application/json", apikey: window.SITE.supabaseKey },
            body: JSON.stringify({ target_type: targetType, target_id: targetId, reason: text, token }),
          });
          const out = await res.json();
          if (!res.ok) throw new Error(out.error || "Report failed.");
          reason.value = "";
          setStatus(status, "Thanks, your report was sent.", "ok");
          window.turnstile.reset(widget);
        } catch (err) {
          setStatus(status, err.message || "Report failed.", "error");
        } finally {
          submit.disabled = false;
        }
      };
    };
    renderWidget();
    dialog.showModal();
  }

  // ---------- images ----------
  async function resizeImage(file, max = 1600, quality = 0.82) {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bmp, 0, 0, w, h);
    return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Could not process that image."))), "image/jpeg", quality));
  }

  // Returns { check(), upload(userUuid) -> url|null, reset() }
  function imageField(root) {
    const input = el("input", { type: "file", accept: "image/*", "aria-label": "Choose an image" });
    const preview = el("img", { alt: "Preview of the chosen image", class: "preview" });
    preview.hidden = true;
    const clear = el("button", { type: "button", class: "btn quiet small", text: "Remove image" });
    clear.hidden = true;
    root.replaceChildren(input, preview, clear);

    function reset() { input.value = ""; preview.hidden = true; clear.hidden = true; preview.removeAttribute("src"); }
    input.addEventListener("change", () => {
      const f = input.files[0];
      if (!f) return reset();
      preview.src = URL.createObjectURL(f);
      preview.hidden = false;
      clear.hidden = false;
    });
    clear.addEventListener("click", reset);

    return {
      check() {
        const f = input.files[0];
        if (!f) return null;
        if (!f.type.startsWith("image/")) return "That file isn't an image.";
        if (f.size > 25 * 1024 * 1024) return "That image is over 25 MB.";
        return null;
      },
      async upload(userUuid) {
        const f = input.files[0];
        if (!f) return null;
        const blob = await resizeImage(f);
        const path = `${userUuid}/${crypto.randomUUID()}.jpg`;
        const { error } = await window.sb.storage.from("images").upload(path, blob, { contentType: "image/jpeg", cacheControl: "31536000" });
        if (error) throw error;
        return window.sb.storage.from("images").getPublicUrl(path).data.publicUrl;
      },
      reset,
    };
  }

  return {
    el, setStatus, busy, errText, parseLines, checkUrls, blankToNull,
    CENTER, MAX_KM, withinRange, distanceKm,
    etToIso, buildRrule, normalizeTag,
    tagNames, tagPicker, saveTags, chooser, uniqueLabels, imageField, reportDialog,
  };
})();
