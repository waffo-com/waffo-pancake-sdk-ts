// ---------------------------------------------------------------------------
// Client config
// ---------------------------------------------------------------------------

export interface WaffoPancakeConfig {
  /** Merchant ID in `MER_{base62}` format (sent as X-Merchant-Id header) */
  merchantId: string;
  /** RSA private key in PEM format for request signing */
  privateKey: string;
  /** Base URL override (default: https://api.waffo.ai) */
  baseUrl?: string;
  /** Custom fetch implementation (default: global fetch) */
  fetch?: typeof fetch;
  /**
   * Environment that customer sessions operate in (sent as the `X-Environment`
   * header alongside the session token's Bearer credential).
   *
   * API Key requests do not need this — the gateway derives their environment
   * from the key itself. Session tokens carry no environment, so the gateway
   * requires the header and rejects the request with HTTP 400 without it.
   *
   * There is no default: a wrong guess would route the call to the other
   * environment. Supply it here, or per session via
   * {@link CustomerSessionOptions.environment}.
   *
   * @see {@link WaffoPancake.customer}
   */
  environment?: `${Environment}`;
  /**
   * Custom RSA public key(s) for webhook signature verification.
   *
   * - `string` — single key used for both test and prod environments
   * - `{ test?, prod? }` — per-environment keys
   *
   * Resolution order per environment: config key → env var → built-in key.
   * @see {@link VerifyWebhookOptions} for per-call overrides
   */
  webhookPublicKey?: WebhookPublicKeys;
}

/** Options for {@link WaffoPancake.customer}. */
export interface CustomerSessionOptions {
  /**
   * Environment this session operates in, overriding
   * {@link WaffoPancakeConfig.environment} for a single session.
   *
   * Required when the client config omits `environment`.
   */
  environment?: `${Environment}`;
}

// ---------------------------------------------------------------------------
// Per-call request options
// ---------------------------------------------------------------------------

/**
 * Options accepted as the last argument of every write method.
 *
 * Public: pass one to make a single call idempotent. Nothing is sent when the
 * object (or the field) is omitted.
 */
export interface RequestOptions {
  /**
   * Idempotency key for this call, sent as `X-Idempotency-Key`. Omit it and the
   * header is not sent at all — the SDK never derives a key for you.
   *
   * Platform semantics once a key is sent:
   * - The first request executes and its 2xx response is cached for **24 hours**
   * - A repeat of the same key returns that cached response without re-executing
   * - A repeat while the original is still in flight returns **409**
   * - A non-2xx original does not occupy the key; the same key can be retried
   *
   * The key is the whole cache identity of the request, so **uniqueness is yours
   * to guarantee**: at most 256 characters of letters, numbers, hyphens and
   * underscores, and distinct per logical operation (a merchant id plus a UUID is
   * the usual shape). A malformed key is rejected by the gateway with a 400.
   * @see docs/api-reference/errors.mdx (Idempotency for Safe Retries)
   */
  idempotencyKey?: string;
}

// ---------------------------------------------------------------------------
// API response envelope
// ---------------------------------------------------------------------------

/**
 * Single Notice entry within `errors` or `warnings` arrays.
 *
 * Both REST and GraphQL envelopes use the same Notice shape. `aiHint` is the
 * structured migration instruction for LLM consumers (see handbook
 * `command-layer.md` aiHint four-line template).
 *
 * @example
 * { message: "Store slug already exists", layer: "store" }
 * @example
 * { message: "webhookSettings field ignored", layer: "store",
 *   aiHint: "Switch to client.webhooks.add / update / remove" }
 */
export interface Notice {
  /** Human-readable message */
  message: string;
  /** Layer that produced this notice */
  layer: `${ErrorLayer}`;
  /** Structured migration / remediation instruction for LLM consumers */
  aiHint?: string;
}

/** @deprecated Use {@link Notice}. Kept for backwards compatibility with existing imports. */
export type ApiError = Notice;

/**
 * API response envelope. Both REST writes and GraphQL queries return this shape:
 * - Success: `{ data: T }` (optionally with `warnings`)
 * - Failure: `{ data: null, errors: Notice[] }`
 * - Partial success (GraphQL only): `{ data: T, errors: Notice[] }`
 *
 * `errors` are ordered by call stack: `[0]` is the deepest layer, `[n]` is the outermost.
 *
 * See handbook `coding-standards/code-style-guide/command-layer.md` for the wire contract.
 */
export interface Envelope<T> {
  data: T | null;
  errors?: Notice[];
  warnings?: Notice[];
}

/** Transport-layer result: HTTP status plus the parsed envelope. */
export interface PostResult<T> extends Envelope<T> {
  /** HTTP status code from the response */
  status: number;
}

// ---------------------------------------------------------------------------
// Enums (runtime-accessible values)
// ---------------------------------------------------------------------------

/**
 * Environment type.
 * @see docs/api-reference/authentication.mdx
 */
export enum Environment {
  Test = "test",
  Prod = "prod",
}

/**
 * Tax category for products.
 * @see docs/api-reference/endpoints/onetime-products/overview.mdx
 */
export enum TaxCategory {
  DigitalGoods = "digital_goods",
  SaaS = "saas",
  Software = "software",
  Ebook = "ebook",
  OnlineCourse = "online_course",
  Consulting = "consulting",
  ProfessionalService = "professional_service",
}

/**
 * Subscription billing period.
 * @see docs/api-reference/endpoints/subscription-products/overview.mdx
 */
export enum BillingPeriod {
  Weekly = "weekly",
  Monthly = "monthly",
  Quarterly = "quarterly",
  Yearly = "yearly",
}

/**
 * When a subscription plan change takes effect.
 *
 * Omit it and the platform derives the tier from the change direction: an upgrade
 * defaults to `Immediate`, a downgrade or same-price switch to `NextPeriod`. The
 * derived tier is not echoed back, so pass it explicitly when you need certainty.
 * @see docs/api-reference/endpoints/orders/create-checkout-session.mdx
 */
export enum ChangeTiming {
  Immediate = "immediate",
  NextPeriod = "next_period",
}

/**
 * Product version status.
 * @see docs/api-reference/endpoints/onetime-products/overview.mdx
 */
export enum ProductVersionStatus {
  Active = "active",
  Inactive = "inactive",
}

/**
 * Store entity status.
 * @see docs/api-reference/endpoints/stores/overview.mdx
 */
export enum EntityStatus {
  Active = "active",
  Inactive = "inactive",
  Suspended = "suspended",
}

/**
 * Store member role.
 * @see docs/api-reference/endpoints/stores/overview.mdx
 */
export enum StoreRole {
  Owner = "owner",
  Admin = "admin",
  Member = "member",
}

/**
 * One-time order status.
 * @see docs/api-reference/endpoints/orders/overview.mdx
 */
export enum OnetimeOrderStatus {
  Pending = "pending",
  Completed = "completed",
  Canceled = "canceled",
}

/**
 * Subscription order status.
 *
 * State machine:
 * - pending -> active, canceled, closed (PSP CLOSE from never-activated)
 * - active -> canceling, past_due, canceled, expired
 * - canceling -> active, canceled
 * - past_due -> active, canceling, canceled
 * - closed -> terminal (never-activated subscription closed by PSP)
 * - canceled -> terminal
 * - expired -> terminal
 *
 * @see docs/api-reference/endpoints/subscriptions/overview.mdx
 */
export enum SubscriptionOrderStatus {
  Pending = "pending",
  Active = "active",
  Canceling = "canceling",
  PastDue = "past_due",
  Closed = "closed",
  Canceled = "canceled",
  Expired = "expired",
}

/**
 * Payment status.
 * @see docs/api-reference/endpoints/orders/overview.mdx
 */
export enum PaymentStatus {
  Pending = "pending",
  Succeeded = "succeeded",
  Failed = "failed",
  Canceled = "canceled",
}

/**
 * Refund ticket status.
 * @see docs/api-reference/endpoints/refunds/overview.mdx
 */
export enum RefundTicketStatus {
  Pending = "pending",
  UnderReview = "under_review",
  Approved = "approved",
  Rejected = "rejected",
  Returned = "returned",
  Processing = "processing",
  Succeeded = "succeeded",
  Failed = "failed",
  Cancelled = "cancelled",
}

/**
 * Refund status.
 * @see docs/api-reference/endpoints/refunds/overview.mdx
 */
export enum RefundStatus {
  Succeeded = "succeeded",
  Failed = "failed",
}

/**
 * Media asset type.
 * @see docs/api-reference/endpoints/onetime-products/overview.mdx
 */
export enum MediaType {
  Image = "image",
  Video = "video",
}

/** Error layer identifier in the call stack. */
export enum ErrorLayer {
  Gateway = "gateway",
  User = "user",
  Store = "store",
  Product = "product",
  Order = "order",
  Ticket = "ticket",
  GraphQL = "graphql",
  Resource = "resource",
  /** SDK-specific layer for email delivery errors (not part of the service-side error layers). */
  Email = "email",
  /** SDK-side input validation (caught before network request). */
  Sdk = "sdk",
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

/**
 * Parameters for issuing a customer session token.
 *
 * Provide either `storeId` or `productId` (at least one required).
 * When `productId` is given without `storeId`, the server derives the store from the product.
 *
 * @see docs/api-reference/endpoints/auth/issue-session-token.mdx
 */
export interface IssueSessionTokenParams {
  /**
   * Customer identity — encoded into the JWT payload for merchant-side customer
   * identification. Accepts an email or any merchant-provided identifier string.
   * To pre-fill the checkout page's email field, use `buyerEmail` on
   * `checkout.authenticated.create`.
   */
  buyerIdentity: string;
  /** Store ID (optional when `productId` is provided) */
  storeId?: string;
  /** Product ID — used to derive the store when `storeId` is omitted */
  productId?: string;
}

/**
 * Issued session token response.
 *
 * @example
 * { token: "eyJhbGciOi...", expiresAt: "2026-03-10T09:00:00.000Z" }
 */
export interface SessionToken {
  /** JWT token string */
  token: string;
  /** Expiration time (ISO 8601 UTC) */
  expiresAt: string;
}

/**
 * Parameters for creating a customer portal link.
 *
 * Both fields must come from your own backend's authenticated session for the
 * signed-in customer — never from browser input. Whoever controls
 * `buyerIdentity` gets that customer's portal.
 *
 * The portal environment is not a parameter: it is the environment of the API
 * Key the client signs with (test key → test portal, prod key → prod portal).
 *
 * @example
 * { storeId: "STO_2D5F8G3H1K4M6N9P0Q2R4T", buyerIdentity: "user-123" }
 */
export interface CreateCustomerPortalLinkParams {
  /** Store ID (Short ID `STO_xxx`) whose portal the customer enters */
  storeId: string;
  /**
   * Customer identity in your system — the same value you pass as
   * `buyerIdentity` to `checkout.authenticated.create()`, so the portal shows
   * the orders placed under it.
   */
  buyerIdentity: string;
}

/**
 * Customer portal link — redirect the customer's browser to `portalUrl`.
 *
 * @example
 * {
 *   portalUrl: "https://pancake.waffo.ai/consumer/portal/store/STO_xxx#token=eyJhbGciOi...",
 *   expiresAt: "2026-03-10T09:15:00.000Z",
 * }
 */
export interface CustomerPortalLink {
  /**
   * Portal URL with the session token appended as a URL fragment (`#token=...`).
   * It is a bearer credential: issue it per request, redirect to it right away,
   * and do not log, cache or embed it in pages that are shared.
   */
  portalUrl: string;
  /** Session token expiration time (ISO 8601 UTC) — after it, issue a new link */
  expiresAt: string;
}

// ---------------------------------------------------------------------------
// Store — from waffo-pancake-store-service
// ---------------------------------------------------------------------------

/**
 * Webhook channel — HTTP for the standard RSA-signed envelope, the rest for
 * IM platform native payloads (Feishu / Discord / Telegram / Slack).
 */
export type WebhookChannel = "http" | "feishu" | "discord" | "telegram" | "slack";

/**
 * Configured webhook endpoint (one row of `store.store_webhooks`).
 *
 * @see docs/api-reference/endpoints/webhooks/overview.mdx
 */
export interface StoreWebhook {
  /** Webhook UUID (not Short ID) */
  id: string;
  /** Owning store Short ID (`STO_…`) */
  storeId: string;
  channel: WebhookChannel;
  /** Target webhook URL */
  url: string;
  /** Subscribed event types (use `WebhookEventType` enum or its string literal) */
  events: `${WebhookEventType}`[];
  /** Whether this webhook fires in test or prod environment */
  testMode: boolean;
  /** Channel-specific credential (e.g. Telegram chat_id) */
  secret: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Parameters for creating a webhook. */
export interface AddWebhookParams {
  /** Store Short ID (`STO_…`) */
  storeId: string;
  channel: WebhookChannel;
  /** Target webhook URL */
  url: string;
  /** Subscribed event types (use `WebhookEventType` enum or its string literal) */
  events: `${WebhookEventType}`[];
  /** Whether this webhook fires in test (true) or prod (false) */
  testMode: boolean;
  /** Channel-specific credential (e.g. Telegram chat_id) */
  secret?: string | null;
}

/** Parameters for updating a webhook. `channel` and `testMode` are immutable. */
export interface UpdateWebhookParams {
  /** Webhook UUID */
  id: string;
  /** Replace target URL (must remain on the same channel host) */
  url?: string;
  /** Replace subscribed event types (use `WebhookEventType` enum or its string literal) */
  events?: `${WebhookEventType}`[];
  /** Replace channel-specific credential */
  secret?: string | null;
}

/** Parameters for hard-deleting a webhook. */
export interface RemoveWebhookParams {
  /** Webhook UUID */
  id: string;
}

/**
 * Notification settings (all default to true).
 * @see docs/api-reference/endpoints/stores/overview.mdx
 */
export interface NotificationSettings {
  emailOrderConfirmation: boolean;
  emailSubscriptionConfirmation: boolean;
  emailSubscriptionCycled: boolean;
  emailSubscriptionCanceled: boolean;
  emailSubscriptionRevoked: boolean;
  emailSubscriptionPastDue: boolean;
  emailTrialStarted: boolean;
  /** Customer email sent before a paid trial ends — merchant-writable, per store */
  emailTrialEnding: boolean;
  /** Customer email sent before a renewal is charged — merchant-writable, per store */
  emailUpcomingCharge: boolean;
  /** One toggle for all three plan-change customer emails (scheduled / failed / applied) */
  emailSubscriptionPlanChanged: boolean;
  /** Customer email sent when a refund on their payment completes */
  emailRefundSucceeded: boolean;
  notifyNewOrders: boolean;
  notifyNewSubscriptions: boolean;
  notifySubscriptionCanceled: boolean;
  notifySubscriptionEnded: boolean;
  notifySubscriptionPastDue: boolean;
  notifySubscriptionRenewed: boolean;
  notifySubscriptionUncanceled: boolean;
  notifySubscriptionPlanChanged: boolean;
  notifyChargeback: boolean;
  /** Merchant notification sent when a refund on a payment completes */
  notifyRefundSucceeded: boolean;
}

/**
 * Merchant-writable subset of {@link NotificationSettings}.
 *
 * Every `notify*` toggle, plus the two customer reminders a merchant may switch off:
 * `emailUpcomingCharge` (renewal) and `emailTrialEnding` (trial ending). Switching
 * either off silences it for every buyer of that store — `emailUpcomingCharge` for
 * every billing period, yearly plans included, and `emailTrialEnding` for every paid
 * trial. Both are decided per store; there is no per-recipient form of them.
 *
 * Every other consumer-email toggle (`email*`) is managed by the PANCAKE
 * platform and **not** writable from this SDK; the `update-store` endpoint silently
 * drops them and names them in the response's `warnings`. Payout result
 * notifications are platform-managed and always delivered — they have no toggle
 * key. Use this type for any merchant-side update.
 *
 * Passing `notificationSettings: null` to `update-store` clears every key in this
 * type back to its default (on), both reminders included. Send a partial update
 * carrying only the keys you want to change to keep a reminder switched off.
 */
export type MerchantWritableNotificationSettings = Pick<
  NotificationSettings,
  | "notifyNewOrders"
  | "notifyNewSubscriptions"
  | "notifySubscriptionCanceled"
  | "notifySubscriptionEnded"
  | "notifySubscriptionPastDue"
  | "notifySubscriptionRenewed"
  | "notifySubscriptionUncanceled"
  | "notifySubscriptionPlanChanged"
  | "notifyChargeback"
  | "notifyRefundSucceeded"
  | "emailUpcomingCharge"
  | "emailTrialEnding"
>;

/**
 * Single-theme checkout page styling.
 * @see docs/api-reference/endpoints/stores/overview.mdx
 */
export interface CheckoutThemeSettings {
  /**
   * @deprecated Always `null`. The checkout page shows the store's top-level
   * {@link Store.logo}; set it via `client.stores.update({ logo })`. A non-null
   * value sent in `checkoutSettings` is ignored and the response carries a
   * `warnings` entry.
   */
  checkoutLogo: string | null;
  checkoutColorPrimary: string;
  checkoutColorBackground: string;
  checkoutColorCard: string;
  checkoutColorText: string;
  checkoutBorderRadius: string;
}

/**
 * Checkout page configuration (light and dark themes).
 * @see docs/api-reference/endpoints/stores/overview.mdx
 */
export interface CheckoutSettings {
  defaultDarkMode: boolean;
  light: CheckoutThemeSettings;
  dark: CheckoutThemeSettings;
}

/**
 * Store entity.
 * @see docs/api-reference/endpoints/stores/overview.mdx
 */
export interface Store {
  id: string;
  name: string;
  status: EntityStatus;
  /**
   * Store logo URL, shown on the checkout page. An http(s) URL; logos uploaded
   * as a base64 data URI are returned as a CDN URL such as
   * `https://media.waffo.ai/stores/{STO_xxx}/logo/{sha256}.{ext}`.
   */
  logo: string | null;
  supportEmail: string | null;
  website: string | null;
  slug: string | null;
  prodEnabled: boolean;
  notificationSettings: NotificationSettings | null;
  checkoutSettings: CheckoutSettings | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Parameters for creating a store. */
export interface CreateStoreParams {
  /** Store name (slug is auto-generated) */
  name: string;
}

/**
 * Parameters for updating a store.
 *
 * Settings objects support partial updates — omitted sub-fields keep their
 * existing values, `null` clears a field, and a concrete value sets it.
 * Pass the entire settings object as `null` to clear all fields in the group.
 *
 * `supportEmail` and `website` are not writable here. They are derived from
 * ownership verification and are set only by the flows that prove it: email
 * code binding and domain verification, or KYB approval. Read them back from
 * {@link Store}.
 *
 * **BREAKING (2026-05)**: the legacy `webhookSettings` field is removed.
 * Manage webhooks via `client.webhooks.add / update / remove`; query the
 * webhook list through GraphQL `Store.storeWebhooks`.
 */
export interface UpdateStoreParams {
  /** Store ID */
  id: string;
  /** Store display name */
  name?: string;
  /** Store status */
  status?: EntityStatus;
  /**
   * Store logo, shown on the checkout page. Accepts an http(s) URL (stored
   * as-is) or a base64 image data URI (`data:image/<type>;base64,...`, at most
   * 3 MB decoded; PNG, JPEG, WebP, GIF, SVG or ICO). A data URI is uploaded to
   * the Waffo Pancake CDN and the stored value becomes a CDN URL such as
   * `https://media.waffo.ai/stores/{STO_xxx}/logo/{sha256}.{ext}`. The logo is
   * always stored as a PNG with the longest edge capped at 512px and metadata
   * such as EXIF/GPS removed; an ICO without a PNG frame is kept as ICO. Set to
   * `null` to remove.
   */
  logo?: string | null;
  /**
   * Notification preferences (partial update — omitted fields keep existing values,
   * set to `null` to clear all merchant-writable keys back to their default of on)
   */
  notificationSettings?: Partial<MerchantWritableNotificationSettings> | null;
  /** Checkout page theme configuration (partial update — omitted fields keep existing values, set to `null` to clear all) */
  checkoutSettings?: Partial<CheckoutSettings> | null;
}

/** Parameters for deleting (soft-delete) a store. */
export interface DeleteStoreParams {
  /** Store ID */
  id: string;
}

// ---------------------------------------------------------------------------
// Store Merchant (coming soon — endpoints return 501)
// ---------------------------------------------------------------------------

/** Parameters for adding a merchant to a store. */
export interface AddMerchantParams {
  storeId: string;
  email: string;
  role: "admin" | "member";
}

/** Result of adding a merchant to a store. */
export interface AddMerchantResult {
  storeId: string;
  merchantId: string;
  email: string;
  role: string;
  status: string;
  addedAt: string;
}

/** Parameters for removing a merchant from a store. */
export interface RemoveMerchantParams {
  storeId: string;
  merchantId: string;
}

/** Result of removing a merchant from a store. */
export interface RemoveMerchantResult {
  message: string;
  removedAt: string;
}

/** Parameters for updating a merchant's role. */
export interface UpdateRoleParams {
  storeId: string;
  merchantId: string;
  role: "admin" | "member";
}

/** Result of updating a merchant's role. */
export interface UpdateRoleResult {
  storeId: string;
  merchantId: string;
  role: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Product — shared types from waffo-pancake-product-service
// ---------------------------------------------------------------------------

/**
 * Price for a single currency.
 *
 * Amounts are represented as display strings (e.g., "9.99" for USD, "1000" for JPY).
 * The server handles conversion to/from smallest currency units internally.
 *
 * @see docs/api-reference/endpoints/onetime-products/overview.mdx
 *
 * @example
 * // USD $9.99
 * { amount: "9.99", taxCategory: "saas" }
 *
 * @example
 * // JPY ¥1000
 * { amount: "1000", taxCategory: "software" }
 *
 * @example
 * // USD $9.99 with a $1.00 trial period (subscription products only)
 * { amount: "9.99", taxCategory: "saas", trialAmount: "1.00" }
 */
export interface PriceInfo {
  /** Price amount as display string (e.g., "9.99" for USD, "1000" for JPY) */
  amount: string;
  /** Tax category */
  taxCategory: TaxCategory;
  /** Trial period price as display string; requires `metadata.trialDays` and must be lower than `amount` */
  trialAmount?: string;
}

/**
 * Multi-currency prices (keyed by ISO 4217 currency code).
 *
 * @see docs/api-reference/endpoints/onetime-products/overview.mdx
 *
 * @example
 * {
 *   "USD": { amount: "9.99", taxCategory: "saas" },
 *   "EUR": { amount: "8.99", taxCategory: "saas" }
 * }
 */
export type Prices = Record<string, PriceInfo>;

/**
 * Media asset (image or video).
 * @see docs/api-reference/endpoints/onetime-products/overview.mdx
 */
export interface MediaItem {
  /** Media type */
  type: `${MediaType}`;
  /**
   * Asset URL. On create / update, accepts an http(s) URL (stored as-is) or a
   * base64 image data URI (`data:image/<type>;base64,...`, at most 3 MB
   * decoded); a data URI is uploaded to the Waffo Pancake CDN and replaced with
   * a URL such as `https://media.waffo.ai/stores/{STO_xxx}/product/{sha256}.{ext}`.
   */
  url: string;
  /** Alt text */
  alt?: string;
  /** Thumbnail URL. Accepts the same values as {@link MediaItem.url}. */
  thumbnail?: string;
}

// ---------------------------------------------------------------------------
// Onetime Product — from waffo-pancake-product-service
// ---------------------------------------------------------------------------

/**
 * One-time product detail (public API shape).
 * @see docs/api-reference/endpoints/onetime-products/overview.mdx
 */
export interface OnetimeProductDetail {
  id: string;
  storeId: string;
  name: string;
  description: string | null;
  prices: Prices;
  media: MediaItem[];
  successUrl: string | null;
  metadata: Record<string, unknown>;
  status: ProductVersionStatus;
  createdAt: string;
  updatedAt: string;
}

/**
 * Parameters for creating a one-time product.
 * @see docs/api-reference/endpoints/onetime-products/create-product.mdx
 */
export interface CreateOnetimeProductParams {
  storeId: string;
  name: string;
  prices: Prices;
  description?: string | null;
  media?: MediaItem[];
  successUrl?: string | null;
  metadata?: Record<string, unknown>;
}

/**
 * Parameters for updating a one-time product (creates a new version; skips if unchanged).
 * @see docs/api-reference/endpoints/onetime-products/update-product.mdx
 */
export interface UpdateOnetimeProductParams {
  id: string;
  name?: string;
  prices?: Prices;
  description?: string | null;
  media?: MediaItem[];
  successUrl?: string | null;
  metadata?: Record<string, unknown>;
}

/** Parameters for publishing a one-time product's test version to production. */
export interface PublishOnetimeProductParams {
  /** Product ID */
  id: string;
}

/**
 * Parameters for updating a one-time product's status.
 * @see docs/api-reference/endpoints/onetime-products/update-status.mdx
 */
export interface UpdateOnetimeStatusParams {
  id: string;
  status: ProductVersionStatus;
}

// ---------------------------------------------------------------------------
// Subscription Product — from waffo-pancake-product-service
// ---------------------------------------------------------------------------

/**
 * Subscription product detail (public API shape).
 * @see docs/api-reference/endpoints/subscription-products/overview.mdx
 */
export interface SubscriptionProductDetail {
  id: string;
  storeId: string;
  name: string;
  description: string | null;
  billingPeriod: BillingPeriod;
  prices: Prices;
  media: MediaItem[];
  successUrl: string | null;
  metadata: Record<string, unknown>;
  status: ProductVersionStatus;
  createdAt: string;
  updatedAt: string;
}

/**
 * Parameters for creating a subscription product.
 * @see docs/api-reference/endpoints/subscription-products/create-product.mdx
 */
export interface CreateSubscriptionProductParams {
  storeId: string;
  name: string;
  billingPeriod: BillingPeriod;
  prices: Prices;
  description?: string | null;
  media?: MediaItem[];
  successUrl?: string | null;
  metadata?: Record<string, unknown>;
}

/**
 * Parameters for updating a subscription product (creates a new version; skips if unchanged).
 * @see docs/api-reference/endpoints/subscription-products/update-product.mdx
 */
export interface UpdateSubscriptionProductParams {
  id: string;
  name?: string;
  billingPeriod?: BillingPeriod;
  prices?: Prices;
  description?: string | null;
  media?: MediaItem[];
  successUrl?: string | null;
  metadata?: Record<string, unknown>;
}

/** Parameters for publishing a subscription product's test version to production. */
export interface PublishSubscriptionProductParams {
  /** Product ID */
  id: string;
}

/**
 * Parameters for updating a subscription product's status.
 * @see docs/api-reference/endpoints/subscription-products/update-status.mdx
 */
export interface UpdateSubscriptionStatusParams {
  id: string;
  status: ProductVersionStatus;
}

// ---------------------------------------------------------------------------
// Subscription Product Group — from waffo-pancake-product-service
// ---------------------------------------------------------------------------

/**
 * Group rules as returned on a group entity. Every switch is always present —
 * the platform reports an unset switch as `false` rather than omitting it.
 * @see docs/api-reference/endpoints/subscription-products/overview.mdx
 */
export interface GroupRules {
  /** Whether trial period is shared across products in the group */
  sharedTrial: boolean;
  /**
   * Whether customers may switch plans within this group on their own from the
   * customer portal. A customer-credential plan-change link is rejected with 403
   * while this is off; merchant-issued links are unaffected.
   */
  selfServicePlanChange: boolean;
}

/**
 * Group rules as accepted on create / update. Every switch is optional and the
 * platform merges field by field: sending one switch leaves the other at its
 * stored value (unlike `productIds`, which is a full replacement). Switches left
 * out on create default to off.
 * @see docs/api-reference/endpoints/subscription-products/update-group.mdx
 */
export interface GroupRulesInput {
  /** Whether trial period is shared across products in the group */
  sharedTrial?: boolean;
  /** Whether customers may switch plans within this group on their own from the customer portal */
  selfServicePlanChange?: boolean;
}

/**
 * Subscription product group entity.
 * @see docs/api-reference/endpoints/subscription-products/overview.mdx
 */
export interface SubscriptionProductGroup {
  id: string;
  storeId: string;
  name: string;
  description: string | null;
  rules: GroupRules;
  productIds: string[];
  environment: Environment;
  createdAt: string;
  updatedAt: string;
}

/**
 * Parameters for creating a subscription product group.
 * @see docs/api-reference/endpoints/subscription-products/create-group.mdx
 */
export interface CreateSubscriptionProductGroupParams {
  storeId: string;
  name: string;
  description?: string;
  rules?: GroupRulesInput;
  productIds?: string[];
}

/**
 * Parameters for updating a subscription product group (`productIds` is a full
 * replacement, `rules` is merged field by field).
 * @see docs/api-reference/endpoints/subscription-products/update-group.mdx
 */
export interface UpdateSubscriptionProductGroupParams {
  /** Group ID (raw UUID, not a Short ID) */
  id: string;
  name?: string;
  description?: string;
  rules?: GroupRulesInput;
  productIds?: string[];
}

/** Parameters for hard-deleting a subscription product group. */
export interface DeleteSubscriptionProductGroupParams {
  /** Group ID (raw UUID, not a Short ID) */
  id: string;
}

/** Parameters for publishing a test-environment group to production (upsert). */
export interface PublishSubscriptionProductGroupParams {
  /** Group ID (raw UUID, not a Short ID) */
  id: string;
}

// ---------------------------------------------------------------------------
// Coupon & Promotion Code — from waffo-pancake-product-service
// ---------------------------------------------------------------------------

/**
 * Coupon status. Creation either succeeds (`Active`) or fails (`Failed`, the code is released);
 * `Inactive` is permanent (a deactivated coupon cannot be re-enabled).
 * @see docs/api-reference/endpoints/coupons/overview.mdx
 */
export enum CouponStatus {
  Active = "active",
  Inactive = "inactive",
  Failed = "failed",
}

/**
 * Promotion code status. `Inactive` is permanent; the code is released and can be reused.
 * @see docs/api-reference/endpoints/promotion-codes/overview.mdx
 */
export enum PromotionCodeStatus {
  Active = "active",
  Inactive = "inactive",
}

/**
 * How a coupon discounts an order.
 * @see docs/api-reference/endpoints/coupons/overview.mdx
 */
export enum CouponDiscountType {
  Percentage = "percentage",
  FixedAmount = "fixed_amount",
}

/**
 * How long a coupon applies to a subscription: `Once` discounts one billing period,
 * `Repeating` the number of periods in `durationInPeriods`, `Forever` every period until
 * the subscription ends. Only periods with a price above zero count: a free trial uses none
 * of them, and the discount starts with the first paid period; a paid trial is discounted
 * and counts as the first period. With any duration, renewals charged after the coupon's
 * `redeemBy` are charged the full price. One-time orders always use a coupon once.
 * @see docs/api-reference/endpoints/coupons/overview.mdx
 */
export enum CouponDuration {
  Once = "once",
  Repeating = "repeating",
  Forever = "forever",
}

/** Discount of a coupon: a percentage, or a fixed amount per currency (display format, e.g. `"5.00"`). */
export type CouponDiscount =
  | { type: CouponDiscountType.Percentage; percentOff: number }
  | { type: CouponDiscountType.FixedAmount; amountOff: Record<string, string> };

/**
 * Redemption restrictions of a promotion code, enforced by Pancake together with its coupon's `redeemBy` and
 * `maxRedemptions` (the only limits a coupon has).
 */
export interface PromotionCodeRestrictions {
  /** Only these buyer emails (case-insensitive). Empty means anyone. */
  customerEmails?: string[];
  /** Lifetime uses of this code per buyer. `null` means unlimited. */
  perCustomerLimit?: number | null;
  /** Redemption limit of this code; must not exceed the coupon's `maxRedemptions`. */
  maxRedemptions?: number | null;
  /** Expiry (ISO 8601); must not be later than the coupon's `redeemBy`. Defaults to the coupon's `redeemBy`. */
  expiresAt?: string | null;
  /** Minimum pre-discount, pre-tax amount per currency (display format). Currencies not listed have no minimum. */
  minimumAmount?: Record<string, string> | null;
}

/**
 * Coupon detail. Buyers redeem a coupon with its own `code` or one of its promotion codes; a coupon applied by
 * `couponId` needs no code. Its only redemption limits are `redeemBy` and `maxRedemptions`.
 * @see docs/api-reference/endpoints/coupons/overview.mdx
 */
export interface CouponDetail {
  id: string;
  storeId: string;
  name: string;
  /** The coupon's own code (uppercase), usable by buyers at checkout. */
  code: string;
  status: CouponStatus;
  discountType: CouponDiscountType;
  percentOff: number | null;
  amountOff: Record<string, string> | null;
  duration: CouponDuration;
  durationInPeriods: number | null;
  productIds: string[];
  maxRedemptions: number | null;
  redeemBy: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Coupon detail returned by `coupons.create()`, with the promotion codes created in the same request.
 * @see docs/api-reference/endpoints/coupons/create-coupon.mdx
 */
export interface CreatedCouponDetail extends CouponDetail {
  /** Promotion codes created with the coupon, in request order. Empty when none were requested; never includes `code`. */
  promotionCodes: PromotionCodeDetail[];
}

/** A promotion code created together with its coupon. A random 10-character code is generated when `code` is omitted. */
export interface CreateCouponPromotionCodeParams {
  /**
   * 3–32 letters, digits or `-`; case-insensitive (stored uppercase). Unique among active codes of the store and within
   * the request, including the coupon's `code`.
   */
  code?: string;
  /** Same restrictions as `promotionCodes.create()`; `maxRedemptions` and `expiresAt` must stay within the coupon's limits. */
  restrictions?: PromotionCodeRestrictions;
}

/**
 * Parameters for creating a coupon. A coupon only limits redemptions by `redeemBy` and `maxRedemptions`; buyer
 * restrictions (emails, per-buyer limit, minimum amount) go on `promotionCodes`.
 * @see docs/api-reference/endpoints/coupons/create-coupon.mdx
 */
export interface CreateCouponParams {
  storeId: string;
  /** Internal name (≤ 64 characters), not visible to buyers. */
  name: string;
  /**
   * The coupon's own code buyers can type: 3–32 letters, digits or `-`; case-insensitive (stored uppercase). Unique
   * among active codes of the store. A random 10-character code is generated when omitted.
   */
  code?: string;
  discount: CouponDiscount;
  /** Defaults to `Once`. */
  duration?: CouponDuration;
  /** Required when `duration` is `Repeating`. */
  durationInPeriods?: number | null;
  /** Restricted products (`PROD_xxx`). Empty means the whole store. */
  productIds?: string[];
  /** Total redemption limit across the coupon's code and all its promotion codes. `null` means unlimited. */
  maxRedemptions?: number | null;
  /** Expiry (ISO 8601). Discounts already attached to subscriptions also end at this time. */
  redeemBy?: string | null;
  /** Promotion codes to create in the same request (0–20). They become usable when the coupon is created. */
  promotionCodes?: CreateCouponPromotionCodeParams[];
}

/** Parameters for renaming a coupon. The name is the only field that can change. */
export interface UpdateCouponParams {
  id: string;
  name: string;
}

/** Parameters for deactivating a coupon (permanent). */
export interface DeactivateCouponParams {
  id: string;
}

/**
 * Promotion code detail.
 * @see docs/api-reference/endpoints/promotion-codes/overview.mdx
 */
export interface PromotionCodeDetail {
  id: string;
  couponId: string;
  code: string;
  status: PromotionCodeStatus;
  restrictions: Required<PromotionCodeRestrictions>;
  batchId: string | null;
  createdAt: string;
}

/** Parameters for creating one promotion code. A random code is generated when `code` is omitted. */
export interface CreatePromotionCodeParams {
  couponId: string;
  code?: string;
  restrictions?: PromotionCodeRestrictions;
}

/**
 * Parameters for generating promotion codes in bulk (1–500, synchronous).
 * Always retry with the same idempotency key; a retry without it generates another batch.
 */
export interface GeneratePromotionCodesParams {
  couponId: string;
  count: number;
  /** Code prefix, 1–12 letters, digits or `-`. */
  prefix?: string;
  /** Length of the random part, 8–16. Defaults to 10. */
  length?: number;
  restrictions?: PromotionCodeRestrictions;
}

/** Parameters for deactivating a promotion code (permanent). Deactivating it never deactivates the coupon. */
export interface DeactivatePromotionCodeParams {
  id: string;
}

// ---------------------------------------------------------------------------
// Invoice — from waffo-pancake-order-service
// ---------------------------------------------------------------------------

/** Parameters for getting the invoice of a payment. */
export interface CreateInvoiceDownloadLinkParams {
  /** Payment ID (`PAY_xxx`); the payment must have succeeded */
  paymentId: string;
}

/** Billing details currently shown on an invoice. An item that is not filled in is `null`. */
export interface InvoiceBillingDetail {
  /** Customer name */
  name: string | null;
  /** Company name */
  businessName: string | null;
  /** Tax ID / VAT number */
  taxId: string | null;
  /** Country code (ISO 3166-1 alpha-2) */
  country: string | null;
  /** City */
  city: string | null;
  /** State / province */
  state: string | null;
  /** Postal / ZIP code */
  postcode: string | null;
}

/** Invoice of a payment, with a temporary PDF download link. */
export interface CreateInvoiceDownloadLinkResult {
  /** Payment ID */
  paymentId: string;
  /** Invoice number (e.g. "INV-202612-7N2KQ"); it does not change when the billing details do */
  invoiceNumber: string;
  /** Temporary PDF link. Anyone who has it can download the file until `expiresAt` */
  downloadUrl: string;
  /** When `downloadUrl` expires (ISO 8601 UTC), 1 hour after the call */
  expiresAt: string;
  /** Invoice page link; does not expire. Anyone who has it can view the invoice and edit its billing details */
  invoiceUrl: string;
  /** Current billing details, as rendered in the PDF */
  billingDetail: InvoiceBillingDetail;
  /** When the billing details were last changed after payment (ISO 8601 UTC); `null` when they never were */
  revisedAt: string | null;
  /** Customer email address */
  buyerEmail: string;
}

// ---------------------------------------------------------------------------
// Order — from waffo-pancake-order-service
// ---------------------------------------------------------------------------

/** Parameters for canceling a subscription order. */
export interface CancelSubscriptionParams {
  /** Order ID */
  orderId: string;
}

/**
 * Result of canceling a subscription order.
 * @see docs/api-reference/endpoints/subscriptions/cancel-subscription.mdx
 */
export interface CancelSubscriptionResult {
  orderId: string;
  /** Status after cancellation (`"canceled"` or `"canceling"`) */
  status: `${SubscriptionOrderStatus}`;
}

/**
 * Customer billing details for checkout.
 * @see docs/api-reference/endpoints/orders/overview.mdx
 */
export interface BillingDetail {
  /** Country code (ISO 3166-1 alpha-2) */
  country: string;
  /** Whether this is a business purchase */
  isBusiness: boolean;
  /** Postal / ZIP code (required for US, at least one of postcode/state for CA) */
  postcode?: string;
  /** State / province code (at least one of state/postcode for CA) */
  state?: string;
  /** Business name (recommended for invoicing, does not affect tax calculation) */
  businessName?: string;
  /** Tax ID / VAT number (EU businesses: triggers reverse charge 0% when provided) */
  taxId?: string;
}

/**
 * Supported checkout cashier languages (IETF BCP 47 tags).
 *
 * The default language of the hosted checkout page. Pass one of these values as
 * {@link CreateCheckoutSessionParams.language}; the customer can still switch language
 * on the checkout page. Language×currency mismatches are rejected by the payment provider.
 */
export type CashierLanguage =
  | "en"
  | "pt-BR"
  | "es-MX"
  | "id-ID"
  | "vi-VN"
  | "ru-RU"
  | "en-KE"
  | "es-PE"
  | "es-CO"
  | "es-CL"
  | "zh-Hant-TW"
  | "zh-Hant-HK"
  | "th-TH"
  | "ja-JP"
  | "en-NG"
  | "ko-KR"
  | "en-HK"
  | "zh-Hans-HK"
  | "pl-PL"
  | "tr-TR"
  | "zh-Hans"
  | "ms-MY";

/**
 * Payment methods that can be offered on the hosted checkout page.
 *
 * Availability depends on the product type × currency pair. One-time: `USD` supports all four;
 * `EUR` / `GBP` / `HKD` / `JPY` support `card` / `applepay` / `googlepay`; `CNY` supports `wechat`.
 * Subscription: `USD` / `EUR` / `GBP` / `HKD` / `JPY` support `card` / `applepay` / `googlepay`.
 * Currencies outside this matrix cannot be charged at all — checkout session creation is rejected with a 400.
 */
export type PaymentMethod = "card" | "applepay" | "googlepay" | "wechat" | (string & {});

/**
 * Session-level price override, accepted with API Key authentication only.
 * For subscription products it replaces the regular period price; the trial price comes from the locked product version.
 * @see docs/api-reference/endpoints/orders/create-checkout-session.mdx
 */
export interface PriceSnapshot {
  /** Price amount as display string (e.g., "9.99" for USD, "1000" for JPY) */
  amount: string;
  /** Tax category */
  taxCategory: TaxCategory;
}

/**
 * Parameters for creating a checkout session.
 * @see docs/api-reference/endpoints/orders/create-checkout-session.mdx
 */
export interface CreateCheckoutSessionParams {
  /** Product ID */
  productId: string;
  /** Currency code (ISO 4217) */
  currency: string;
  /** Optional price snapshot override (reads from DB if omitted) */
  priceSnapshot?: PriceSnapshot;
  /** Trial toggle override (subscription only) */
  withTrial?: boolean;
  /** Pre-filled customer email */
  buyerEmail?: string;
  /**
   * Whether the customer can no longer change the pre-filled `buyerEmail` on the checkout page.
   * Defaults to `true` when `buyerEmail` is set; pass `false` to keep it editable.
   */
  lockBuyerEmail?: boolean;
  /**
   * Pre-filled billing details. Passing this couples the cashier to the order's billing country: it then offers
   * only that country's payment market and the customer cannot switch. The country that applies is the one on the
   * finished order, not the one you sent; a country outside the payment markets we cover applies no restriction.
   * Omit to leave the cashier unrestricted.
   */
  billingDetail?: BillingDetail;
  /** Redirect URL after successful payment */
  successUrl?: string;
  /** Session expiration in seconds (default: 24 hours; recommended range 60 to 604800 (7 days)) */
  expiresInSeconds?: number;
  /** Dark mode override (true=dark, false=light, omit=use store default) */
  darkMode?: boolean;
  /** Custom metadata */
  metadata?: Record<string, string>;
  /** Order-side business identifier (max 128 chars); inherited by orders, payments, refunds */
  orderMerchantExternalId?: string;
  /**
   * Default language of the hosted checkout page ({@link CashierLanguage}, IETF BCP 47).
   * The customer can switch language on the checkout page. Omit to let the provider infer.
   */
  language?: CashierLanguage;
  /**
   * Whitelist — offer only these payment methods ({@link PaymentMethod}).
   * Every value must be supported by the product type × currency pair, otherwise the request is rejected.
   * Mutually exclusive with {@link CreateCheckoutSessionParams.excludePaymentMethods}.
   * Omit both to offer every method the currency supports.
   */
  includePaymentMethods?: PaymentMethod[];
  /**
   * Blacklist — offer every method the currency supports except these ({@link PaymentMethod}).
   * Values the currency does not offer are ignored, so one blacklist can be reused across currencies.
   * Mutually exclusive with {@link CreateCheckoutSessionParams.includePaymentMethods}.
   */
  excludePaymentMethods?: PaymentMethod[];
  /**
   * Coupon to apply to this session (Short ID, `CPN_xxx` — the Pancake coupon ID, not
   * the payment provider's). The discount is locked: the customer sees it applied but
   * cannot change or remove it, and no code entry field is shown. The customer sees the
   * discount but not a code, even when the coupon has its own code — to show a code,
   * prefill it with {@link CreateCheckoutSessionParams.promotionCode} instead. Works for one-time
   * products and new subscriptions (plan changes take one through
   * {@link CreatePlanChangeSessionParams.couponId}). On a subscription the coupon's
   * {@link CouponDuration} decides how many billing periods are discounted.
   * The platform rejects a coupon from another store or environment, one that is not
   * `active` or expires within 60 seconds, one not covering the product, and a fixed
   * amount coupon with no amount for {@link CreateCheckoutSessionParams.currency}, with
   * a 409. Rules tied to the customer are checked when the order is placed.
   *
   * Mutually exclusive with {@link CreateCheckoutSessionParams.promotionCode} and
   * {@link CreateCheckoutSessionParams.allowPromotionCodes}.
   */
  couponId?: string;
  /**
   * Promotion code to prefill on the checkout page (the code string the customer would
   * type, case-insensitive). Merchant credentials only. The customer sees the code, also
   * when it is the coupon's own code. Whether the customer can change
   * it is decided by {@link CreateCheckoutSessionParams.allowPromotionCodes}: with
   * `allowPromotionCodes: true` the customer can replace it with another code or remove
   * it; without it (or with `false`) the code is locked.
   * The platform looks the code up among currently usable promotion codes and rejects one
   * that cannot be used in this store, environment, product or currency with a 409 whose
   * message names the reason. Rules tied to the customer are checked when the order is
   * placed.
   *
   * Mutually exclusive with {@link CreateCheckoutSessionParams.couponId}.
   */
  promotionCode?: string;
  /**
   * Show a code entry field on the checkout page, where the customer can enter a coupon
   * code or promotion code (default `false` for sessions created with the API Key).
   * Together with {@link CreateCheckoutSessionParams.promotionCode}, `true` lets the
   * customer change or remove the prefilled code.
   *
   * Mutually exclusive with {@link CreateCheckoutSessionParams.couponId}.
   */
  allowPromotionCodes?: boolean;
}

/** Result of creating a checkout session. */
export interface CheckoutSessionResult {
  /** Session ID */
  sessionId: string;
  /** URL to redirect the customer to */
  checkoutUrl: string;
  /** Session expiration time (ISO 8601 UTC) */
  expiresAt: string;
  /**
   * Which checkout the session opens: `"v2"` is the one-page checkout (stored session; can be closed with
   * `checkout.expireSession`), `"v1"` the legacy checkout. Plan-change sessions are always `"v1"`.
   * Absent from responses of platform versions before the one-page checkout — treat a missing value as `"v1"`.
   */
  checkoutVersion?: "v1" | "v2";
}

/** Parameters for closing (expiring) a one-page checkout session. */
export interface ExpireCheckoutSessionParams {
  /**
   * Checkout session ID (`cs_` + lowercase UUID, not a Short ID) — the `sessionId` returned
   * when a one-page checkout session (`checkoutVersion` `v2`) was created.
   */
  checkoutSessionId: string;
}

/** Result of closing (expiring) a one-page checkout session. */
export interface ExpireCheckoutSessionResult {
  /** Checkout session ID, same value as the request */
  checkoutSessionId: string;
  /** Always `"expired"`, also when the session had already expired */
  status: "expired";
}

/**
 * Parameters for creating a plan-change checkout session.
 *
 * Plan change is the same `create-session` endpoint in a different mode, and
 * `originOrderId` is what switches it — which is why this type carries it as a
 * required field instead of an optional one on {@link CreateCheckoutSessionParams}.
 * The returned `checkoutUrl` points at the change confirmation page
 * (`…/store/{slug}/change/{sessionId}`), where the customer confirms the change.
 *
 * `buyerEmail` and `billingDetail` are deliberately absent: in plan change mode
 * the customer email, billing details, and tax all come from the origin
 * subscription, and anything sent here would be ignored.
 * @see docs/api-reference/endpoints/orders/create-checkout-session.mdx
 */
export interface CreatePlanChangeSessionParams {
  /**
   * Order ID of the subscription being changed (Short ID, `ORD_xxx`). Required —
   * its presence is what puts the request into plan change mode.
   */
  originOrderId: string;
  /** Target plan's product ID — must be a subscription product other than the current one */
  productId: string;
  /** Currency code (ISO 4217) */
  currency: string;
  /**
   * When the new plan takes effect ({@link ChangeTiming}). Omit to let the platform
   * derive it from the change direction; the derived tier is not echoed back.
   */
  changeTiming?: ChangeTiming;
  /**
   * What to actually charge for this change, as a display string, tax inclusive
   * (e.g. `"12.00"`) — the "charge this much" form.
   *
   * Mutually exclusive with {@link CreatePlanChangeSessionParams.changeCreditAmount}:
   * the same number means the opposite thing under each, so sending both is rejected
   * with a 400 rather than one being picked. Merchant credentials only — sent with
   * any other credential it is silently dropped by the platform, the same way
   * `priceSnapshot` is on a new purchase.
   */
  changeAmount?: string;
  /**
   * How much to credit against this change, as a display string, tax inclusive
   * (e.g. `"8.00"`) — the "discount this much" form, same unit and tax basis as
   * {@link CreatePlanChangeSessionParams.changeAmount}.
   *
   * Mutually exclusive with `changeAmount` (sending both is a 400) and merchant
   * credentials only — silently dropped with any other credential.
   */
  changeCreditAmount?: string;
  /**
   * Trial toggle override for the target plan. Three-state and identical to a new
   * purchase: `true` grants one, `false` withholds one, omitting it follows the
   * product group's rule. Merchant credentials only — silently dropped otherwise.
   */
  withTrial?: boolean;
  /** Price override for the target plan (reads from the locked product version if omitted) */
  priceSnapshot?: PriceSnapshot;
  /** Redirect URL after the change is confirmed and paid */
  successUrl?: string;
  /** Session expiration in seconds (default: 24 hours; recommended range 60 to 604800 (7 days)) */
  expiresInSeconds?: number;
  /** Dark mode override (true=dark, false=light, omit=use store default) */
  darkMode?: boolean;
  /** Custom metadata */
  metadata?: Record<string, string>;
  /** Order-side business identifier (max 128 chars); inherited by orders, payments, refunds */
  orderMerchantExternalId?: string;
  /**
   * Default language of the confirmation page ({@link CashierLanguage}, IETF BCP 47).
   * The customer can switch language on the page.
   */
  language?: CashierLanguage;
  /**
   * Whitelist — offer only these payment methods ({@link PaymentMethod}).
   * Mutually exclusive with {@link CreatePlanChangeSessionParams.excludePaymentMethods}.
   */
  includePaymentMethods?: PaymentMethod[];
  /**
   * Blacklist — offer every method the currency supports except these ({@link PaymentMethod}).
   * Mutually exclusive with {@link CreatePlanChangeSessionParams.includePaymentMethods}.
   */
  excludePaymentMethods?: PaymentMethod[];
  /**
   * Coupon to apply to the new plan (Short ID, `CPN_xxx`). Locked: the customer cannot
   * change or remove it, and no code entry field is shown; they see the discount but not
   * a code. It replaces the subscription's
   * current discount — the remaining periods of that discount are dropped and the new
   * coupon's {@link CouponDuration} counts from the new subscription's first charge above
   * zero. The platform checks it against the target plan's product, with the same 409
   * reasons as {@link CreateCheckoutSessionParams.couponId}.
   *
   * Without a coupon or promotion code, the current discount carries over to the new plan
   * with the periods already used, unless it has no periods left, its coupon's `redeemBy`
   * is within 60 seconds, or the coupon is deactivated — then the new plan is charged the
   * full price. See https://docs.waffo.ai/guides/discounts#plan-changes.
   *
   * Mutually exclusive with {@link CreatePlanChangeSessionParams.promotionCode} and
   * {@link CreatePlanChangeSessionParams.allowPromotionCodes}.
   */
  couponId?: string;
  /**
   * Promotion code to prefill on the confirmation page (the code string, case-insensitive).
   * Merchant credentials only. Like {@link CreatePlanChangeSessionParams.couponId} it
   * replaces the subscription's current discount. With
   * {@link CreatePlanChangeSessionParams.allowPromotionCodes} `true` the customer can
   * replace it with another code or remove it; otherwise it is locked. Rejected with a 409
   * when it cannot be used for the target plan.
   *
   * Mutually exclusive with {@link CreatePlanChangeSessionParams.couponId}.
   */
  promotionCode?: string;
  /**
   * Show a code entry field on the confirmation page, where the customer can enter a
   * coupon code or promotion code for the new plan (default `false` for sessions created
   * with the API Key). Together with {@link CreatePlanChangeSessionParams.promotionCode},
   * `true` lets the customer change or remove the prefilled code.
   *
   * Mutually exclusive with {@link CreatePlanChangeSessionParams.couponId}.
   */
  allowPromotionCodes?: boolean;
}

// ---------------------------------------------------------------------------
// Customer self-service
// ---------------------------------------------------------------------------

/** Parameters for canceling a one-time order (customer-side). */
export interface CancelOnetimeOrderParams {
  /** Order ID */
  orderId: string;
}

/** Result of canceling a one-time order. */
export interface CancelOnetimeOrderResult {
  /** Order ID */
  orderId: string;
  /** Resulting status (`"canceled"`) */
  status: string;
}

/** Parameters for reactivating a subscription (customer-side). */
export interface ReactivateSubscriptionParams {
  /** Subscription order ID */
  orderId: string;
}

/** Result of reactivating a subscription. */
export interface ReactivateSubscriptionResult {
  /** Order ID */
  orderId: string;
  /** Resulting status (`"active"`) */
  status: string;
}

/** Requested refund amount. */
export interface RequestedAmount {
  /** Refund amount in display format (e.g., `"29.00"`) */
  amount: string;
  /** Currency code (ISO 4217) */
  currency: string;
}

/**
 * Per-version data for a refund ticket. Each ticket can be submitted/resubmitted
 * multiple times; this is the shape of a single submission.
 */
export interface RefundTicketVersionData {
  /** Refund reason supplied by the customer */
  reason: string;
  /** Requested refund amount; `null` if the version has no amount recorded */
  requestedAmount: RequestedAmount | null;
}

/** Parameters for creating a refund ticket (customer-side). */
export interface CreateRefundTicketParams {
  /** Payment ID to refund */
  paymentId: string;
  /** Reason for the refund request */
  reason: string;
  /** Requested refund amount */
  requestedAmount: RequestedAmount;
  /** Custom metadata */
  metadata?: Record<string, unknown>;
  /** Refund-ticket business-side identifier (max 128 chars); inherited by the executed refund on PSP success */
  refundTicketMerchantExternalId?: string;
}

/** Parameters for resubmitting a rejected refund ticket (customer-side). */
export interface ResubmitRefundTicketParams {
  /** Existing ticket ID */
  ticketId: string;
  /** Payment ID */
  paymentId: string;
  /** Updated reason */
  reason: string;
  /** Updated requested amount */
  requestedAmount: RequestedAmount;
}

/** Refund ticket entity returned from create/resubmit operations. */
export interface RefundTicket {
  /** Ticket ID */
  id: string;
  /** Ticket type (e.g., `"refund"`) */
  type: string;
  /** Ticket status (e.g., `"pending"`, `"approved"`, `"rejected"`) */
  status: string;
  /** Associated payment ID */
  subjectId: string;
  /** Submitter identifier (email or merchant ID) */
  submitterId: string;
  /** Submitter type (e.g., `"customer"`, `"merchant"`) */
  submitterType: string;
  /** Current version ID */
  currentVersionId: string | null;
  /** Reviewer ID (null if not yet reviewed) */
  reviewerId: string | null;
  /** Review timestamp (ISO 8601, null if not yet reviewed) */
  reviewedAt: string | null;
  /** Reviewer's note */
  reviewNote: string | null;
  /** Rejection reason (null if approved or pending) */
  rejectReason: string | null;
  /** Execution timestamp (ISO 8601, null if not yet executed) */
  executedAt: string | null;
  /** Custom metadata */
  metadata: Record<string, unknown>;
  /** Refund-ticket business-side identifier (max 128 chars, immutable across resubmits) */
  refundTicketMerchantExternalId: string | null;
  /** Current version number */
  versionNumber: number | null;
  /** Current (latest) version data */
  versionData: RefundTicketVersionData | null;
  /** Creation timestamp (ISO 8601) */
  createdAt: string;
  /** Last update timestamp (ISO 8601) */
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Checkout — convenience wrappers
// ---------------------------------------------------------------------------

/**
 * Parameters for anonymous checkout.
 *
 * The customer reaches the checkout page without a session token. Merchants may still
 * pre-fill `buyerEmail` and `billingDetail`; omitting them leaves the form blank.
 *
 * Accepts every field of {@link CreateCheckoutSessionParams} — this wrapper simply
 * forwards the params unchanged to `/v1/actions/checkout/create-session`.
 *
 * @example
 * const result = await client.checkout.anonymous.create({
 *   productId: "PROD_xxx",
 *   currency: "USD",
 * });
 * // Redirect to result.checkoutUrl
 */
export type AnonymousCheckoutParams = CreateCheckoutSessionParams;

/**
 * Parameters for authenticated checkout.
 *
 * Merges the checkout-session fields ({@link CreateCheckoutSessionParams}) with the
 * extra `buyerIdentity` required by `issue-session-token`. The wrapper splits the
 * input: `buyerIdentity` goes to the token call; everything else (including
 * `buyerEmail`) goes to the create-session call. The two fields are independent.
 *
 * @example
 * const result = await client.checkout.authenticated.create({
 *   productId: "PROD_xxx",
 *   currency: "USD",
 *   buyerIdentity: "user-123",            // merchant-side customer id (goes into JWT)
 *   buyerEmail: "customer@example.com",   // pre-filled on the checkout page
 * });
 * // Redirect to result.checkoutUrl (includes #token=...)
 */
export interface AuthenticatedCheckoutParams extends CreateCheckoutSessionParams {
  /**
   * Customer identity — sent to `issue-session-token` and encoded into the JWT
   * payload for merchant-side customer identification. Accepts an email or any
   * merchant-provided identifier string. Use `buyerEmail` to pre-fill the
   * checkout page's email input.
   */
  buyerIdentity: string;
}

/**
 * Parameters for a customer-initiated plan change.
 *
 * Same endpoint as {@link CreatePlanChangeSessionParams}, reached with a customer
 * session token instead of the merchant API Key. The credential is what narrows
 * the field set: a customer-session request carries no merchant id, so the platform
 * treats every API-Key-only field as absent and **silently drops** it — no error
 * says so. Those fields are therefore left off this type rather than accepted and
 * ignored: `changeAmount`, `changeCreditAmount`, `withTrial`, `priceSnapshot`,
 * `expiresInSeconds`, `metadata`, `orderMerchantExternalId`, `includePaymentMethods`
 * and `excludePaymentMethods`. `buyerEmail` and `billingDetail` are absent for the
 * same reason they are on the merchant type — plan change mode takes both from the
 * origin subscription.
 *
 * The platform also applies three checks it does not apply to merchant-issued links
 * (see `customer.createPlanChangeSession()` for what each rejection looks like).
 * @see docs/api-reference/endpoints/orders/create-checkout-session.mdx
 */
export interface CustomerPlanChangeParams {
  /** Order ID of the customer's own subscription being changed (`ORD_xxx`) */
  originOrderId: string;
  /** Target plan's product ID — must sit in the same product group as the current plan */
  productId: string;
  /** Currency code (ISO 4217); must match the origin subscription */
  currency: string;
  /**
   * When the new plan takes effect ({@link ChangeTiming}). Omit to let the platform
   * derive it from the change direction.
   */
  changeTiming?: ChangeTiming;
  /** Redirect URL after the change is confirmed and paid */
  successUrl?: string;
  /** Dark mode override (true=dark, false=light, omit=use store default) */
  darkMode?: boolean;
  /** Default language of the confirmation page ({@link CashierLanguage}, IETF BCP 47) */
  language?: CashierLanguage;
}

/**
 * Parameters for an authenticated plan-change link.
 *
 * Same split as {@link AuthenticatedCheckoutParams}: `buyerIdentity` goes to
 * `issue-session-token`, every other field goes to `create-session`. The issued
 * token is appended to the confirmation page URL so the customer arrives signed in.
 *
 * @example
 * const result = await client.checkout.authenticated.createPlanChange({
 *   originOrderId: "ORD_xxx",
 *   productId: "PROD_target",
 *   currency: "USD",
 *   buyerIdentity: "user-123",
 * });
 * // Redirect to result.checkoutUrl (includes #token=...)
 */
export interface AuthenticatedPlanChangeParams extends CreatePlanChangeSessionParams {
  /**
   * Customer identity — sent to `issue-session-token` and encoded into the JWT
   * payload for merchant-side customer identification. Accepts an email or any
   * merchant-provided identifier string.
   */
  buyerIdentity: string;
}

/**
 * Result of an authenticated checkout creation.
 *
 * Extends the base session result with the issued token details.
 */
export interface AuthenticatedCheckoutResult {
  /** Session ID */
  sessionId: string;
  /** Checkout URL with session token appended as URL fragment (`#token=...`) */
  checkoutUrl: string;
  /** Session expiration time (ISO 8601 UTC) */
  expiresAt: string;
  /** Issued JWT token */
  token: string;
  /** Token expiration time (ISO 8601 UTC) */
  tokenExpiresAt: string;
  /**
   * Which checkout the session opens: `"v2"` is the one-page checkout (stored session; can be closed with
   * `checkout.expireSession`), `"v1"` the legacy checkout. Plan-change sessions are always `"v1"`.
   * Absent from responses of platform versions before the one-page checkout — treat a missing value as `"v1"`.
   */
  checkoutVersion?: "v1" | "v2";
}

// ---------------------------------------------------------------------------
// GraphQL
// ---------------------------------------------------------------------------

/** Parameters for a GraphQL query. */
export interface GraphQLParams {
  /** GraphQL query string */
  query: string;
  /** Query variables */
  variables?: Record<string, unknown>;
}

/**
 * GraphQL response envelope. Same shape as {@link Envelope}, but `errors` entries
 * may additionally carry `locations` and `path` (graphql-js fields). The `layer`
 * field is optional on GraphQL because resolver errors don't carry one.
 */
export interface GraphQLResponse<T = Record<string, unknown>> {
  data: T | null;
  errors?: Array<{
    message: string;
    locations?: Array<{ line: number; column: number }>;
    path?: string[];
    aiHint?: string;
    /** Service stage that produced the error ("graphql", "gateway"). Resolver errors omit it. */
    layer?: string;
    /**
     * Machine-readable error class. `code: "BAD_USER_INPUT"` marks an invalid argument (malformed ID,
     * date, pagination or filter operator) rejected before the query runs; fix the input instead of
     * retrying. When every error is `BAD_USER_INPUT` and no root field returned data, the HTTP status is 400.
     */
    extensions?: { code?: string };
  }>;
  warnings?: Notice[];
}

// ---------------------------------------------------------------------------
// Webhook
// ---------------------------------------------------------------------------

/**
 * Webhook event types.
 * @see docs/api-reference/webhooks.mdx
 */
export enum WebhookEventType {
  /** One-time order first payment succeeded */
  OrderCompleted = "order.completed",
  /** Subscription first payment succeeded (newly activated) */
  SubscriptionActivated = "subscription.activated",
  /** Subscription payment succeeded — a pure payment event, carries no subscription period or status */
  SubscriptionPaymentSucceeded = "subscription.payment_succeeded",
  /** Current billing period rolled forward (renewal) */
  SubscriptionRenewed = "subscription.renewed",
  /** Subscription recovered from past due (a retried charge succeeded) */
  SubscriptionRecovered = "subscription.recovered",
  /** Plan change took effect (upgrade/downgrade) */
  SubscriptionPlanChanged = "subscription.plan_changed",
  /** Plan change confirmed, takes effect next billing period */
  SubscriptionPlanChangeScheduled = "subscription.plan_change_scheduled",
  /** Plan change did not complete, the current plan stays in effect */
  SubscriptionPlanChangeFailed = "subscription.plan_change_failed",
  /** Customer initiated cancellation (expires at end of current period) */
  SubscriptionCanceling = "subscription.canceling",
  /** Customer withdrew cancellation (subscription restored) */
  SubscriptionUncanceled = "subscription.uncanceled",
  /** Subscription fully terminated */
  SubscriptionCanceled = "subscription.canceled",
  /** Renewal payment failed (past due) */
  SubscriptionPastDue = "subscription.past_due",
  /** Refund succeeded */
  RefundSucceeded = "refund.succeeded",
  /** Refund failed */
  RefundFailed = "refund.failed",
  /**
   * Checkout session completed — its one-time order was paid or its subscription activated.
   * Sent only for the one-page checkout; payload is {@link WebhookCheckoutSessionData}.
   */
  CheckoutCompleted = "checkout.completed",
  /**
   * Checkout session expired without completing, possibly before any order was created.
   * Sent only for the one-page checkout; payload is {@link WebhookCheckoutSessionData}.
   */
  CheckoutExpired = "checkout.expired",
  /** New chargeback case filed against a payment, including a second-cycle case; `data.chargeback` describes it */
  ChargebackFiled = "chargeback.filed",
  /** Chargeback status changed; `data.chargeback.previousStatus` is the status before the change */
  ChargebackUpdated = "chargeback.updated",
  /** Store's verified domain replaced after review; `data` is {@link WebhookStoreDomainChangedData} */
  StoreDomainChanged = "store.domain_changed",
  /** Store's domain unbound by the store owner or by Waffo; `data` is {@link WebhookStoreDomainUnboundData} */
  StoreDomainUnbound = "store.domain_unbound",
  /** Customer complaint became visible to the merchant; `data` is {@link WebhookDisputeEventData} */
  DisputeCreated = "dispute.created",
  /** Complaint status changed; `data.dispute.previousStatus` is the status before the change */
  DisputeUpdated = "dispute.updated",
  /** Complaint received a new message from the customer or the payment channel; `data.dispute.message` is that message */
  DisputeMessageReceived = "dispute.message_received",
}

/**
 * Common data fields in a webhook event payload.
 * @see docs/api-reference/webhooks.mdx
 */
/**
 * Amount breakdown of the object a webhook event refers to: the price snapshot behind a charge,
 * the original payment behind a refund, or the plan price behind a subscription status change.
 *
 * Money fields are display strings, already converted from minor units (e.g. "29.00" for USD,
 * "4500" for JPY). The block never uses the name `amount` — that name is reserved for the
 * event's own figure at the top level.
 */
export interface WebhookAmountBreakdown {
  /** Total after tax */
  total: string;
  /** Subtotal before tax; absent when the snapshot carries no subtotal */
  subtotal?: string;
  /** Tax amount */
  taxAmount: string;
  /** Tax rate as a percentage number (e.g., 10 for 10%) */
  taxRate?: number;
  /** Tax name (e.g., "Consumption Tax") */
  taxName?: string;
  /**
   * Price before the discount, tax included.
   *
   * Only in `listPrice` and `originalPayment`, and only when that payment was recorded with the
   * discount fields — payments recorded before these keys were introduced do not carry them.
   * Never in `planPrice`, which is always the list price before any discount. When present,
   * `listTotal - discountAmount = total`: `total` is the amount expected for that payment after
   * the discount. Without a discount `listTotal` equals `total`.
   */
  listTotal?: string;
  /**
   * Discount applied to that payment, tax included. Zero in display format (e.g. "0.00" for USD,
   * "0" for JPY) when no discount applies.
   *
   * Present under the same conditions as {@link WebhookAmountBreakdown.listTotal}. With a
   * discount, `total` and `taxAmount` are the discounted amounts while `subtotal` stays the
   * pre-discount amount excluding tax, so `subtotal + taxAmount` does not equal `total` — use
   * `listTotal - discountAmount = total` instead.
   */
  discountAmount?: string;
}

export interface WebhookEventData {
  // Order
  orderId: string;
  /**
   * Order status (e.g., "completed", "active", "canceling").
   *
   * Absent on `subscription.payment_succeeded` — that event describes one charge only.
   * Read the subscription's status from the subscription events instead.
   */
  orderStatus?: string;
  buyerEmail: string;
  /** Merchant-provided customer identity from checkout session */
  merchantProvidedBuyerIdentity?: string;
  /** Order business identifier; present on order/payment + refund events (inherited from order) */
  orderMerchantExternalId?: string;
  /** Refund-ticket business identifier; only present on refund.* events */
  refundTicketMerchantExternalId?: string;
  currency: string;
  /** Billing/shipping address (structured object) */
  billingDetail?: Record<string, unknown>;
  /** Order-level metadata from checkout session (flat key-value pairs) */
  orderMetadata?: Record<string, string>;

  // Amount — this event's own figure
  /**
   * Amount actually charged by the payment channel, as display string.
   *
   * Only on payment events (`order.completed`, `subscription.payment_succeeded`), and only when
   * the channel reported an amount — the key is absent otherwise, never zero-filled. Differs from
   * {@link WebhookEventData.listPrice} when a prorated credit or a zero-amount card check applies.
   */
  chargedAmount?: string;
  /**
   * Amount actually refunded by the payment channel, as display string.
   *
   * Only on refund events (`refund.succeeded`, `refund.failed`), and only when the channel
   * reported an amount — the key is absent otherwise, never zero-filled.
   */
  refundedAmount?: string;
  /**
   * Amount for this event, tax included (display string, e.g., "9.99" for USD, "1000" for JPY).
   *
   * @deprecated The same name carries a different subject per event family. Use
   * `chargedAmount` on payment events, `refundedAmount` on refund events, and `planPrice.total`
   * on subscription status events. Removal is no earlier than 12 months away and ships with the
   * next major version. See the webhook API reference for the effective date on which payment
   * events started reporting the amount actually charged here.
   */
  amount: string;
  /**
   * Tax amount as display string (e.g., "0.91" for USD).
   *
   * @deprecated Use `listPrice.taxAmount` on payment events, `originalPayment.taxAmount` on
   * refund events, and `planPrice.taxAmount` on subscription status events. Removal is no earlier
   * than 12 months away and ships with the next major version.
   */
  taxAmount: string;
  /**
   * Tax rate as decimal (e.g., 0.1 for 10%).
   *
   * @deprecated Use `listPrice.taxRate` on payment events, `originalPayment.taxRate` on refund
   * events, and `planPrice.taxRate` on subscription status events. Removal is no earlier than
   * 12 months away and ships with the next major version.
   */
  taxRate?: number;
  /**
   * Tax name (e.g., "Consumption Tax").
   *
   * @deprecated Use `listPrice.taxName` on payment events, `originalPayment.taxName` on refund
   * events, and `planPrice.taxName` on subscription status events. Removal is no earlier than
   * 12 months away and ships with the next major version.
   */
  taxName?: string;
  /**
   * Subtotal as display string (before tax).
   *
   * @deprecated Use `listPrice.subtotal` on payment events, `originalPayment.subtotal` on refund
   * events, and `planPrice.subtotal` on subscription status events. Removal is no earlier than
   * 12 months away and ships with the next major version.
   */
  subtotal?: string;
  /**
   * Total as display string (after tax).
   *
   * @deprecated Use `listPrice.total` on payment events, `originalPayment.total` on refund
   * events, and `planPrice.total` on subscription status events. Removal is no earlier than
   * 12 months away and ships with the next major version.
   */
  total?: string;

  // Amount — the object this event's figure refers to
  /**
   * Price snapshot recorded for this payment. With a coupon or promotion code, `total` is the
   * discounted amount expected for the payment, and `listTotal` / `discountAmount` give the price
   * before the discount and the discount itself (when the payment was recorded with them).
   *
   * Only on payment events. Absent when the order carries no amount snapshot.
   */
  listPrice?: WebhookAmountBreakdown;
  /**
   * What the payment being refunded actually collected, as display string.
   *
   * Only on refund events, and only when the channel reported an amount for that payment — the
   * key is absent otherwise, never zero-filled. This is the ceiling a refund can reach: it is
   * what the buyer was really charged, whereas {@link WebhookEventData.originalPayment}`.total`
   * is the amount expected for that payment, after any discount (the price before the discount
   * is its `listTotal`). The two differ when a prorated credit or a zero-amount card check
   * applied to that payment, and refunding up to the expected amount is then rejected by the
   * channel.
   */
  originalChargedAmount?: string;
  /**
   * The payment being refunded, as it was originally charged. Carries `listTotal` /
   * `discountAmount` when that payment was recorded with them, read the same way as in
   * {@link WebhookEventData.listPrice}.
   *
   * Only on refund events. Absent when that payment carries no amount snapshot.
   */
  originalPayment?: WebhookAmountBreakdown;
  /**
   * The subscription's list price for the current phase, always before any coupon discount — it
   * never carries `listTotal` / `discountAmount`. The discounted amount of a charge is in
   * {@link WebhookEventData.listPrice} on `subscription.payment_succeeded`.
   *
   * Only on subscription status events (every `subscription.*` event except
   * `subscription.payment_succeeded`). Absent when the subscription carries no price snapshot.
   */
  planPrice?: WebhookAmountBreakdown;

  // Product
  productName: string;
  /** Product description */
  productDescription?: string;
  /** Product-level metadata set when creating/updating the product */
  productMetadata?: Record<string, string>;

  // Payment (present for payment events: order.completed, subscription.payment_succeeded)
  // `subscription.payment_succeeded` carries the payment fields and nothing about the
  // subscription itself — see the subscription block below.
  /** Payment ID */
  paymentId?: string;
  /** Payment status (e.g., "succeeded", "failed") */
  paymentStatus?: string;
  /** Payment method type (e.g., "card") */
  paymentMethod?: string;
  /** Wallet or card brand (e.g., "wechatpay", "alipay", "visa"); optional independently of paymentMethod. */
  paymentMethodBrand?: string;
  /** Last 4 digits of payment instrument */
  paymentLast4?: string;
  /** Payment failure reason (present when payment failed) */
  paymentFailureReason?: string;
  /** Payment date (ISO 8601 date, e.g., "2026-04-18") */
  paymentDate?: string;
  /** When Waffo recorded the payment (ISO 8601 UTC with milliseconds, e.g., "2026-04-18T08:29:58.412Z"); present whenever paymentDate is, which is its UTC date part. */
  paymentTimestamp?: string;
  /**
   * Invoice number of the payment (e.g. "INV-202612-7N2KQ").
   *
   * Only on `order.completed` and `subscription.payment_succeeded`. `null` when the number was not
   * available as the event was sent; absent on events sent before the field was introduced. Get it
   * with `client.invoices.createDownloadLink` in both cases.
   */
  invoiceNumber?: string | null;
  /**
   * Invoice page link of the payment; does not expire. Anyone who has it can view the invoice and
   * edit its billing details. Present and `null` under the same conditions as
   * {@link WebhookEventData.invoiceNumber}. For the PDF, use `client.invoices.createDownloadLink`.
   */
  invoiceUrl?: string | null;

  /** Billing period this event refers to, as reported by the payment channel; see the webhook docs for the full semantics. */
  periodNumber?: number;

  // Subscription — present on the subscription domain events
  // (`subscription.activated` / `renewed` / `recovered` / `plan_changed` /
  // `plan_change_scheduled` / `plan_change_failed` / `canceling` / `uncanceled` /
  // `canceled` / `past_due`). **Not** present on `subscription.payment_succeeded`,
  // which is a pure payment event.
  /** Billing period: "weekly", "monthly", "quarterly", "yearly" */
  billingPeriod?: string;
  /** Current billing period start date (ISO 8601, e.g., "2026-04-01") */
  currentPeriodStart?: string;
  /** Current billing period end date (ISO 8601, e.g., "2026-05-01") */
  currentPeriodEnd?: string;
  /** Subscription cancellation timestamp (ISO 8601, present when canceled) */
  canceledAt?: string;

  // Refund (present for refund events: refund.succeeded, refund.failed)
  /** Refund status (e.g., "succeeded", "failed") */
  refundStatus?: string;
  /** Refund reason */
  refundReason?: string;
  /** Refund creation timestamp (ISO 8601) */
  refundCreatedAt?: string;

  // Chargeback (present for chargeback events: chargeback.filed, chargeback.updated)
  /** Chargeback case this event describes; only on `chargeback.*` events */
  chargeback?: WebhookChargeback;
}

/**
 * Chargeback case carried in `data.chargeback` on `chargeback.filed` and `chargeback.updated`.
 *
 * The rest of `data` describes the disputed payment and its order with the common order and payment
 * fields (`orderId`, `buyerEmail`, `currency`, `amount`, `paymentId`, ...). The payment-event-only
 * amount fields `chargedAmount` and `listPrice` are not included; use `chargeback.disputedAmount` for
 * the disputed amount. Money fields are display strings; `status` and `lifeCycle` are passed through
 * from the payment channel as an open set. Every field is `null` when the channel did not report it.
 */
export interface WebhookChargeback {
  /** Chargeback ID (`CHB_xxx`) */
  chargebackId: string | null;
  /** Chargeback ID assigned by the payment channel */
  pspChargebackId: string | null;
  /** Chargeback cycle (e.g., "FIRST_CYCLE", "SECOND_CYCLE") */
  lifeCycle: string | null;
  /** Current chargeback status as reported by the payment channel */
  status: string | null;
  /** Status before the change; the key is only present on `chargeback.updated` */
  previousStatus?: string | null;
  /** Disputed amount as display string (e.g., "29.00") */
  disputedAmount: string | null;
  /** Currency of `disputedAmount` */
  currency: string | null;
  /** Chargeback fee as display string, in `feeCurrency` */
  chargebackFee: string | null;
  /** Currency of `chargebackFee` */
  feeCurrency: string | null;
  /** Deadline to respond to the chargeback (ISO 8601) */
  deadline: string | null;
}

/**
 * `data` of `store.domain_changed`: the store's verified domain was replaced after review.
 *
 * Store-level event — no order, payment or amount fields.
 */
export interface WebhookStoreDomainChangedData {
  /** Store ID (`STO_xxx`) */
  storeId: string;
  /** Store name */
  storeName: string;
  /** Verified domain before the change; `null` when the store had no domain bound */
  oldDomain: string | null;
  /** Domain the store switched to */
  newDomain: string | null;
  /** When the new domain took effect (ISO 8601) */
  effectiveAt: string | null;
}

/**
 * `data` of `store.domain_unbound`: the store's domain was unbound.
 *
 * Store-level event — no order, payment or amount fields.
 */
export interface WebhookStoreDomainUnboundData {
  /** Store ID (`STO_xxx`) */
  storeId: string;
  /** Domain that was unbound */
  domain: string | null;
  /** When the domain was unbound (ISO 8601) */
  unboundAt: string | null;
  /** Who unbound it: `"merchant"` (the store owner) or `"admin"` (Waffo) */
  method: "merchant" | "admin" | (string & {}) | null;
}

/**
 * New message carried in `data.dispute.message` on `dispute.message_received`.
 */
export interface WebhookDisputeMessage {
  /** Message ID (`DMSG_xxx`) */
  messageId: string;
  /**
   * Who wrote it: `"buyer"` — the customer, in the customer portal; `"channel"` — arrived through the payment
   * channel: the payer's complaint or message relayed by the channel (e.g. WeChat Pay), or a notice from the channel itself
   */
  authorType: "buyer" | "channel" | (string & {});
  /** Message text */
  body: string;
  /** Number of attachments on the message */
  attachmentCount: number;
  /** When the message was created (ISO 8601) */
  createdAt: string;
}

/**
 * Customer complaint carried in `data.dispute` on the `dispute.*` events.
 *
 * Complaints come from the customer portal (`source: "portal"`) or from a payment channel such
 * as WeChat Pay (`source: "wechat"`). IDs are Short IDs (`DSP_` / `PAY_` / `ORD_`). The
 * envelope's `id` is the complaint ID.
 */
export interface WebhookDispute {
  /** Complaint ID (`DSP_xxx`) */
  disputeId: string;
  /** Where the complaint came from: `"portal"` (customer portal) or `"wechat"` (WeChat Pay) */
  source: "portal" | "wechat" | (string & {});
  /**
   * Complaint status when the event occurred: `"open"`, `"in_progress"`, `"waiting_buyer"`,
   * `"pending_refund"`, `"resolved"` or `"closed"`.
   */
  status: string;
  /** Status before the change; only on `dispute.updated` */
  previousStatus?: string;
  /** Whether the payment channel has escalated the complaint */
  escalated: boolean;
  /** Complaint category chosen in the customer portal; `null` for payment channel complaints */
  category: string | null;
  /** Reason reported by the payment channel; `null` for portal complaints */
  reason: string | null;
  /** Complaint text written by the customer (at most 2000 characters) */
  description: string;
  /** Deadline for the merchant to respond (ISO 8601) */
  respondBy: string | null;
  /** Payment the complaint is about (`PAY_xxx`) */
  paymentId: string;
  /** Order of that payment (`ORD_xxx`) */
  orderId: string | null;
  /**
   * Customer email. Portal complaints use the contact email the customer entered, falling back to
   * the order email; WeChat Pay complaints are `null` (the channel does not share the payer's email,
   * and the order email is not assumed to be the payer's).
   */
  buyerEmail: string | null;
  /** Payment amount as display string (e.g., "19.99") */
  amount: string | null;
  /** Currency of `amount` */
  currency: string | null;
  /** Complaint ID assigned by the payment channel; `null` for portal complaints */
  pspDisputeId: string | null;
  /** New message; only on `dispute.message_received` */
  message?: WebhookDisputeMessage;
}

/**
 * `data` of `dispute.created`, `dispute.updated` and `dispute.message_received`.
 *
 * @example
 * const event = client.webhooks.verify<WebhookDisputeEventData>(rawBody, signatureHeader);
 * if (event.eventType === WebhookEventType.DisputeCreated) {
 *   console.log(event.data.dispute.disputeId, event.data.dispute.respondBy);
 * }
 */
export interface WebhookDisputeEventData {
  /** The complaint */
  dispute: WebhookDispute;
}

/**
 * Data of a checkout session event (`checkout.completed` / `checkout.expired`).
 *
 * Identifies the checkout session and its order, nothing more: product, amount, customer and
 * metadata are not repeated here. Both events are sent only for sessions of the one-page
 * checkout, once per session, and in addition to the order and subscription events — a completed
 * one-time session also produces `order.completed`, a subscription `subscription.activated`, and
 * those carry the full order details (look the order up by `orderId`). A session the customer
 * moved back to the legacy checkout produces neither event.
 *
 * The envelope's `id` and `eventId` are both the session ID (same value as `sessionId`).
 *
 * @see docs/webhook-guide.md
 *
 * @example
 * // Pass the type to verifyWebhook / client.webhooks.verify after checking the event type
 * const event = verifyWebhook<WebhookCheckoutSessionData>(body, sig);
 * if (event.eventType === WebhookEventType.CheckoutExpired) {
 *   await markSessionExpired(event.data.sessionId);
 * }
 *
 * @example
 * // checkout.completed
 * { sessionId: "cs_3f2b9c1e-7a4d-4e8b-9c21-5d6f0a1b2c3d", status: "completed", orderId: "ORD_5xK9mRtYvWnPqLsJ3hBfDe" }
 *
 * @example
 * // checkout.expired before an order was created
 * { sessionId: "cs_9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d", status: "expired", orderId: null }
 */
export interface WebhookCheckoutSessionData {
  /**
   * Checkout session ID (`cs_` + UUID, not a Short ID) — the `sessionId` returned when the
   * session was created.
   */
  sessionId: string;
  /** Terminal status of the session; matches the event type */
  status: "completed" | "expired";
  /** Order ID (Short ID, e.g. "ORD_5xK9mRtYvWnPqLsJ3hBfDe"); `null` when the session expired before an order was created */
  orderId: string | null;
}

/**
 * Webhook event payload.
 *
 * @see docs/api-reference/webhooks.mdx
 *
 * @example
 * {
 *   id: "550e8400-...",
 *   timestamp: "2026-03-10T08:30:00.000Z",
 *   eventType: "order.completed",
 *   eventId: "PAY_5xK9mRtYvWnPqLsJ3hBfDe",
 *   storeId: "STO_2aUyqjCzEIiEcYMKj7TZtw",
 *   storeName: "My Store",
 *   mode: "prod",
 *   data: { orderId: "...", buyerEmail: "...", currency: "USD", amount: "29.00", taxAmount: "2.90", productName: "Pro Plan", orderMetadata: { planId: "pro" } }
 * }
 */
export interface WebhookEvent<T = WebhookEventData> {
  /**
   * ID of the entity the event is about (e.g. payment ID; the complaint ID `DSP_xxx` for `dispute.*`).
   * Several events share it, so deduplicate on `eventType` + `eventId`, not on `id` alone.
   */
  id: string;
  /** Event timestamp (ISO 8601 UTC) */
  timestamp: string;
  /** Event type */
  eventType: `${WebhookEventType}` | (string & {});
  /** Business event key, unique per occurrence within an `eventType` (e.g. payment ID, order ID, checkout session ID; `DSP_xxx-<timestamp>` for `dispute.updated`) */
  eventId: string;
  /** Store ID the event belongs to */
  storeId: string;
  /** Store name */
  storeName: string;
  /** Environment identifier */
  mode: `${Environment}`;
  /** Event data */
  data: T;
}

/**
 * Webhook public key configuration.
 *
 * - `string` — single key used for both test and prod environments
 * - `{ test?, prod? }` — per-environment keys
 */
export type WebhookPublicKeys = string | { test?: string; prod?: string };

/** Options for {@link verifyWebhook}. */
export interface VerifyWebhookOptions {
  /**
   * Specify which environment's public key to use for verification.
   * When omitted, both keys are tried automatically (prod first).
   * Ignored when `publicKey` is provided.
   */
  environment?: `${Environment}`;
  /**
   * How far in the past a signature timestamp may be, in milliseconds.
   * Set to 0 to skip timestamp checking entirely (this also skips
   * {@link futureToleranceMs}).
   *
   * The default covers the full delivery retry schedule: the timestamp is
   * stamped before the first attempt and retries reuse it, so the last retry
   * arrives with a timestamp as old as the schedule itself.
   *
   * @default 2700000 (45 minutes)
   */
  toleranceMs?: number;
  /**
   * How far in the future a signature timestamp may be, in milliseconds.
   * Only clock skew on the receiving server puts a timestamp ahead of now, so
   * this stays tight — it matches the gateway's API Key check.
   *
   * Ignored when `toleranceMs` is 0.
   *
   * @default 60000 (1 minute)
   */
  futureToleranceMs?: number;
  /**
   * Per-call public key override (highest priority).
   * When provided, skips all other key resolution (config, env vars, built-in).
   */
  publicKey?: string;
  /**
   * Config-level public key(s) for the resolution chain.
   * When using `client.webhooks.verify()`, this is set automatically from `WaffoPancakeConfig.webhookPublicKey`.
   * When using the standalone `verifyWebhook()`, you can pass this directly for config-level key injection.
   *
   * Resolution order per environment:
   * 1. `publicKey` (per-call override)
   * 2. `publicKeys[env]` or `publicKeys` (config)
   * 3. `WAFFO_WEBHOOK_{TEST|PROD}_PUBLIC_KEY` (env var)
   * 4. `WAFFO_WEBHOOK_PUBLIC_KEY` (env var)
   * 5. Built-in hardcoded key
   */
  publicKeys?: WebhookPublicKeys;
}

// ---------------------------------------------------------------------------
// Content Safety — from waffo-pancake-verification-service
// ---------------------------------------------------------------------------

/**
 * Content-safety scan verdict.
 * @see docs/api-reference/endpoints/content-safety/scan-prompt.mdx
 */
export enum ScanAction {
  Allow = "allow",
  Review = "review",
  Block = "block",
}

/**
 * Scan verdict reason code.
 * @see docs/api-reference/endpoints/content-safety/scan-prompt.mdx
 */
export enum ScanReasonCode {
  Allowed = "allowed",
  ReviewRequired = "review_required",
  RestrictedContent = "restricted_content",
  ServiceDegraded = "service_degraded",
}

/**
 * Matched content-safety policy category.
 * @see docs/api-reference/endpoints/content-safety/scan-prompt.mdx
 */
export enum ScanPolicyCategory {
  CsamMinor = "csam_minor",
  SexualViolenceNonconsensual = "sexual_violence_nonconsensual",
  UndressTransform = "undress_transform",
  FaceSwapIdentity = "face_swap_identity",
  BestialityRestricted = "bestiality_restricted",
  AdultNsfw = "adult_nsfw",
}

/**
 * Semantic scan channel mode.
 * @see docs/api-reference/endpoints/content-safety/scan-prompt.mdx
 */
export enum ScanSemanticMode {
  Off = "off",
  Shadow = "shadow",
  Enforce = "enforce",
}

/**
 * Semantic scan channel status.
 * @see docs/api-reference/endpoints/content-safety/scan-prompt.mdx
 */
export enum ScanSemanticStatus {
  Disabled = "disabled",
  Scored = "scored",
  ShadowScored = "shadow_scored",
  SkippedRulesBlock = "skipped_rules_block",
  SkippedBudget = "skipped_budget",
  ProviderTimeout = "provider_timeout",
  ProviderError = "provider_error",
}

/** Parameters for scanning a prompt before AIGC generation. */
export interface ScanPromptParams {
  /** The user's text prompt to scan (1–10,000 characters). */
  prompt: string;
  /** Prompt text language (default "en"). */
  locale?: "ja" | "en" | "zh";
  /** How the external semantic channel participates. */
  semantic?: ScanSemanticMode;
}

/** Redacted scan verdict — no scores, thresholds, or keyword text. */
export interface ScanResult {
  /** Final verdict; continue only when `allow`. */
  action: ScanAction;
  /** Stable machine-readable reason. */
  reasonCode: ScanReasonCode;
  /** Matched policy categories; empty when allowed. */
  matchedCategories: ScanPolicyCategory[];
  /** Correlation id for support and appeals; safe to log. */
  requestId: string;
  /** Whether/how the semantic channel contributed to this scan. */
  semanticStatus: ScanSemanticStatus;
}
