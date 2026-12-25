// Accessible two-tab switcher for the Status page. Deep links: index.html#in and index.html#out
(function () {
  const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
  if (!tabs.length) return;

  function select(id, updateHash) {
    tabs.forEach((t) => {
      const on = t.id === id;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
    });
    if (updateHash) history.replaceState(null, "", id === "tab-out" ? "#out" : "#in");
  }

  tabs.forEach((t) => {
    t.addEventListener("click", () => select(t.id, true));
    t.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      const step = e.key === "ArrowRight" ? 1 : -1;
      const next = tabs[(tabs.indexOf(t) + step + tabs.length) % tabs.length];
      next.focus();
      select(next.id, true);
    });
  });

  const fromHash = () => select(location.hash === "#out" ? "tab-out" : "tab-in", false);
  window.addEventListener("hashchange", fromHash);
  fromHash();
})();
