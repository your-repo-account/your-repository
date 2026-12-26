import { createClient } from "@supabase/supabase-js";
import { mkdirSync, writeFileSync, existsSync, readFileSync, appendFileSync } from "node:fs";

const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, {
  auth: { persistSession: false },
});
mkdirSync("data", { recursive: true });

async function all(table, columns, orderBy) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    let q = sb.from(table).select(columns);
    orderBy.forEach((column) => { q = q.order(column); });
    const { data, error } = await q.range(from, from + 999);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 1000) return rows;
  }
}

const tables = [
  ["profiles", "id,user_id,role,disabled,created_at", ["user_id"]],
  ["tags", "*", ["name"]],
  ["hosts", "*", ["id"]],
  ["places", "*", ["id"]],
  ["events", "*", ["id"]],
  ["event_exceptions", "*", ["id"]],
  ["event_hosts", "*", ["event_id", "host_id"]],
  ["event_places", "*", ["event_id", "place_id"]],
  ["event_tags", "*", ["event_id", "tag_id"]],
  ["place_tags", "*", ["place_id", "tag_id"]],
  ["host_tags", "*", ["host_id", "tag_id"]],
];
for (const [table, columns, orderBy] of tables) {
  writeFileSync(`data/${table}.json`, JSON.stringify(await all(table, columns, orderBy), null, 2) + "\n");
}

const logFile = "data/edit_log.jsonl";
let lastId = 0;
if (existsSync(logFile)) {
  const lines = readFileSync(logFile, "utf8").trim().split("\n").filter(Boolean);
  if (lines.length) lastId = JSON.parse(lines[lines.length - 1]).id;
}
for (;;) {
  const { data, error } = await sb.from("edit_log").select("*").gt("id", lastId).order("id").limit(1000);
  if (error) throw error;
  if (!data.length) break;
  appendFileSync(logFile, data.map((row) => JSON.stringify(row)).join("\n") + "\n");
  lastId = data[data.length - 1].id;
}
console.log("mirror complete");
