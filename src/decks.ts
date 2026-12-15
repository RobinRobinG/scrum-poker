// Shared by the browser app and the room function.
export type DeckId = "fib" | "pow2" | "tshirt" | "custom";

/** Built-in decks. "custom" has no cards of its own: the room defines them. */
export const DECKS: Record<DeckId, { label: string; cards: string[] }> = {
  fib: { label: "Fibonacci", cards: ["0", "1", "2", "3", "5", "8", "13", "21", "?", "☕"] },
  pow2: { label: "Powers of 2", cards: ["0", "1", "2", "4", "8", "16", "32", "?", "☕"] },
  tshirt: { label: "T-shirt sizes", cards: ["XS", "S", "M", "L", "XL", "XXL", "?", "☕"] },
  custom: { label: "Custom…", cards: [] },
};

export const isDeck = (d: unknown): d is DeckId => typeof d === "string" && d in DECKS;

/** The cards a room deals: its custom list, or a built-in deck. */
export const cardsFor = (deck: DeckId, custom: string[]): string[] => (deck === "custom" ? custom : DECKS[deck].cards);

export const CUSTOM_MAX_CARDS = 20;
export const CUSTOM_MAX_LENGTH = 5;

/**
 * Reads a custom deck typed as "1, 2, 4, 8, ?" (commas or spaces). Cards keep
 * the order given; duplicates are an error so every card means one thing.
 */
export function parseCustomCards(input: unknown): { ok: true; cards: string[] } | { ok: false; error: string } {
  const raw = Array.isArray(input) ? input.map(String).join(",") : typeof input === "string" ? input : "";
  const cards = raw.split(/[,\s]+/).map((c) => c.replace(/[\u0000-\u001f\u007f]/g, "").trim()).filter(Boolean);
  if (cards.length < 2) return { ok: false, error: "Add at least two cards, separated by commas or spaces." };
  if (cards.length > CUSTOM_MAX_CARDS) return { ok: false, error: `Use at most ${CUSTOM_MAX_CARDS} cards.` };
  const long = cards.find((c) => [...c].length > CUSTOM_MAX_LENGTH);
  if (long) return { ok: false, error: `“${long}” is too long: cards hold up to ${CUSTOM_MAX_LENGTH} characters.` };
  const dup = cards.find((c, i) => cards.indexOf(c) !== i);
  if (dup) return { ok: false, error: `“${dup}” is in the list twice.` };
  return { ok: true, cards };
}

/** Numeric value of a card, or null for ?, ☕, T-shirt sizes and other words. */
export const cardNumber = (v: string): number | null => (/^\d+(\.\d+)?$/.test(v) ? Number(v) : null);

/**
 * Room themes: an accent colour from the tinytools palette. The ids are stored
 * with each room, so they keep their original names (felt, ocean, …).
 */
export const PALETTES = [
  { id: "felt", name: "Mint", acc: "#6ee7a8" },
  { id: "ocean", name: "Sky", acc: "#7cc4ff" },
  { id: "midnight", name: "Violet", acc: "#b49cff" },
  { id: "plum", name: "Pink", acc: "#ff8fc7" },
  { id: "slate", name: "Amber", acc: "#ffb86b" },
  { id: "casino", name: "Coral", acc: "#ff7a85" },
  { id: "christmas", name: "Christmas", acc: "#ff5f6d" },
] as const;
export type PaletteId = (typeof PALETTES)[number]["id"];
export const isPalette = (p: unknown): p is PaletteId => PALETTES.some((x) => x.id === p);

export const ROOM_CODE = /^[a-z0-9][a-z0-9-]{1,39}$/;

export interface HistoryItem { k: string; e: string }

export interface RoomView {
  code: string;
  roundId: string;
  /** Ticket number: starts at 1, goes up with each saved estimate. */
  num: number;
  ticket: string;
  revealed: boolean;
  deck: DeckId;
  /** The cards this room deals (the custom list when deck is "custom"). */
  cards: string[];
  /** The room's custom cards, kept even while another deck is in use. */
  custom: string[];
  /** The room's color theme, chosen by whoever created the room. */
  palette: PaletteId;
  /** Whether this viewer may change the theme (the room's creator). */
  canTheme: boolean;
  history: HistoryItem[];
  players: { id: string; name: string; watching: boolean; voted: boolean; card: string | null; me: boolean }[];
  you: { vote: string | null; watching: boolean; name: string };
}
