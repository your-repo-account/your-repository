// Login page. Needs auth.js.
(async function () {
  // Only allow redirects to our own pages, e.g. ?next=add-event.html
  const raw = new URLSearchParams(location.search).get("next") || "";
  const next = /^[a-z0-9-]+\.html$/.test(raw) ? raw : "index.html";

  const form = document.getElementById("form");
  const status = document.getElementById("status");
  try {
    const me = await Auth.current();
    if (me && !me.disabled) { location.replace(next); return; }
  } catch (err) {
    UI.setStatus(status, "Could not check the current session: " + UI.errText(err), "error");
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const uid = form.elements["uid"].value.trim();
    const pw = form.elements["pw"].value;
    if (!uid || !pw) return UI.setStatus(status, "Enter your user ID and password.", "error");

    UI.busy(form, true);
    UI.setStatus(status, "Logging in...");
    try {
      await Auth.login(uid, pw);
      location.href = next;
    } catch (err) {
      UI.setStatus(status, UI.errText(err), "error");
      UI.busy(form, false);
    }
  });
})();
