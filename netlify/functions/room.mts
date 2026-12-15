import type { Config } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { cardsFor, isDeck, isPalette, parseCustomCards, ROOM_CODE, type DeckId, type PaletteId, type HistoryItem, type RoomView } from "../../src/decks.ts";

/*
 * One endpoint per room: GET polls the table, POST performs an action.
 *
 * Storage (Netlify Blobs, strong consistency):
 *   rooms/<code>/state      shared table state (ticket number and name, deck, round, reveal, history)
 *   rooms/<code>/p/<pid>    one key per participant (name, vote, last seen)
 *
 * Each participant only ever writes their own key, so two people voting at the
 * same moment can never overwrite each other. Votes are only sent to other
 * browsers once the round is revealed.
 */

interface State { roundId: string; num: number; ticket: string; revealed: boolean; deck: DeckId; custom: string[]; history: HistoryItem[]; updated: number;
  palette: PaletteId; /** participant id of the room's creator; never sent to browsers */ owner: string }
interface Participant { name: string; watching: boolean; vote: string | null; roundId: string; seen: number }

const ONLINE_MS = 60_000;          // drop from the table after a minute without a poll
const FORGET_MS = 7 * 86_400_000;  // delete participant records after a week away
const EXPIRE_MS = 30 * 86_400_000; // a room unused for 30 days starts fresh
const HEARTBEAT_MS = 20_000;

const store = () => getStore({ name: "scrum-poker", consistency: "strong" });
const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 12);
const freshState = (deck: DeckId = "fib"): State =>
  ({ roundId: newId(), num: 1, ticket: "", revealed: false, deck, custom: [], history: [], updated: Date.now(), palette: "felt", owner: "" });

const clip = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, n) : "");
const validPid = (v: unknown): v is string => typeof v === "string" && /^[a-zA-Z0-9-]{16,64}$/.test(v);

async function publicId(pid: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(pid)));
  return Array.from(bytes.slice(0, 6), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function loadState(code: string): Promise<State> {
  const s = (await store().get(`rooms/${code}/state`, { type: "json" })) as State | null;
  if (!s || Date.now() - (s.updated ?? 0) > EXPIRE_MS) return freshState();
  const parsed = parseCustomCards(s.custom);
  const custom = parsed.ok ? parsed.cards : [];
  // Rooms on a deck that no longer exists (Modified Fibonacci) move to Fibonacci.
  const deck: DeckId = isDeck(s.deck) && (s.deck !== "custom" || custom.length) ? s.deck : "fib";
  return { ...s, deck, custom, num: Number.isInteger(s.num) && s.num > 0 ? s.num : 1, palette: isPalette(s.palette) ? s.palette : "felt", owner: typeof s.owner === "string" ? s.owner : "" };
}
const ticketLabel = (s: State) => (s.ticket ? `Ticket ${s.num} · ${s.ticket}` : `Ticket ${s.num}`);
const saveState = (code: string, s: State) => store().setJSON(`rooms/${code}/state`, { ...s, updated: Date.now() });

async function loadPeople(code: string) {
  const st = store();
  const { blobs } = await st.list({ prefix: `rooms/${code}/p/` });
  const now = Date.now();
  const out: { pid: string; p: Participant }[] = [];
  await Promise.all(
    blobs.slice(0, 200).map(async ({ key }) => {
      const p = (await st.get(key, { type: "json" })) as Participant | null;
      if (!p) return;
      if (now - p.seen > FORGET_MS) { await st.delete(key); return; }
      out.push({ pid: key.split("/").pop()!, p });
    }),
  );
  return out;
}

async function view(code: string, pid: string, state: State, me: Participant | null): Promise<RoomView> {
  const now = Date.now();
  const people = await loadPeople(code);
  const players: RoomView["players"] = [];
  for (const { pid: id, p } of people.sort((a, b) => a.p.name.localeCompare(b.p.name))) {
    const isMe = id === pid;
    if (!isMe && now - p.seen > ONLINE_MS) continue;
    const current = p.roundId === state.roundId && p.vote !== null;
    players.push({
      id: await publicId(id),
      name: p.name || "Someone",
      watching: p.watching,
      voted: current,
      card: state.revealed && current ? p.vote : null,
      me: isMe,
    });
  }
  // The creator sets the theme. If their seat is gone (no visit for a week), anyone may take over.
  const canTheme = !state.owner || state.owner === pid || !people.some((x) => x.pid === state.owner);
  const myVote = me && me.roundId === state.roundId ? me.vote : null;
  return {
    code, roundId: state.roundId, num: state.num, ticket: state.ticket, revealed: state.revealed, deck: state.deck,
    cards: cardsFor(state.deck, state.custom), custom: state.custom,
    palette: state.palette, canTheme, history: state.history, players,
    you: { vote: myVote, watching: me?.watching ?? false, name: me?.name ?? "" },
  };
}

function respond(req: Request, body: RoomView) {
  const json = JSON.stringify(body);
  let h = 0;
  for (let i = 0; i < json.length; i++) h = (Math.imul(31, h) + json.charCodeAt(i)) | 0;
  const etag = `"${(h >>> 0).toString(36)}"`;
  const headers = { "content-type": "application/json", "cache-control": "no-store", etag };
  if (req.method === "GET" && req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
  return new Response(json, { headers });
}

const bad = (msg: string, status = 400) => Response.json({ error: msg }, { status });

export default async (req: Request) => {
  const url = new URL(req.url);
  const code = (url.pathname.split("/").pop() || "").toLowerCase();
  if (!ROOM_CODE.test(code)) return bad("Room codes use 2–40 lowercase letters, numbers and dashes.");
  const st = store();

  if (req.method === "GET") {
    const pid = url.searchParams.get("pid");
    if (!validPid(pid)) return bad("Missing participant id.");
    const state = await loadState(code);
    const key = `rooms/${code}/p/${pid}`;
    const me = (await st.get(key, { type: "json" })) as Participant | null;
    if (me && Date.now() - me.seen > HEARTBEAT_MS) { me.seen = Date.now(); await st.setJSON(key, me); }
    return respond(req, await view(code, pid, state, me));
  }

  if (req.method !== "POST") return bad("Method not allowed.", 405);
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return bad("Invalid JSON."); }
  const pid = body.pid;
  if (!validPid(pid)) return bad("Missing participant id.");

  const key = `rooms/${code}/p/${pid}`;
  let state = await loadState(code);
  let me = (await st.get(key, { type: "json" })) as Participant | null;
  const action = body.action;

  if (action === "join") {
    const name = clip(body.name, 24);
    if (!name) return bad("Add a name so the team knows whose card is whose.");
    me = { name, watching: me?.watching ?? false, vote: me?.vote ?? null, roundId: me?.roundId ?? "", seen: Date.now() };
    await st.setJSON(key, me);
    if (!(await st.getMetadata(`rooms/${code}/state`))) {
      // A brand-new room: its creator chooses the colors.
      state.owner = pid;
      if (isPalette(body.palette)) state.palette = body.palette;
      await saveState(code, state);
    }
    return respond(req, await view(code, pid, state, me));
  }
  if (action === "leave") {
    await st.delete(key);
    return Response.json({ ok: true });
  }
  if (!me) return bad("Join the room first.", 409);
  me.seen = Date.now();

  const newRound = (extra: Partial<State> = {}) => { state = { ...state, ...extra, roundId: newId(), revealed: false }; };

  switch (action) {
    case "vote": {
      const card = body.card;
      if (state.revealed) return bad("Cards are already revealed.", 409);
      if (me.watching) return bad("Watchers don't vote.", 409);
      if (card !== null && (typeof card !== "string" || !cardsFor(state.deck, state.custom).includes(card))) return bad("That card isn't in this deck.");
      me.vote = card as string | null;
      me.roundId = state.roundId;
      await st.setJSON(key, me);
      return respond(req, await view(code, pid, state, me));
    }
    case "watch":
      me.watching = body.watching === true;
      if (me.watching) me.vote = null;
      await st.setJSON(key, me);
      return respond(req, await view(code, pid, state, me));
    case "ticket":
      state.ticket = clip(body.ticket, 120);
      break;
    case "deck": {
      if (!isDeck(body.deck)) return bad("Unknown deck.");
      if (body.deck !== "custom") { newRound({ deck: body.deck }); break; }
      const parsed = parseCustomCards(body.cards);
      if (!parsed.ok) return bad(parsed.error);
      newRound({ deck: "custom", custom: parsed.cards });
      break;
    }
    case "reveal":
      state.revealed = true;
      break;
    case "revote":
      newRound();
      break;
    case "clear":
      newRound({ ticket: "" });
      break;
    case "save": {
      const e = body.estimate;
      if (typeof e !== "string" || !cardsFor(state.deck, state.custom).includes(e)) return bad("Pick an estimate from the deck.");
      const history = [...state.history, { k: ticketLabel(state), e }].slice(-100);
      newRound({ ticket: "", history, num: state.num + 1 });
      break;
    }
    case "restartCount":
      newRound({ ticket: "", num: 1 });
      break;
    case "palette": {
      if (!isPalette(body.palette)) return bad("Unknown color theme.");
      const ownerHere = state.owner && state.owner !== pid && (await st.getMetadata(`rooms/${code}/p/${state.owner}`));
      if (ownerHere) return bad("Only the person who created this room can change its colors.", 403);
      state.owner = pid;
      state.palette = body.palette;
      break;
    }
    case "clearHistory":
      state.history = [];
      break;
    default:
      return bad("Unknown action.");
  }
  await Promise.all([saveState(code, state), st.setJSON(key, me)]);
  return respond(req, await view(code, pid, state, me));
};

export const config: Config = { path: "/api/room/:code", method: ["GET", "POST"] };
