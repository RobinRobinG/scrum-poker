// Shared by the browser app and the room function.
export type DeckId = "fib" | "mfib" | "pow2" | "tshirt";

export const DECKS: Record<DeckId, { label: string; cards: string[] }> = {
  fib: { label: "Fibonacci", cards: ["0", "1", "2", "3", "5", "8", "13", "21", "?", "☕"] },
  mfib: { label: "Modified Fibonacci", cards: ["0", "1", "2", "3", "5", "8", "13", "20", "40", "100", "?", "☕"] },
  pow2: { label: "Powers of 2", cards: ["0", "1", "2", "4", "8", "16", "32", "?", "☕"] },
  tshirt: { label: "T-shirt sizes", cards: ["XS", "S", "M", "L", "XL", "XXL", "?", "☕"] },
};

export const isDeck = (d: unknown): d is DeckId => typeof d === "string" && d in DECKS;

/** Numeric value of a card, or null for ?, ☕ and T-shirt sizes. ½ is no longer dealt, but older history may hold it. */
export const cardNumber = (v: string): number | null =>
  v === "½" ? 0.5 : /^\d+$/.test(v) ? Number(v) : null;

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
  /** The room's color theme, chosen by whoever created the room. */
  palette: PaletteId;
  /** Whether this viewer may change the theme (the room's creator). */
  canTheme: boolean;
  history: HistoryItem[];
  players: { id: string; name: string; watching: boolean; voted: boolean; card: string | null; me: boolean }[];
  you: { vote: string | null; watching: boolean; name: string };
}
