// Renders the shared header, nav and footer so every page stays in sync.
// Each page needs: <header id="site-header"></header> ... <footer id="site-footer"></footer>
(function () {
  const S = window.SITE || {};

  // Which file are we on? Handles /events, /events.html and /
  let file = location.pathname.split("/").pop();
  if (!file) file = "index.html";
  else if (!file.includes(".")) file += ".html";

  const link = (href, label, cls, currentPage = file === href) => {
    const current = currentPage ? ' aria-current="page"' : "";
    return `<a href="${href}"${cls ? ` class="${cls}"` : ""}${current}>${label}</a>`;
  };

  const header = document.getElementById("site-header");
  if (header) {
    header.innerHTML = `
      <a class="skip" href="#main">Skip to content</a>
      <div class="bar">
        <a class="brand" href="index.html">lancasterpa<span>.events</span></a>
        <form class="header-search" action="search.html" method="get" role="search">
          <label class="sr-only" for="header-query">Search events, hosts, and places</label>
          <input id="header-query" name="q" type="search" placeholder="Search events, hosts, and places">
          <button class="header-search-toggle" type="button" aria-label="Open search" aria-expanded="false">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"></circle><path d="m15.5 15.5 5 5"></path></svg>
          </button>
        </form>
        <div class="header-actions">
          <a class="login" href="login.html">Log in</a>
          <a class="btn small header-create" data-auth-only hidden href="create.html">Create Post</a>
          <span id="header-auth-status" class="header-auth-status" role="status" aria-live="polite"></span>
        </div>
      </div>
      <nav class="nav" aria-label="Main">
        <div class="nav-inner">
          ${link("index.html", "Status", "nav-first")}
          <div class="nav-main">
            ${link("events.html", "Events")}
            ${link("places.html", "Places")}
            ${link("search.html?types=hosts", "Hosts", "", file === "search.html" && new URLSearchParams(location.search).get("types") === "hosts")}
          </div>
          ${link("safety.html", "Safety", "nav-last")}
        </div>
      </nav>`;
  }

  const searchForm = document.querySelector(".header-search");
  const searchToggle = document.querySelector(".header-search-toggle");
  const searchInput = document.getElementById("header-query");
  searchToggle?.addEventListener("click", () => {
    const open = searchForm.classList.toggle("is-open");
    searchToggle.setAttribute("aria-expanded", String(open));
    if (open) searchInput.focus();
  });
  searchInput?.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && searchForm.classList.contains("is-open")) {
      searchForm.classList.remove("is-open");
      searchToggle.setAttribute("aria-expanded", "false");
      searchToggle.focus();
    }
  });

  const footer = document.getElementById("site-footer");
  if (footer) {
    footer.className = "footer";
    footer.innerHTML = `
      <span>A community project. No ads.</span>
      <a href="${S.discordUrl || "#"}">Join the Discord server</a>
      <a href="${S.repoUrl || "#"}">Source and data</a>`;
  }

  document.querySelectorAll("[data-discord]").forEach((a) => (a.href = S.discordUrl || "#"));
  document.querySelectorAll("[data-repo]").forEach((a) => (a.href = S.repoUrl || "#"));
})();
