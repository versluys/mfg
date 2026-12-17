// The contract between Sim and UI: the data model and the moves a seat can make. Owned by the Lead.
// A change here is its own PR, merged before work that depends on it.
// Draft. These are the network types for Phase 2 (docs/design.md section 5). The Phase 1 shop-flow
// types (stations, routes, work in progress, jobs, cash) are the Lead's first Phase 1 issue.

/** A whole number of turns since the game started. One turn is one week (design 5.1). */
export type Turn = number;
/** A whole number of days since the game started. Delay costs and promise dates are in days (design 5.2). */
export type Day = number;
/** US dollars. */
export type Usd = number;

export type ShopId = string;
export type PartId = string;
export type RequestId = string;
export type QuoteId = string;
export type OrderId = string;

/** A process step a shop can run, for example printing, heat treatment, machining, inspection. */
export type ProcessId = string;

/** How far an outside shop's capability is proven (design 5.5). */
export type EvidenceTier = 'claimed' | 'assessed' | 'validated';

/** The size and kind of part a capability can take. Kept abstract until the Designer defines part families. */
export interface Envelope {
  /** Largest part dimension in millimeters. */
  maxSizeMm: number;
  /** Part families this capability accepts. Empty means any. */
  families: string[];
}

export interface Shop {
  id: ShopId;
  name: string;
  owner: 'player' | 'ai';
  /** Map position in kilometers from the region center. */
  location: { x: number; y: number };
  /** Inside the 60-minute drive region (design 5.4). */
  inRegion: boolean;
  cash: Usd;
  /** Share of recent jobs shipped by the promised date and passed first inspection, 0 to 1 (design 5.2). */
  deliveryScore: number;
}

export interface Capability {
  shop: ShopId;
  process: ProcessId;
  envelope: Envelope;
  /** Hours of this process the shop can run per turn. */
  capacityPerTurn: number;
  /** Price per hour when the shop is empty; the AI raises it as the shop fills (design 5.3). */
  baseRate: Usd;
  evidenceTier: EvidenceTier;
  /** Probability-like reliability, 0 to 1, that drives how far actual delivery slips (design 5.3). */
  reliability: number;
}

export interface Part {
  id: PartId;
  family: string;
  /** Process steps the part needs, in order. */
  steps: ProcessId[];
  quantity: number;
}

export interface Route {
  part: PartId;
  /** One entry per step, with the shop assigned to run it. */
  steps: { process: ProcessId; shop: ShopId }[];
  /** True once a first article has passed. Changing a shop on a qualified route triggers requalification (design 5.5). */
  qualified: boolean;
}

export interface BuyerRequest {
  kind: 'buyer';
  id: RequestId;
  part: PartId;
  quantity: number;
  needDay: Day;
  closingTurn: Turn;
  requiredTier: EvidenceTier;
  /** Daily cost of delay used in the award rule, set per request (design 5.2, 7). */
  dailyCostOfDelay: Usd;
}

export interface ProcessRequest {
  kind: 'process';
  id: RequestId;
  requestingShop: ShopId;
  process: ProcessId;
  envelope: Envelope;
  quantity: number;
  neededByDay: Day;
  closingTurn: Turn;
}

export type BoardRequest = BuyerRequest | ProcessRequest;

export interface Quote {
  id: QuoteId;
  request: RequestId;
  biddingShop: ShopId;
  price: Usd;
  promiseDay: Day;
}

export type OrderStatus = 'awarded' | 'in-work' | 'shipped' | 'inspected';

export interface Order {
  id: OrderId;
  awardedQuote: QuoteId;
  status: OrderStatus;
  actualShipDay?: Day;
  passedFirstInspection?: boolean;
}

export interface DeliveryRecord {
  shop: ShopId;
  order: OrderId;
  promisedDay: Day;
  actualDay: Day;
  passedFirstInspection: boolean;
}

/** Everything needed to show the game and to replay it. */
export interface TurnState {
  turn: Turn;
  seed: number;
  shops: Shop[];
  capabilities: Capability[];
  parts: Part[];
  routes: Route[];
  openRequests: BoardRequest[];
  quotes: Quote[];
  orders: Order[];
  deliveryRecords: DeliveryRecord[];
}

/**
 * Moves a seat can make in a turn (design 5.1). The player and every AI shop use exactly these.
 * The player sees AI shops' tiers and delivery records but never their queues; a queue shows only
 * through the price and promise date in a Quote answering a ProcessRequest (design 5.3).
 */
export type Move =
  | { type: 'post-process-request'; shop: ShopId; request: Omit<ProcessRequest, 'id' | 'kind' | 'requestingShop'> }
  | { type: 'quote'; shop: ShopId; request: RequestId; price: Usd; promiseDay: Day }
  | { type: 'decline'; shop: ShopId; request: RequestId }
  | { type: 'end-turn'; shop: ShopId };
