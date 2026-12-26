import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";

const [file, flag] = process.argv.slice(2);
if (!file) throw new Error("Usage: node tools/import.mjs seed.json [--dry-run]");
const dry = flag === "--dry-run";
const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_PUBLISHABLE_KEY);
const { error: authError } = await sb.auth.signInWithPassword({
  email: `${process.env.ADMIN_ID}@users.lancasterpa.events`,
  password: process.env.ADMIN_PASSWORD,
});
if (authError) throw authError;

const offset = (ms) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return (Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second) - ms) / 60000;
};
function etToIso(value) {
  if (!value) return null;
  const [date, time] = value.split("T");
  const [y, m, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  const wall = Date.UTC(y, m - 1, d, h, mi);
  let guess = wall - offset(wall) * 60000;
  guess = wall - offset(guess) * 60000;
  return new Date(guess).toISOString();
}
const normalizeTag = (s) => String(s).toLowerCase().trim().replace(/\s+/g, "-")
  .replace(/[^a-z0-9-]/g, "").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const must = (result) => { if (result.error) throw result.error; return result.data; };

async function linkTags(join, foreignKey, id, tags) {
  const names = [...new Set((tags || []).map(normalizeTag).filter(Boolean))];
  if (!names.length || dry) return;
  must(await sb.from("tags").upsert(names.map((name) => ({ name })), { onConflict: "name", ignoreDuplicates: true }));
  const rows = must(await sb.from("tags").select("id").in("name", names));
  must(await sb.from(join).insert(rows.map((tag) => ({ [foreignKey]: id, tag_id: tag.id }))));
}
async function geocode(address) {
  await sleep(1100);
  const url = "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=us&q=" + encodeURIComponent(address);
  const response = await fetch(url, { headers: { "User-Agent": "lancasterpa.events-import (elleonrivers@gmail.com)" } });
  const hits = await response.json();
  return hits[0] ? { lat: +hits[0].lat, lng: +hits[0].lon } : null;
}

const data = JSON.parse(readFileSync(file, "utf8"));
const hostIds = new Map(must(await sb.from("hosts").select("id,title")).map((host) => [host.title, host.id]));
const placeIds = new Map(must(await sb.from("places").select("id,title")).map((place) => [place.title, place.id]));

for (const host of data.hosts || []) {
  if (hostIds.has(host.title)) { console.log("skip host (exists):", host.title); continue; }
  console.log(dry ? "would add host:" : "add host:", host.title);
  if (dry) continue;
  const row = must(await sb.from("hosts").insert({
    title: host.title, description: host.description,
    image_url: host.image_url ?? null, sources: host.sources ?? [],
  }).select("id").single());
  hostIds.set(host.title, row.id);
  await linkTags("host_tags", "host_id", row.id, host.tags);
}
for (const place of data.places || []) {
  if (placeIds.has(place.title)) { console.log("skip place (exists):", place.title); continue; }
  const position = place.lat != null ? { lat: place.lat, lng: place.lng } : await geocode(place.address);
  if (!position) { console.log("SKIPPED, no coordinates found:", place.title); continue; }
  console.log(dry ? "would add place:" : "add place:", place.title);
  if (dry) continue;
  const row = must(await sb.from("places").insert({
    title: place.title, description: place.description ?? null,
    image_url: place.image_url ?? null, sources: place.sources ?? [],
    address: place.address, ...position,
  }).select("id").single());
  placeIds.set(place.title, row.id);
  await linkTags("place_tags", "place_id", row.id, place.tags);
}
for (const event of data.events || []) {
  const missing = [
    ...(event.host_titles || []).filter((title) => !hostIds.has(title)),
    ...(event.place_titles || []).filter((title) => !placeIds.has(title)),
  ];
  console.log(dry ? "would add event:" : "add event:", event.title);
  if (missing.length) {
    console.log("  unknown host/place:", missing.join(", "));
  }
  if (dry || missing.length) continue;
  const row = must(await sb.from("events").insert({
    title: event.title,
    status: event.status ?? "on-schedule",
    description: event.description ?? null,
    image_url: event.image_url ?? null,
    sources: event.sources ?? [],
    contact: event.contact ?? null,
    cost: event.cost ?? null,
    age: event.age ?? null,
    addresses: event.addresses ?? [],
    start_at: etToIso(event.start),
    end_at: etToIso(event.end),
    rrule: event.rrule ?? null,
  }).select("id").single());
  for (const title of event.host_titles || []) {
    must(await sb.from("event_hosts").insert({ event_id: row.id, host_id: hostIds.get(title) }));
  }
  for (const title of event.place_titles || []) {
    must(await sb.from("event_places").insert({ event_id: row.id, place_id: placeIds.get(title) }));
  }
  await linkTags("event_tags", "event_id", row.id, event.tags);
}
