// Add-a-host form. Needs auth.js and components.js.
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
  if (editId) {
    const { data, error } = await sb.from("hosts")
      .select("*, host_tags(tags(name))").eq("id", editId).maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("Host not found.");
    if (window.ME && window.ME.uuid !== data.created_by && window.ME.role !== "admin") {
      throw new Error("You cannot edit this host.");
    }
    f["title"].value = data.title || "";
    f["description"].value = data.description || "";
    f["sources"].value = (data.sources || []).join("\n");
    const existing = (data.host_tags || []).map((x) => x.tags && x.tags.name).filter(Boolean);
    tags.set(existing);
    document.querySelector("#form button[type=submit]").textContent = "Save changes";
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const title = f["title"].value.trim();
    const description = f["description"].value.trim();
    const sources = UI.parseLines(f["sources"].value);

    const problem =
      (!title && "Title is required.") ||
      (!description && "Description is required.") ||
      UI.checkUrls(sources) ||
      image.check();
    if (problem) return UI.setStatus(status, problem, "error");

    UI.busy(form, true);
    UI.setStatus(status, "Saving...");
    let id = null;
    try {
      let imageUrl = null;
      if (editId) {
        const { data: existing } = await sb.from("hosts").select("image_url").eq("id", editId).single();
        imageUrl = existing && existing.image_url;
      }
      const uploaded = await image.upload(me.uuid);
      if (uploaded) imageUrl = uploaded;
      if (editId) {
        const { error } = await sb.from("hosts").update({ title, description, image_url: imageUrl, sources }).eq("id", editId);
        if (error) throw error;
        id = editId;
        await sb.from("host_tags").delete().eq("host_id", editId);
      } else {
        const { data, error } = await sb.from("hosts").insert({ title, description, image_url: imageUrl, sources }).select("id").single();
        if (error) throw error;
        id = data.id;
      }
      await UI.saveTags("host_tags", "host_id", id, tags.get());

      form.reset(); tags.reset(); image.reset();
      UI.setStatus(status, "Host added.", "ok");
    } catch (err) {
      if (id) await sb.from("hosts").delete().eq("id", id);
      UI.setStatus(status, UI.errText(err), "error");
    } finally {
      UI.busy(form, false);
    }
  });
})();
