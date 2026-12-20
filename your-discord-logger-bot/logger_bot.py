"""
Discord archive bot: logs messages, edits, deletes, reactions, member joins/leaves
to JSONL (one JSON object per line) and downloads every attachment.

Setup:
  pip install -U discord.py
  export DISCORD_TOKEN="your-bot-token"      (Windows: set DISCORD_TOKEN=...)
  python archive_bot.py

Dev portal (Bot tab): enable MESSAGE CONTENT INTENT and SERVER MEMBERS INTENT.
Bot needs: View Channels + Read Message History in every channel.

Output:
  archive/<guild_id>/events.jsonl
  archive/<guild_id>/attachments/<message_id>_<n>_<filename>
"""
import asyncio
import json
import os
import re
from datetime import datetime, timezone
from pathlib import Path

import discord

ROOT = Path(os.getenv("ARCHIVE_DIR", "archive"))
LOCK = asyncio.Lock()

intents = discord.Intents.default()
intents.message_content = True
intents.members = True
client = discord.Client(intents=intents)


def now():
    return datetime.now(timezone.utc).isoformat()


def guild_dir(guild_id):
    d = ROOT / str(guild_id or "dm")
    (d / "attachments").mkdir(parents=True, exist_ok=True)
    return d


async def write(guild_id, record):
    record = {"logged_at": now(), **record}
    line = json.dumps(record, ensure_ascii=False, default=str)
    async with LOCK:
        with open(guild_dir(guild_id) / "events.jsonl", "a", encoding="utf-8") as f:
            f.write(line + "\n")


def safe(name):
    return re.sub(r"[^\w.\-]", "_", name)[:120]


def user_dict(u):
    return {"id": u.id, "name": str(u), "bot": u.bot} if u else None


async def save_attachments(message):
    out = []
    for i, att in enumerate(message.attachments):
        rel = f"attachments/{message.id}_{i}_{safe(att.filename)}"
        entry = {
            "id": att.id,
            "filename": att.filename,
            "content_type": att.content_type,
            "size": att.size,
            "url": att.url,
            "saved_as": None,
        }
        try:
            await att.save(guild_dir(message.guild.id if message.guild else None) / rel)
            entry["saved_as"] = rel
        except Exception as e:
            entry["error"] = repr(e)
        out.append(entry)
    return out


@client.event
async def on_ready():
    print(f"Logged in as {client.user} | guilds: {[g.name for g in client.guilds]}")


@client.event
async def on_message(m: discord.Message):
    gid = m.guild.id if m.guild else None
    await write(gid, {
        "event": "message",
        "message_id": m.id,
        "channel_id": m.channel.id,
        "channel": getattr(m.channel, "name", "dm"),
        "thread_parent_id": getattr(m.channel, "parent_id", None),
        "author": user_dict(m.author),
        "content": m.content,
        "created_at": m.created_at.isoformat(),
        "reply_to": m.reference.message_id if m.reference else None,
        "attachments": await save_attachments(m),
        "embeds": [e.to_dict() for e in m.embeds],
        "stickers": [{"id": s.id, "name": s.name} for s in m.stickers],
        "type": str(m.type),
    })


@client.event
async def on_raw_message_edit(p: discord.RawMessageUpdateEvent):
    d = p.data
    await write(p.guild_id, {
        "event": "edit",
        "message_id": p.message_id,
        "channel_id": p.channel_id,
        "new_content": d.get("content"),
        "edited_timestamp": d.get("edited_timestamp"),
        "attachments": d.get("attachments"),
        "embeds": d.get("embeds"),
    })


@client.event
async def on_raw_message_delete(p: discord.RawMessageDeleteEvent):
    cached = p.cached_message
    await write(p.guild_id, {
        "event": "delete",
        "message_id": p.message_id,
        "channel_id": p.channel_id,
        "cached_content": cached.content if cached else None,
        "cached_author": user_dict(cached.author) if cached else None,
    })


@client.event
async def on_raw_bulk_message_delete(p: discord.RawBulkMessageDeleteEvent):
    await write(p.guild_id, {
        "event": "bulk_delete",
        "message_ids": list(p.message_ids),
        "channel_id": p.channel_id,
    })


@client.event
async def on_raw_reaction_add(p: discord.RawReactionActionEvent):
    await write(p.guild_id, {
        "event": "reaction_add",
        "message_id": p.message_id,
        "channel_id": p.channel_id,
        "user_id": p.user_id,
        "emoji": str(p.emoji),
    })


@client.event
async def on_raw_reaction_remove(p: discord.RawReactionActionEvent):
    await write(p.guild_id, {
        "event": "reaction_remove",
        "message_id": p.message_id,
        "channel_id": p.channel_id,
        "user_id": p.user_id,
        "emoji": str(p.emoji),
    })


@client.event
async def on_member_join(member: discord.Member):
    await write(member.guild.id, {"event": "member_join", "user": user_dict(member)})


@client.event
async def on_member_remove(member: discord.Member):
    await write(member.guild.id, {"event": "member_leave", "user": user_dict(member)})


@client.event
async def on_voice_state_update(member, before, after):
    if before.channel == after.channel:
        return
    await write(member.guild.id, {
        "event": "voice",
        "user": user_dict(member),
        "from": before.channel.id if before.channel else None,
        "to": after.channel.id if after.channel else None,
    })


client.run(os.environ["DISCORD_TOKEN"])