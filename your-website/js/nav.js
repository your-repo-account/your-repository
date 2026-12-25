// Renders the shared header, nav and footer so every page stays in sync.
// Each page needs: <header id="site-header"></header> ... <footer id="site-footer"></footer>
(function () {
  const S = window.SITE || {};

  // Which file are we on? Handles /events, /events.html and /
  let file = location.pathname.split("/").pop();
  if (!file) file = "index.html";
  else if (!file.includes(".")) file += ".html";

  const link = (href, label, cls) => {
    const current = file === href ? ' aria-current="page"' : "";
    return `<a href="${href}"${cls ? ` class="${cls}"` : ""}${current}>${label}</a>`;
  };

  const header = document.getElementById("site-header");
  if (header) {
    header.innerHTML = `
      <a class="skip" href="#main">Skip to content</a>
      <div class="bar">
        <a class="brand" href="index.html">lancasterpa<span>.events</span></a>
        <a class="login" href="login.html">Log in</a>
      </div>
      <nav class="nav" aria-label="Main">
        <div class="nav-inner">
          ${link("index.html", "Status", "nav-first")}
          <div class="nav-main">
            ${link("events.html", "Events")}
            ${link("places.html", "Places")}
            ${link("hosts.html", "Hosts")}
          </div>
          ${link("safety.html", "Safety", "nav-last")}
        </div>
      </nav>`;
  }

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
