// Supabase client + login state. Load after config.js and the supabase-js script.
// Exposes: window.sb (client) and window.Auth.
(function () {
  const S = window.SITE;
  const sb = window.supabase.createClient(S.supabaseUrl, S.supabaseKey);
  window.sb = sb;

  // Users type a plain user ID; behind the scenes it maps to this fake email.
  const EMAIL_DOMAIN = "users.lancasterpa.events";
  const toEmail = (id) => `${String(id).trim().toLowerCase()}@${EMAIL_DOMAIN}`;

  const Auth = {
    async login(userId, password) {
      const { data, error } = await sb.auth.signInWithPassword({ email: toEmail(userId), password });
      if (error) throw error;
      const profile = await Auth.profile(data.user.id);
      if (!profile) {
        await sb.auth.signOut();
        throw new Error("This account has no site profile. Ask an admin to check the Supabase profiles table.");
      }
      if (profile.disabled) {
        await sb.auth.signOut();
        throw new Error("This account is disabled.");
      }
      return profile;
    },

    async logout() {
      await sb.auth.signOut();
      location.href = "login.html";
    },

    async profile(uuid) {
      const { data, error } = await sb.from("profiles").select("id,user_id,role,disabled").eq("id", uuid).maybeSingle();
      if (error) throw error;
      return data;
    },

    // Returns { uuid, user_id, role, disabled } or null
    async current() {
      const { data, error } = await sb.auth.getSession();
      if (error) throw error;
      if (!data.session) return null;
      const p = await Auth.profile(data.session.user.id);
      return p ? { ...p, uuid: data.session.user.id } : null;
    },

    // For pages that need a login: redirects to login.html and never resolves.
    async require() {
      const me = await Auth.current();
      if (me && !me.disabled) return me;
      const here = location.pathname.split("/").pop() || "index.html";
      location.href = "login.html?next=" + encodeURIComponent(here);
      return new Promise(() => {});
    },
  };
  window.Auth = Auth;

  // Header: swap "Log in" for "Log out"; show/hide login-dependent bits.
  Auth.current().then((me) => {
    window.ME = me;
    document.querySelector(".bar")?.classList.toggle("is-authenticated", !!me);
    const link = document.querySelector(".login");
    if (me && link) {
      const out = document.createElement("button");
      out.type = "button";
      out.className = "login";
      out.textContent = "Log out";
      out.setAttribute("aria-label", `Log out ${me.user_id}`);
      out.addEventListener("click", Auth.logout);
      link.replaceWith(out);
    }
    document.querySelectorAll("[data-auth-only]").forEach((e) => (e.hidden = !me));
    document.querySelectorAll("[data-guest-only]").forEach((e) => (e.hidden = !!me));
    document.dispatchEvent(new CustomEvent("auth-ready", { detail: me }));
  }).catch((error) => {
    console.error("Could not load account status:", error);
    const status = document.getElementById("header-auth-status");
    if (status) status.textContent = "Could not verify account status.";
  });
})();
