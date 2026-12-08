// Shared by the browser app and the room function.
export type DeckId = "fib" | "mfib" | "pow2" | "tshirt";

export const DECKS: Record<DeckId, { label: string; cards: string[] }> = {
  fib: { label: "Fibonacci", cards: ["0", "½", "1", "2", "3", "5", "8", "13", "21", "34", "?", "☕"] },
  mfib: { label: "Modified Fibonacci", cards: ["0", "½", "1", "2", "3", "5", "8", "13", "20", "40", "100", "?", "☕"] },
  pow2: { label: "Powers of 2", cards: ["0", "1", "2", "4", "8", "16", "32", "?", "☕"] },
  tshirt: { label: "T-shirt sizes", cards: ["XS", "S", "M", "L", "XL", "XXL", "?", "☕"] },
};

export const isDeck = (d: unknown): d is DeckId => typeof d === "string" && d in DECKS;

/** Numeric value of a card, or null for ?, ☕ and T-shirt sizes. */
export const cardNumber = (v: string): number | null =>
  v === "½" ? 0.5 : /^\d+$/.test(v) ? Number(v) : null;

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
  history: HistoryItem[];
  players: { id: string; name: string; watching: boolean; voted: boolean; card: string | null; me: boolean }[];
  you: { vote: string | null; watching: boolean; name: string };
}
