window.Search = (function () {
  function parse(q) {
    const out = [];
    const re = /(?:(\w+):)?(?:"([^"]+)"|(\S+))/g;
    let m;
    while ((m = re.exec(q || ""))) {
      const value = (m[2] || m[3] || "").toLowerCase();
      if (value) out.push({ field: m[1] ? m[1].toLowerCase() : null, value });
    }
    return out;
  }
  function matches(item, terms, anyFields) {
    const has = (k, v) => String(item[k] ?? "").toLowerCase().includes(v);
    return terms.every(({ field, value }) => {
      if (field === "tag") return (item.tags || []).includes(value.replace(/\s+/g, "-"));
      if (field) return has(field, value);
      return anyFields.some((k) => has(k, value)) ||
        (item.tags || []).some((tag) => tag.includes(value));
    });
  }
  function href(type, title) {
    return `search.html?${new URLSearchParams({ types: type, q: title })}`;
  }
  return { parse, matches, href };
})();
