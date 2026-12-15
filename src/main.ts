import "@fontsource/instrument-sans/400.css";
import "@fontsource/instrument-sans/500.css";
import "@fontsource/instrument-sans/600.css";
import "@fontsource/jetbrains-mono/500.css";
import "@fontsource/jetbrains-mono/600.css";
import "./style.css";
import { DECKS, PALETTES, cardNumber, parseCustomCards, ROOM_CODE, type DeckId, type RoomView } from "./decks";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: unknown) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const fmt = (n: number) => String(Math.round(n * 10) / 10);
const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};

const ADJ = ["brave", "calm", "swift", "lucky", "bold", "quiet", "sunny", "clever", "merry", "steady", "keen", "jolly"];
const NOUN = ["otter", "falcon", "maple", "comet", "badger", "harbor", "lynx", "cedar", "pebble", "heron", "orca", "fern"];
const pick1 = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const randomCode = () => `${pick1(ADJ)}-${pick1(NOUN)}-${10 + Math.floor(Math.random() * 90)}`;
const cleanCode = (s: string) => s.trim().toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "").slice(0, 40);

// A random id per browser; it's what lets you write your own seat.
let pid = store.get("sp-pid");
if (!pid || !/^[a-zA-Z0-9-]{16,64}$/.test(pid)) { pid = crypto.randomUUID(); store.set("sp-pid", pid); }

let code = "";
let room: RoomView | null = null;
let etag = "";
let pollTimer = 0;
let lastAction = 0;
let failures = 0;
let estimate: string | null = null;
let estimateRound = "";

/* ---------------- network ---------------- */
async function api(body: Record<string, unknown>) {
  lastAction = Date.now();
  const res = await fetch(`/api/room/${code}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ pid, ...body }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong. Try again.");
  lastAction = Date.now();
  return data as RoomView;
}

/** Runs an action; resolves to an error message, or "" when it worked. */
async function act(body: Record<string, unknown>, quiet = false): Promise<string> {
  try {
    const v = await api(body);
    if (code) { room = v; etag = ""; render(); }
    return "";
  } catch (e) {
    const msg = (e as Error).message;
    if (!quiet) toast(msg);
    return msg;
  }
}
/** Long labels (custom cards, XXL) get a smaller face so they fit on a card. */
const fit = (v: string | null | undefined) => (v && [...v].length > 3 ? " long" : "");

async function poll() {
  clearTimeout(pollTimer);
  if (!code) return;
  if (document.hidden) { pollTimer = window.setTimeout(poll, 5000); return; }
  const started = Date.now();
  const forCode = code;
  try {
    const res = await fetch(`/api/room/${forCode}?pid=${encodeURIComponent(pid!)}`, {
      headers: etag ? { "if-none-match": etag } : {},
    });
    if (forCode !== code) return;
    if (res.status === 200) {
      const v = (await res.json()) as RoomView;
      etag = res.headers.get("etag") || "";
      // Ignore a poll that started before our latest action finished: it may be stale.
      if (started >= lastAction) { room = v; render(); }
    } else if (res.status !== 304) throw new Error(String(res.status));
    failures = 0;
    setConn("on");
  } catch {
    failures++;
    setConn(failures > 2 ? "err" : "wait");
  }
  pollTimer = window.setTimeout(poll, failures ? Math.min(10000, 1500 * 2 ** failures) : 1500);
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && code) poll(); });

function setConn(kind: "on" | "wait" | "err" | "off") {
  $("connDot").className = "dot" + (kind === "off" ? "" : " " + kind);
  const here = room ? room.players.length : 0;
  $("connText").textContent =
    kind === "on" ? `Live · ${here} at the table` : kind === "wait" ? "Connecting…" : kind === "err" ? "Can't reach the server, retrying" : "Not in a room";
}

let toastTimer = 0;
function toast(msg: string) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.remove("on"), 2600);
}

/* ---------------- lobby & routing ---------------- */
function routeCode() {
  const m = location.pathname.match(/^\/r\/([^/]+)/);
  return m ? cleanCode(decodeURIComponent(m[1])) : "";
}

function showLobby(prefill = "") {
  code = ""; room = null; clearTimeout(pollTimer);
  $("game").classList.add("hide"); $("lobby").classList.remove("hide");
  for (const id of ["roomChip", "leaveBtn", "inviteBtn"]) $(id).classList.add("hide");
  $<HTMLInputElement>("nameIn").value = store.get("sp-name") || "";
  $<HTMLInputElement>("codeIn").value = prefill || randomCode();
  setConn("off");
  applyPalette(myPalette());
  document.title = "Scrum Poker";
}

async function enter(c: string, name: string) {
  code = c; etag = ""; room = null;
  $("roomName").textContent = c;
  $("lobby").classList.add("hide"); $("game").classList.remove("hide");
  for (const id of ["roomChip", "leaveBtn", "inviteBtn"]) $(id).classList.remove("hide");
  document.title = `${c} · Scrum Poker`;
  setConn("wait");
  render();
  try {
    room = await api({ action: "join", name, palette: myPalette() });
    render();
    poll();
  } catch (e) {
    showLobby(c);
    $("joinErr").textContent = (e as Error).message;
  }
}

$("newCode").onclick = () => { $<HTMLInputElement>("codeIn").value = randomCode(); };
$("joinForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const name = $<HTMLInputElement>("nameIn").value.trim().slice(0, 24);
  const c = cleanCode($<HTMLInputElement>("codeIn").value);
  if (!name) { $("joinErr").textContent = "Add your name so the team knows whose card is whose."; return; }
  if (!ROOM_CODE.test(c)) { $("joinErr").textContent = "Room codes use letters, numbers and dashes (at least 2)."; return; }
  $("joinErr").textContent = "";
  store.set("sp-name", name);
  if (routeCode() !== c) history.pushState(null, "", `/r/${c}`);
  enter(c, name);
});
$("leaveBtn").onclick = () => {
  const c = code;
  if (c) fetch(`/api/room/${c}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pid, action: "leave" }) }).catch(() => {});
  history.pushState(null, "", "/");
  showLobby();
};
$("inviteBtn").onclick = async () => {
  const link = `${location.origin}/r/${code}`;
  try { await navigator.clipboard.writeText(link); toast("Invite link copied"); }
  catch { toast(link); }
};
window.addEventListener("popstate", start);

function start() {
  const c = routeCode();
  const name = store.get("sp-name");
  if (c && name) { if (c !== code) enter(c, name); }
  else showLobby(c);
}

/* ---------------- colour themes ----------------
   A room's theme belongs to the room and is set by its creator. Outside a room
   (the lobby) we show your own last-used theme, which new rooms you create start with. */
const palBox = $("palBox"), palBtn = $("palBtn");
const myPalette = () => store.get("sp-palette") || "felt";
function applyPalette(id: string) {
  if (id === "felt") delete document.documentElement.dataset.palette;
  else document.documentElement.dataset.palette = id;
}
function choosePalette(id: string) {
  store.set("sp-palette", id);
  applyPalette(id);
  if (code && room) {
    room = { ...room, palette: id as RoomView["palette"] };
    act({ action: "palette", palette: id });
  }
  drawPalettes();
}
function drawPalettes() {
  const cur = code && room ? room.palette : myPalette();
  const locked = !!(code && room && !room.canTheme);
  palBox.innerHTML =
    (code ? `<p class="palnote">${locked ? "The room's creator picks the colors for everyone." : "Colors apply to everyone in this room."}</p>` : "") +
    PALETTES.map((p) =>
      `<button type="button" role="radio" aria-checked="${p.id === cur}" data-p="${p.id}" ${locked ? "disabled" : ""}><span class="big" style="--c:${p.acc}"></span>${esc(p.name)}</button>`).join("");
}
function togglePal(open: boolean) {
  if (open) drawPalettes();
  palBox.classList.toggle("hide", !open);
  palBtn.setAttribute("aria-expanded", String(open));
  if (open) palBox.querySelector<HTMLButtonElement>("[aria-checked=true]:not(:disabled)")?.focus();
}
palBtn.onclick = (e) => { e.stopPropagation(); togglePal(palBox.classList.contains("hide")); };
palBox.addEventListener("click", (e) => {
  e.stopPropagation();
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-p]");
  if (b && !b.disabled) choosePalette(b.dataset.p!);
});
document.addEventListener("click", () => togglePal(false));
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !palBox.classList.contains("hide")) { togglePal(false); palBtn.focus(); } });

/* ---------------- table controls ---------------- */
const deckSel = $<HTMLSelectElement>("deck");
deckSel.innerHTML = Object.entries(DECKS).map(([k, d]) => `<option value="${k}">${esc(d.label)}</option>`).join("");
/* Custom cards: choosing "Custom…" opens an editor; the room switches only when the list is saved. */
const customBox = $<HTMLFormElement>("customBox");
const customIn = $<HTMLInputElement>("customIn");
let editingCustom = false;
function openCustom() {
  editingCustom = true;
  const current = room?.custom.length ? room.custom : (store.get("sp-custom") || "1, 2, 3, 5, 8, 13, ?").split(/[,\s]+/);
  customIn.value = current.join(", ");
  $("customErr").textContent = "";
  customBox.classList.remove("hide");
  customIn.focus();
  customIn.select();
}
function closeCustom() {
  editingCustom = false;
  customBox.classList.add("hide");
  render();
}
deckSel.onchange = () => {
  if (deckSel.value === "custom") { openCustom(); return; }
  if (editingCustom) closeCustom();
  store.set("sp-deck", deckSel.value);
  act({ action: "deck", deck: deckSel.value as DeckId });
};
$("editCustom").onclick = openCustom;
$("customCancel").onclick = closeCustom;
customBox.addEventListener("submit", async (e) => {
  e.preventDefault();
  const parsed = parseCustomCards(customIn.value);
  if (!parsed.ok) { $("customErr").textContent = parsed.error; return; }
  store.set("sp-custom", parsed.cards.join(", "));
  const err = await act({ action: "deck", deck: "custom", cards: parsed.cards }, true);
  if (err) { $("customErr").textContent = err; return; }
  closeCustom();
});

let tkTimer = 0;
let tkPending = false; // a typed name not yet sent: don't overwrite it
$("ticket").addEventListener("input", () => {
  clearTimeout(tkTimer);
  tkPending = true;
  lastAction = Date.now();
  tkTimer = window.setTimeout(() => { tkPending = false; act({ action: "ticket", ticket: $<HTMLInputElement>("ticket").value }); }, 400);
});
$("restartBtn").onclick = () => { act({ action: "restartCount" }).then(() => toast("Count restarted at Ticket 1")); };
$("revealBtn").onclick = () => act({ action: "reveal" });
$("revoteBtn").onclick = () => act({ action: "revote" });
$("clearBtn").onclick = () => act({ action: "clear" });
$<HTMLInputElement>("watching").onchange = (e) => act({ action: "watch", watching: (e.target as HTMLInputElement).checked });

$("cards").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>(".cd");
  if (!b || b.disabled || !room) return;
  const v = room.you.vote === b.dataset.v ? null : b.dataset.v!;
  // Show the pick at once; the server answer confirms it.
  room = { ...room, you: { ...room.you, vote: v }, players: room.players.map((p) => (p.me ? { ...p, voted: v !== null } : p)) };
  render();
  act({ action: "vote", card: v });
});

$("results").addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  const k = t.closest<HTMLButtonElement>(".pk");
  if (k) { estimate = k.dataset.v!; render(); return; }
  if (t.closest("#saveNext") && estimate) act({ action: "save", estimate });
});

$("copyHist").onclick = async () => {
  const txt = (room?.history || []).map((x) => `${x.k}\t${x.e}`).join("\n");
  if (!txt) { toast("Nothing pointed yet"); return; }
  try { await navigator.clipboard.writeText(txt); toast("List copied"); } catch { toast("Your browser blocked copying"); }
};
let clearArmed = 0;
$("clearHist").onclick = () => {
  if (!room?.history.length) return;
  if (Date.now() - clearArmed > 3000) { clearArmed = Date.now(); toast("Press Clear again to empty the list"); return; }
  clearArmed = 0;
  act({ action: "clearHistory" });
};

/* ---------------- render ---------------- */
function render() {
  if (!code) return;
  const r = room;
  const deck = r?.cards ?? DECKS.fib.cards;
  const ticket = $<HTMLInputElement>("ticket");
  if (r && !tkPending && (document.activeElement !== ticket || ticket.value === "")) ticket.value = r.ticket;
  if (r) {
    // While the custom editor is open, keep "Custom…" selected until it is saved or cancelled.
    deckSel.value = editingCustom ? "custom" : r.deck;
    applyPalette(r.palette);
  }
  $("editCustom").classList.toggle("hide", r?.deck !== "custom" || editingCustom);
  if (r && !palBox.classList.contains("hide")) drawPalettes();
  $("tnum").textContent = `Ticket ${r?.num ?? 1}`;
  $<HTMLButtonElement>("restartBtn").disabled = !r || r.num <= 1;
  if (r && estimateRound !== r.roundId) { estimate = null; estimateRound = r.roundId; }

  const players = r?.players ?? [];
  const voters = players.filter((p) => !p.watching);
  const watchers = players.filter((p) => p.watching);
  const revealed = !!r?.revealed;

  $("seats").innerHTML = !r
    ? '<p class="say">Taking a seat…</p>'
    : voters.length
      ? voters.map((p) => {
          const up = revealed && p.card !== null;
          const state = revealed ? (p.card !== null ? "" : "no vote") : p.voted ? "ready" : "thinking…";
          return `<div class="seat"><div class="pc${up ? " up" : ""}${!p.voted ? " empty" : ""}"><i class="bk"></i><i class="fr${fit(p.card)}">${esc(p.card ?? "")}</i></div><div class="nm">${esc(p.name)}${p.me ? " (you)" : ""}</div><div class="st">${state}</div></div>`;
        }).join("")
      : '<p class="say">Everyone here is watching. Untick "Watch only" to take a seat.</p>';

  const voted = voters.filter((p) => p.voted).length;
  $("say").textContent = revealed
    ? "Cards are up. Talk through the spread, then save an estimate below."
    : voters.length ? `${voted} of ${voters.length} have picked a card${voted === voters.length && voted ? " — ready to reveal." : "."}` : "";
  $("watch").textContent = watchers.length ? "Watching: " + watchers.map((p) => p.name + (p.me ? " (you)" : "")).join(", ") : "";
  $("revealBtn").classList.toggle("hide", revealed);
  $<HTMLButtonElement>("revealBtn").disabled = !voted;
  $("revoteBtn").classList.toggle("hide", !revealed);

  const you = r?.you;
  const watching = !!you?.watching;
  $<HTMLInputElement>("watching").checked = watching;
  $("handTitle").textContent = watching ? "Watching this round" : revealed ? "Cards are revealed"
    : you?.vote != null ? "Your pick is in (tap it again to take it back)" : "Pick your card";
  $("cards").innerHTML = deck.map((v) => {
    const on = you?.vote === v;
    const label = v === "☕" ? "Need a break" : v === "?" ? "Not sure" : `Estimate ${v}`;
    return `<button type="button" class="cd${on ? " on" : ""}${fit(v)}" data-v="${esc(v)}" aria-pressed="${on}" aria-label="${esc(label)}" ${watching || revealed || !r ? "disabled" : ""}>${esc(v)}</button>`;
  }).join("");

  renderResults(r, deck);

  const hist = r?.history ?? [];
  $("hist").innerHTML = hist.length
    ? hist.slice().reverse().map((x) => `<li><span>${esc(x.k)}</span><b>${esc(x.e)}</b></li>`).join("")
    : '<li class="muted">Saved estimates show up here for everyone in the room.</li>';
  const nums = hist.map((x) => cardNumber(x.e)).filter((x): x is number => x !== null);
  $("total").textContent = hist.length
    ? `${hist.length} ticket${hist.length > 1 ? "s" : ""}` + (nums.length ? ` · ${fmt(nums.reduce((a, b) => a + b, 0))} points` : "")
    : "";
  if (r && failures === 0 && code) setConn("on");
}

function renderResults(r: RoomView | null, deck: string[]) {
  const box = $("results");
  if (!r || !r.revealed) {
    box.innerHTML = '<p class="muted">Cards stay face down until someone presses Reveal. The average, the agreement and the spread of votes appear here.</p>';
    return;
  }
  const votes = r.players.filter((p) => !p.watching && p.card !== null) as { name: string; card: string }[];
  const counts = new Map<string, string[]>();
  for (const p of votes) counts.set(p.card, [...(counts.get(p.card) ?? []), p.name]);
  const order = [...counts.keys()].sort((a, b) => deck.indexOf(a) - deck.indexOf(b));
  const real = order.filter((v) => v !== "?" && v !== "☕");
  let top: string | null = null, topN = 0;
  for (const v of real) { const n = counts.get(v)!.length; if (n >= topN) { top = v; topN = n; } } // ties go to the higher card
  const nums = votes.map((p) => cardNumber(p.card)).filter((x): x is number => x !== null);
  const idx = real.map((v) => deck.indexOf(v));
  const spread = idx.length ? Math.max(...idx) - Math.min(...idx) : 0;
  // Suggest the top card only if it is still in the deck (a vote from before a deck change may not be).
  if (estimate === null && top !== null && deck.includes(top)) estimate = top;
  // Decks with words (T-shirt sizes, custom labels) have no average: show the most picked card.
  const tshirt = real.some((v) => cardNumber(v) === null);
  const avg = nums.length ? fmt(nums.reduce((a, b) => a + b, 0) / nums.length) : "–";
  const agree = votes.length && top ? Math.round((topN / votes.length) * 100) + "%" : "–";
  const max = Math.max(1, ...[...counts.values()].map((a) => a.length));

  box.innerHTML = `
    <div class="kp">
      <div><b>${tshirt ? esc(top ?? "–") : avg}</b><span>${tshirt ? "Most picked" : "Average"}</span></div>
      <div><b>${agree}</b><span>Agreement</span></div>
      <div><b>${votes.length}</b><span>Votes</span></div>
    </div>
    <div class="dist">${order.map((v) => {
      const who = counts.get(v)!;
      return `<div class="dr${v === top ? " best" : ""}"><span class="v">${esc(v)}</span><div><div class="bar"><i style="width:${(who.length / max) * 100}%"></i></div><div class="who">${who.length} · ${esc(who.join(", "))}</div></div></div>`;
    }).join("") || '<p class="muted">Nobody voted this round.</p>'}</div>
    ${spread >= 3 ? '<p class="warn">Wide spread. Ask the lowest and highest voters to explain their thinking, then vote again.</p>' : ""}
    <div class="fin">
      <p>Estimate to record for Ticket ${r.num}${r.ticket ? ` · ${esc(r.ticket)}` : ""}</p>
      <div class="picks">${deck.filter((v) => v !== "☕").map((v) => `<button type="button" class="pk${estimate === v ? " on" : ""}" data-v="${esc(v)}" aria-pressed="${estimate === v}">${esc(v)}</button>`).join("")}</div>
      <button class="btn pri" id="saveNext" type="button" ${estimate ? "" : "disabled"}>Save and next ticket</button>
    </div>`;
}

start();
