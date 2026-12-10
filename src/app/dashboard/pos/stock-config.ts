// Shared config for the POS shift/event stock counts (load-out).

// Bottles per box of water — how it's packed. Change here if the pack changes.
export const BOTTLES_PER_BOX = 35;

export const FLAVORS = ["PCL", "ACG", "WPM"] as const;
export type Flavor = (typeof FLAVORS)[number];

export const FLAVOR_LABEL: Record<Flavor, string> = {
  PCL: "Pineapple",
  ACG: "Apple-Carrot",
  WPM: "Watermelon",
};

// A planned event's expected load-out, passed to the open-shift form so the
// opener can verify prefilled counts.
export type PlannedEvent = {
  id: string;
  name: string;
  event_date: string | null;
  lines: Array<{ sku_code: string; batch_id: string | null; expected_qty: number }>;
};
