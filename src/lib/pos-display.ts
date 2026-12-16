// Live link between the staff POS and a customer-facing second screen on the
// SAME till (extended monitor). Uses BroadcastChannel — same-origin, same
// browser, no network — so the customer display mirrors the cart instantly
// and keeps working offline at an event. A localStorage copy lets the display
// restore the last cart if it is opened/refreshed after the sale started.

export const POS_DISPLAY_CHANNEL = "njj-pos-customer-display";
export const POS_DISPLAY_LS_KEY = "njj-pos-display-state";

export type PosDisplayItem = {
  label: string;
  emoji?: string;
  qty: number;
  unitPrice: number;
  lineTotal: number;
};

export type PosDisplayState = {
  eventName: string | null;
  items: PosDisplayItem[];
  subtotal: number;
  discount: number;
  total: number;
  paymentMethod: string | null;
  cashTendered: number | null;
  change: number | null;
  updatedAt: number;
};

export type PosDisplayMessage =
  | { type: "state"; state: PosDisplayState }
  | { type: "request" };

export const EMPTY_DISPLAY_STATE: PosDisplayState = {
  eventName: null,
  items: [],
  subtotal: 0,
  discount: 0,
  total: 0,
  paymentMethod: null,
  cashTendered: null,
  change: null,
  updatedAt: 0,
};
