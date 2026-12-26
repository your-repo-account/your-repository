(async function () {
  const root = document.getElementById("search-results");
  const count = document.getElementById("result-count");
  const more = document.getElementById("load-more");
  const input = document.getElementById("search-query");
  const checks = [...document.querySelectorAll(".search-types input")];
  const pageSize = 25;
  let visibleCount = pageSize;
  let dataByType;

  const params = new URLSearchParams(location.search);
  input.value = params.get("q") || "";
  const requestedTypes = (params.get("types") || "").split(",").filter(Boolean);
  if (requestedTypes.length) {
    checks.forEach((check) => { check.checked = requestedTypes.includes(check.value); });
  } else {
    checks.forEach((check) => { check.checked = true; });
  }

  try {
    const [events, hosts, places] = await Promise.all([
      sb.from("events").select("*, event_tags(tags(name)), event_hosts(hosts(title)), event_places(places(title))"),
      sb.from("hosts").select("*, host_tags(tags(name))"),
      sb.from("places").select("*, place_tags(tags(name))"),
    ]);
    const failed = [events, hosts, places].find((result) => result.error);
    if (failed) throw failed.error;

    dataByType = {
      events: (events.data || []).map((item) => ({
        ...item,
        tags: (item.event_tags || []).map((tag) => tag.tags?.name).filter(Boolean),
        host: (item.event_hosts || []).map((link) => link.hosts?.title).filter(Boolean).join(" "),
        place: (item.event_places || []).map((link) => link.places?.title).filter(Boolean).join(" "),
      })),
      hosts: (hosts.data || []).map((item) => ({
        ...item,
        tags: (item.host_tags || []).map((tag) => tag.tags?.name).filter(Boolean),
      })),
      places: (places.data || []).map((item) => ({
        ...item,
        tags: (item.place_tags || []).map((tag) => tag.tags?.name).filter(Boolean),
      })),
    };
    applyFilter();
  } catch (error) {
    root.textContent = `Could not load search results: ${error.message}`;
    count.textContent = "";
  }

  function addText(parent, tag, text, className) {
    if (text == null || text === "") return;
    const element = document.createElement(tag);
    element.textContent = text;
    if (className) element.className = className;
    parent.append(element);
  }

  function cardFor(type, item) {
    const card = document.createElement("article");
    card.className = "card";
    const title = document.createElement("h2");
    title.textContent = item.title;
    card.append(title);
    if (item.image_url) {
      const image = document.createElement("img");
      image.className = "card-image";
      image.src = item.image_url;
      image.alt = item.title;
      card.append(image);
    }
    addText(card, "p", item.description);
    if (type === "events") {
      addText(card, "p", item.status === "canceled" ? "Canceled" : item.status);
      if (item.start_at) {
        const when = new Intl.DateTimeFormat("en-US", {
          timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short",
        }).format(new Date(item.start_at));
        addText(card, "p", when);
      }
      addText(card, "p", item.contact);
    }
    if (type === "places") addText(card, "p", item.address);
    if (type === "hosts") {
      (item.sources || []).forEach((source) => {
        try {
          const url = new URL(source);
          if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Unsupported URL scheme");
          const link = document.createElement("a");
          link.href = url.href;
          link.textContent = source;
          card.append(link);
        } catch {
          addText(card, "p", source);
        }
      });
    }
    if (item.tags.length) addText(card, "p", `Tags: ${item.tags.join(", ")}`);
    const link = document.createElement("a");
    link.className = "btn quiet small";
    link.href = type === "events" ? `events.html#event=${item.id}`
      : type === "places" ? `places.html#place=${item.id}`
      : `search.html?types=hosts&q=${encodeURIComponent(item.title)}`;
    link.textContent = type === "hosts" ? "Search this host" : "Open listing";
    card.append(link);
    return card;
  }

  function applyFilter() {
    if (!dataByType) return;
    const terms = Search.parse(input.value);
    const fields = ["title", "description", "address", "contact", "host", "place"];
    const selected = checks.filter((check) => check.checked).map((check) => check.value);
    const results = selected.flatMap((type) => dataByType[type]
      .filter((item) => Search.matches(item, terms, fields))
      .map((item) => ({ type, item })));
    const shown = results.slice(0, visibleCount);
    root.replaceChildren();

    for (const type of selected) {
      const matches = shown.filter((result) => result.type === type);
      if (!matches.length) continue;
      const section = document.createElement("section");
      section.className = "search-section";
      const heading = document.createElement("h2");
      heading.textContent = type[0].toUpperCase() + type.slice(1);
      section.append(heading);
      const cards = document.createElement("div");
      cards.className = "cards";
      matches.forEach((result) => cards.append(cardFor(type, result.item)));
      section.append(cards);
      root.append(section);
    }

    count.textContent = results.length
      ? `Showing ${shown.length} of ${results.length} results.`
      : "No results match your search.";
    more.hidden = shown.length >= results.length;
  }

  document.getElementById("search-form").addEventListener("submit", (event) => {
    event.preventDefault();
    applyFilter();
  });
  input.addEventListener("input", () => { visibleCount = pageSize; applyFilter(); });
  checks.forEach((check) => check.addEventListener("change", () => {
    if (!checks.some((item) => item.checked)) check.checked = true;
    visibleCount = pageSize;
    applyFilter();
  }));
  more.addEventListener("click", () => {
    visibleCount += pageSize;
    applyFilter();
  });
})();
