import type { Feature, MultiPolygon, Polygon } from "geojson";

export const MODES = ["car", "walk", "bike", "transit"] as const;
export type Mode = (typeof MODES)[number];

export const CATEGORIES = [
  "cafe",
  "restaurant",
  "bar",
  "fast_food",
  "dessert",
  "park",
  "museum",
  "cinema",
  "library",
  "shopping",
  "fun",
  "sport",
  "playground",
  "viewpoint",
] as const;
export type Category = (typeof CATEGORIES)[number];

export const FILTERS = ["open", "wheelchair", "outdoor", "vegetarian", "vegan", "halal", "wifi", "dogs"] as const;
export type Filter = (typeof FILTERS)[number];

export const SORTS = ["fair", "equal", "total"] as const;
export type Sort = (typeof SORTS)[number];

/** "I can travel this long at most", in minutes. The same steps as the search budgets. */
export const LIMITS_MIN = [15, 30, 45, 60] as const;
export type Limit = (typeof LIMITS_MIN)[number];

export const MIN_PEOPLE = 2;
export const MAX_PEOPLE = 8;
/** Beyond this, "meet in the middle" is a road trip and the venue search area would be huge. */
export const MAX_SPREAD_KM = 150;

export type LatLon = { lat: number; lon: number };

export type Person = { mode: Mode; point: LatLon; maxMin?: Limit };

export type SearchRequest = {
  people: Person[];
  /** "" = leaving now, else when to be there: wall clock "YYYY-MM-DDTHH:mm" where the group meets. */
  when: string;
  categories: Category[];
  text: string;
  filters: Filter[];
};

export type Area = Feature<Polygon | MultiPolygon>;

export type Venue = {
  id: string;
  /** "" for places that rarely have one (playgrounds, viewpoints). */
  name: string;
  category: Category | "other";
  point: LatLon;
  tags: Record<string, string>;
};

export type OpenState = "open" | "closed" | "unknown";

export type ScoredVenue = Venue & {
  /** Seconds per person, same order as request.people. */
  times: number[];
  /** true where the time is a straight-line estimate, not a routed time. */
  estimated: boolean[];
  max: number;
  spread: number;
  total: number;
  /** 0 = one person does all the travelling, 100 = everyone travels equally long. */
  fairness: number;
  /** Someone's own travel limit does not allow this place. */
  over: boolean;
  open: OpenState;
  /** Wall clock "YYYY-MM-DDTHH:mm" at which `open` flips next, if known and within a week. */
  changesAt: string | null;
};

export type SearchStage = "areas" | "zone" | "venues" | "times";

export type SearchErrorCode = "bad_request" | "too_far" | "providers_down" | "timeout" | "internal";

export type SearchEvent =
  | { type: "stage"; stage: SearchStage }
  /** Can arrive more than once: the search widens while there are too few venues. */
  | {
      type: "zone";
      budgetMin: number;
      zone: Area;
      areas: (Area | null)[];
      farApart: boolean;
      /** No place fits everyone's own limit, so the limits were set aside. */
      limitsBroken: boolean;
      /** Indexes of people whose area is an estimate (provider failed). */
      estimatedPeople: number[];
    }
  /** At most one preview comes first: the same shape, with guessed times and without opening hours. */
  | {
      type: "result";
      preview: boolean;
      venues: ScoredVenue[];
      /** Venue details (hours, accessibility) unavailable, so tag filters were not applied. */
      limited: boolean;
      /** IANA zone of the meeting place. */
      timeZone: string;
      /** Planned: when to be there. Otherwise: when everyone leaves. */
      at: string;
      planned: boolean;
    }
  | { type: "error"; code: SearchErrorCode };

/** One leg of a trip; car, walk and bike trips have exactly one. */
export type RouteLeg = {
  mode: Mode | "rail" | "metro" | "tram" | "bus" | "ferry" | "other";
  seconds: number;
  metres: number | null;
  /** Encoded polyline, precision 6. */
  line: string;
  from: string;
  to: string;
  /** ISO instants, transit only. */
  start: string | null;
  end: string | null;
  route: string | null;
  headsign: string | null;
  colour: string | null;
  stops: number | null;
};

export type Route = { seconds: number; start: string | null; end: string | null; legs: RouteLeg[] };
