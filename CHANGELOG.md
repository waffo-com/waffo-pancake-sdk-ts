# Changelog

All notable changes to `@waffo/pancake-ts` will be documented in this file.

Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), versioning follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.31.0] - 2026-12-29

Merchants can get the invoice of a payment, including a PDF download link, from their server, and payment webhooks carry the invoice number and page link.

### Added

- **`client.invoices.createDownloadLink({ paymentId })`** — gets the invoice of a successful payment (`POST /v1/actions/invoice/create-download-link`). Returns `CreateInvoiceDownloadLinkResult`: `paymentId`, `invoiceNumber`, `downloadUrl` (PDF, no sign-in needed, valid for 1 hour), `expiresAt`, `invoiceUrl` (invoice page, does not expire), `billingDetail` (`InvoiceBillingDetail`: `name`, `businessName`, `taxId`, `country`, `city`, `state`, `postcode`, each `null` when not filled in), `revisedAt` (`null` when the billing details were never changed after payment) and `buyerEmail`. Each call renders the PDF with the current billing details. Refusals throw `WaffoPancakeError`: 403 (payment in the other environment), 404 (`Payment not found`), 409 (`No invoice available for this payment`), 503 (temporarily unavailable, retry). An idempotency key has no effect on this endpoint, so the method takes no `RequestOptions`.
- Types: `CreateInvoiceDownloadLinkParams`, `CreateInvoiceDownloadLinkResult`, `InvoiceBillingDetail`.
- **`WebhookEventData.invoiceNumber` / `invoiceUrl`** — optional invoice number and invoice page link on `order.completed` and `subscription.payment_succeeded`. `null` when the number was not available as the event was sent, absent on events sent before the fields were introduced.

### Documentation

- `subscriptionProductGroups` update, delete and publish examples now pass the group ID as a raw UUID. They previously showed a `spg_xxx` / `GRP_xxx` placeholder, a format the API rejects.

## [0.30.0] - 2026-12-03

`WebhookEventType` now lists every event type a webhook can subscribe to: chargeback, store domain and customer complaint (dispute) events are added, each with a typed `data` shape. Signature verification is unchanged.

### Added

- **`WebhookEventType`** — seven values: `ChargebackFiled` (`chargeback.filed`), `ChargebackUpdated` (`chargeback.updated`), `StoreDomainChanged` (`store.domain_changed`), `StoreDomainUnbound` (`store.domain_unbound`), `DisputeCreated` (`dispute.created`), `DisputeUpdated` (`dispute.updated`), `DisputeMessageReceived` (`dispute.message_received`). The enum now matches the 23 event types a webhook can subscribe to, so `client.webhooks.add` / `update` accept them in `events`.
- **`WebhookDisputeEventData`** (`{ dispute: WebhookDispute }`) — `data` of the three `dispute.*` events. `WebhookDispute` carries `disputeId` (`DSP_xxx`), `source` (`"portal"` / `"wechat"`), `status`, `previousStatus` (only on `dispute.updated`), `escalated`, `category`, `reason`, `description`, `respondBy`, `paymentId`, `orderId`, `buyerEmail` (`null` for WeChat Pay complaints), `amount` (display string), `currency`, `pspDisputeId`, and on `dispute.message_received` a `message` (`WebhookDisputeMessage`: `messageId` (`DMSG_xxx`), `authorType` (`"buyer"` / `"channel"`), `body`, `attachmentCount`, `createdAt`).
- **`WebhookEventData.chargeback`** (`WebhookChargeback`) — the chargeback case on `chargeback.*` events: `chargebackId`, `pspChargebackId`, `lifeCycle`, `status`, `previousStatus` (only on `chargeback.updated`), `disputedAmount`, `currency`, `chargebackFee`, `feeCurrency`, `deadline`. The rest of `data` carries only the common order and payment fields, not `chargedAmount` / `listPrice`.
- **`WebhookStoreDomainChangedData`** / **`WebhookStoreDomainUnboundData`** — `data` of `store.domain_changed` (`storeId`, `storeName`, `oldDomain`, `newDomain`, `effectiveAt`) and `store.domain_unbound` (`storeId`, `domain`, `unboundAt`, `method`).

### Documentation

- **Webhook deduplication** — `docs/webhook-guide.md` and `WebhookEvent.eventId` now say to deduplicate by `eventType` + `eventId`: `eventId` is unique per occurrence only within an event type, and the envelope `id` is the entity ID.

## [0.29.0] - 2026-12-02

GraphQL errors expose `extensions.code`, webhook payment data exposes the payment timestamp, webhooks gain the checkout session events of the one-page checkout, and an unpaid one-page checkout session can be closed.

### Added

- **`WebhookEventType.CheckoutCompleted` (`checkout.completed`) / `WebhookEventType.CheckoutExpired` (`checkout.expired`)** — sent once per checkout session of the one-page checkout when it completes (one-time order paid or subscription activated) or expires without completing. They come in addition to `order.completed` / `subscription.activated`; a session moved back to the legacy checkout sends neither. Subscribable through `client.webhooks.add` / `update`.
- **`WebhookCheckoutSessionData`** — payload type for the two events, used as `verifyWebhook<WebhookCheckoutSessionData>(body, sig)`: `sessionId` (`cs_` + UUID, also the envelope `id` / `eventId`), `status`, and `orderId` (`null` when the session expired before an order was created). Product, amount, customer and metadata are not included; on completion `order.completed` / `subscription.activated` carry the full order details. `WebhookEventData` is unchanged.
- **`client.checkout.expireSession({ checkoutSessionId })`** — closes a one-page checkout session the customer has not paid (`POST /v1/actions/checkout/session/expire`): a successful result confirms that the session is now `expired` but does not guarantee that its pending order was voided or its discount reservation released — the session may have no order yet; an existing one-time order moves to `canceled` and a subscription order to `closed`, so rely on the order's own status. `checkout.expired` is delivered asynchronously, may arrive after the call returns, and is retried on failure. Returns `ExpireCheckoutSessionResult` (`{ checkoutSessionId, status: "expired" }`), also for a session that had already expired, without sending the event again. A customer who already had the payment form open may still be charged; that payment is refunded automatically. Refusals throw `WaffoPancakeError` with the reason in `errors[0].message`: `SESSION_NOT_FOUND` (404), `SESSION_COMPLETED` / `SESSION_FALLEN_BACK` / `SYNC_IN_PROGRESS` / `VERSION_CONFLICT` / `PAYMENT_IN_FLIGHT` (409), `PSP_INQUIRY_FAILED` (502). New types `ExpireCheckoutSessionParams` / `ExpireCheckoutSessionResult`.
- **`checkoutVersion` on `CheckoutSessionResult` and `AuthenticatedCheckoutResult`** — optional `"v1" | "v2"` returned by `checkout.createSession`, `anonymous.create`, `authenticated.create` and the plan-change methods: `"v2"` is the one-page checkout (the only kind `expireSession` can close), `"v1"` the legacy checkout; plan-change sessions are always `"v1"`. Platform versions before the one-page checkout do not send it — treat a missing value as `"v1"`.
- **`WebhookEventData.paymentTimestamp`** — optional time Waffo recorded the associated payment (ISO 8601 UTC with milliseconds), present whenever `paymentDate` is; `paymentDate` is its UTC date part. On `refund.*` events it refers to the refunded payment.
- **`GraphQLResponse.errors[].extensions.code`** — GraphQL errors carry `extensions.code`; `"BAD_USER_INPUT"` marks an argument rejected before the query runs (malformed ID, date, pagination or filter operator). The endpoint answers 400 when every error is `BAD_USER_INPUT` and no root field returned data, and 400 for a request body that is not valid JSON. Types only; `client.graphql.query` already parses non-2xx bodies.

## [0.28.0] - 2026-11-04

Webhook payment data now exposes the wallet or card brand.

### Added

- **`WebhookEventData.paymentMethodBrand`** — optional wallet or card brand from the associated payment, independent of `paymentMethod`; existing payloads without it remain supported.

### Deprecated

- **`CheckoutThemeSettings.checkoutLogo`** — always `null`. The platform ignores any value sent in `checkoutSettings.light` / `checkoutSettings.dark` (a non-null value adds a `warnings` entry to the `client.stores.update` response), and the checkout page shows the store's top-level `logo`. Set the logo with `client.stores.update({ id, logo })`.

### Documentation

- Correct GraphQL examples to use `String!` for IDs and select the nested fields of `prices`.
- **`UpdateStoreParams.logo` / `Store.logo`** — JSDoc and `docs/api-reference.md` state the accepted values: an http(s) URL (stored as-is) or a base64 image data URI (`data:image/<type>;base64,...`, at most 3 MB decoded; PNG, JPEG, WebP, GIF, SVG or ICO). A data URI is uploaded to the CDN and the store returns a URL such as `https://media.waffo.ai/stores/{STO_xxx}/logo/{sha256}.{ext}`.
- **`MediaItem.url` / `MediaItem.thumbnail`** — JSDoc states the same accepted values for product media on create / update; data URIs come back as `https://media.waffo.ai/stores/{STO_xxx}/product/{sha256}.{ext}` URLs.

## [0.27.0] - 2026-10-27

Merchants can create and manage coupons and promotion codes from their server, and apply them to checkout sessions for one-time products, new subscriptions and plan changes. **`checkout.createSession()` also starts validating its input locally** — see the BREAKING entry under Changed before upgrading.

### Added

- **`client.coupons`** — `create(params, options?)`, `update(params, options?)` (rename only), `deactivate(params, options?)` (permanent). `create` takes an optional `code` (the coupon's own code buyers can enter, random when omitted) and up to 20 `promotionCodes` (`{ code?, restrictions? }`, random code when omitted), returned in `coupon.code` and `coupon.promotionCodes`; `couponId` applies a coupon without a code. A coupon only limits redemptions by `redeemBy` and `maxRedemptions`; buyer restrictions (`customerEmails`, `perCustomerLimit`, `minimumAmount`) are set per promotion code. First-time-buyer and per-day restrictions are not supported by the API yet: a request whose `restrictions` carries `firstTimeOnly` or `dailyRedemptionLimit` (any value, including `null` / `false`) returns 400, so the SDK does not offer them.
- **`client.promotionCodes`** — `create(params, options?)` (code optional, generated when omitted; 409 when the coupon is not `Active` or has expired), `generate(params, options?)` (1–500 random codes; retry with the same idempotency key), `deactivate(params, options?)` (permanent; the code is released for reuse).
- Types: `CouponDetail`, `CreatedCouponDetail`, `CouponDiscount`, `CreateCouponParams`, `CreateCouponPromotionCodeParams`, `UpdateCouponParams`, `DeactivateCouponParams`, `PromotionCodeDetail`, `PromotionCodeRestrictions`, `CreatePromotionCodeParams`, `GeneratePromotionCodesParams`, `DeactivatePromotionCodeParams`; enums `CouponStatus` (`Active` / `Inactive` / `Failed` — creation either succeeds or fails with 502 and releases the code, there is no pending state), `CouponDiscountType`, `CouponDuration`, `PromotionCodeStatus`.
- Local validation of `CPN_` / `PMC_` IDs, of the code format (3–32 letters, digits or `-`, checked after trimming surrounding whitespace, as the platform does), of `promotionCodes` (at most 20, no duplicate codes, none repeating the coupon's `code`), and that fixed amounts are greater than 0.
- **`CreateCheckoutSessionParams.couponId` (optional `string`)** — apply a coupon (`CPN_xxx`) to the session; the discount is locked and the customer cannot change or remove it; the customer sees the discount but not a code, even when the coupon has its own code (prefill `promotionCode` to show one). Inherited by `AnonymousCheckoutParams` and `AuthenticatedCheckoutParams`. Works for one-time products and new subscriptions; the platform answers 409 for a coupon that is not usable in this store, environment, product or currency. On a subscription the coupon's `duration` sets how many billing periods are discounted (`once` / `repeating` / `forever`, ending at the coupon's `redeemBy`): a free trial uses no discount and it starts with the first paid period, a paid trial is discounted and counts as the first period. The use is counted when the first discounted charge succeeds.
- **`CreateCheckoutSessionParams.allowPromotionCodes` (optional `boolean`)** — show a code entry field on the checkout page. Defaults to `false` for API Key sessions.
- **`CreateCheckoutSessionParams.promotionCode` (optional `string`)** — prefill a promotion code (the code string, case-insensitive) on the checkout page; merchant credentials only. With `allowPromotionCodes: true` the customer can replace it with another code or remove it; without it (or with `false`) the code is locked. The platform answers 409 for a code that cannot be used in this store, environment, product or currency. Inherited by `AnonymousCheckoutParams` and `AuthenticatedCheckoutParams`.
- **`CreatePlanChangeSessionParams.couponId` / `promotionCode` / `allowPromotionCodes`** — the same three discount fields on `checkout.createPlanChangeSession()` and `checkout.authenticated.createPlanChange()` (inherited by `AuthenticatedPlanChangeParams`). A coupon or code replaces the subscription's current discount and counts its periods from the new subscription's first charge above zero; without one, the current discount carries over to the new plan with the periods already used, unless it has no periods left, its coupon's `redeemBy` is within 60 seconds, or the coupon is deactivated — then the new plan is charged the full price. See [Discounts](https://docs.waffo.ai/guides/discounts#plan-changes).
- Local validation: `couponId` must be a `CPN_` Short ID, `promotionCode` must be a non-empty string, and `couponId` together with `promotionCode` or `allowPromotionCodes` (either value) throws `WaffoPancakeError` (400, `layer: "sdk"`) before the request is sent — the platform rejects these combinations with a 400. Applies to every checkout and plan change method.
- **`WebhookAmountBreakdown.listTotal` / `discountAmount` (optional `string`)** — the price before the discount and the discount, both tax included, in display format. Carried by `listPrice` (payment events) and `originalPayment` (refund events) when the payment was recorded with them; payments recorded before these keys were introduced do not carry them, and `planPrice` never does — it is always the list price before any discount. With a discount, `total` and `taxAmount` in the block are the discounted amounts expected for that payment while `subtotal` stays the pre-discount amount excluding tax, so read the discount as `listTotal - discountAmount = total`; without one, `discountAmount` is zero and `listTotal` equals `total`. Type-only in the SDK; no existing key in the block changes value.

### Changed

- **BREAKING: `client.checkout.createSession()` now validates its input locally**, with the same rules as `checkout.anonymous.create()` and `checkout.authenticated.create()` (`productId`, `currency`, `priceSnapshot`, `billingDetail`, `expiresInSeconds`, `orderMerchantExternalId`, and the two discount fields above). Until now it was the one method that sent its params unchecked. A failed check throws `WaffoPancakeError` (400, `layer: "sdk"`) and no request is sent. Some of the input it now rejects passes the platform's request checks, before and after this release — calls that used to go through now throw instead:
  - **`expiresInSeconds` that is `0`, negative or not an integer** (e.g. `0`, `-60`, `90.5`). The platform only requires a number; values outside 60–604800 are logged, not rejected.
  - **`billingDetail` whose `country` is not two uppercase letters, or whose `isBusiness` is not a boolean** — including a `billingDetail` that leaves either field out (e.g. `{ country: "us" }`, `{ country: "US" }`). The platform accepts any object there and does not check its fields.
  - **`priceSnapshot` without `taxCategory`, without `amount`, or with an `amount` that is not a plain decimal string** (e.g. `"9.99"` passes; `"-5"`, `"1e3"`, `" 9.99"`, `"9,99"` do not). The platform's request schema makes all three fields optional and does not check the format of `amount` (it is handed to currency conversion as is); a snapshot without `amount` is ignored.
  - **`orderMerchantExternalId` longer than 128 characters before trimming but not after** (surrounding whitespace). The SDK counts the string as passed; the platform trims first and then applies the 1–128 limit. The reverse is not new: an empty or whitespace-only value passes the SDK and is still rejected by the platform with a 400.
  - **`couponId` / `promotionCode` / `allowPromotionCodes`** — new fields, so nothing that worked before is affected.
  - Not new: a malformed `productId` (not a `PROD_` Short ID) or `currency` (not three uppercase letters) was already a 400 from the platform; it is now the same 400 without a request.
  - **What to do**: if you call `createSession()` directly, make sure the cases above cannot reach it, or catch `WaffoPancakeError` with `layer: "sdk"`. Calls through `checkout.anonymous.create()` / `checkout.authenticated.create()` are unaffected — they already ran these checks.
- **`PaymentMethod` adds `(string & {})`** so payment methods still in rollout can be passed without an SDK upgrade. Values the platform does not support are still rejected with a 400.

## [0.26.0] - 2026-10-10

Customers signed in to a merchant's site can enter the store's customer portal without email verification.

### Added

- **`client.auth.createCustomerPortalLink({ storeId, buyerIdentity }, options?)`** → `{ portalUrl, expiresAt }`. Calls `issue-session-token` with `purpose: "portal"` and returns the portal URL with the session token appended as a fragment (`#token=...`), the same convention as `checkoutUrl` from authenticated checkout. The portal environment is the API Key's environment. Throws `WaffoPancakeError` (`layer: "sdk"`) when the platform response has no `portalUrl` or no `token`.
- **`CreateCustomerPortalLinkParams`**, **`CustomerPortalLink`** types.

### Changed

- `issueSessionToken()` keeps its signature, request body and response.
- **Documentation only — `expiresInSeconds` on `CreateCheckoutSessionParams` / `CreatePlanChangeSessionParams`.** The JSDoc and `docs/api-reference.md` now state the platform's current rule: the default session TTL is 24 hours (it was documented as 45 minutes), and the recommended range is 60 to 604800 seconds (1 minute to 7 days). Out-of-range values are accepted and logged by the platform today and may be rejected by a future platform release; the SDK forwards what you pass, as before.

## [0.25.0] - 2026-09-22

Refund payloads carry what the refunded payment actually collected.

### Added

- **`WebhookEventData.originalChargedAmount` (optional `string`)** — what the payment being refunded actually collected, as reported by the payment channel. Only on refund events (`refund.succeeded`, `refund.failed`), and **absent** when the channel reported no amount for that payment — never zero-filled. It is the ceiling a refund can reach; `originalPayment.total` next to it is the list price snapshot taken when the order was placed. The two differ when a prorated credit or a zero-amount card check applied to that payment, and refunding up to the list price is then rejected by the channel.

### Changed

- Nothing in the refund payload changes value or shape: `amount`, `refundedAmount`, the `originalPayment` block and the six deprecated fields are byte-for-byte what they were.

## [0.24.0] - 2026-09-20

Webhook amount fields now say whose amount they are, and the six generic ones are deprecated.

### Added

- **`WebhookEventData.chargedAmount` / `refundedAmount` (optional `string`)** — what this event's transaction actually moved, as reported by the payment channel. `chargedAmount` appears only on payment events (`order.completed`, `subscription.payment_succeeded`), `refundedAmount` only on refund events. Either key is **absent** when the channel reported no amount — it is never zero-filled, so presence is itself the signal that the figure is known.
- **`WebhookEventData.listPrice` / `originalPayment` / `planPrice` (optional `WebhookAmountBreakdown`)** — the object the event's figure refers to: the list price snapshot behind a charge, the original payment behind a refund, the plan price behind a subscription status change. At most one appears on a given event, and each is absent when the underlying snapshot is.
- **`WebhookAmountBreakdown`** — `total`, `subtotal?`, `taxAmount`, `taxRate?`, `taxName?`. The block deliberately does not reuse the name `amount`.

### Deprecated

- **`WebhookEventData.amount` / `total` / `subtotal` / `taxAmount` / `taxRate` / `taxName`** — one name per three different subjects, depending on the event family. Each now carries `@deprecated` pointing at its per-family replacement (see the mapping table in `docs/webhook-guide.md`). They keep being sent, their types do not change, and — except for `amount` on payment events, below — their values do not change either. Removal is no earlier than 12 months away and ships with the next major version.

### Changed

- **On payment events `amount` reports the amount actually charged** (equal to `chargedAmount`), falling back to the list price total when the channel reported no amount. This is a value change for the minority of charges where a prorated credit or a zero-amount card check makes the charge differ from the list price; every other event family's `amount` is untouched. The effective date is in the webhook API reference — a payload produced before it still carries the list price.

## [0.23.0] - 2026-09-20

Plan changes can now be started from the SDK, and product groups expose the switch that lets customers start one themselves. **The SDK also stops sending idempotency keys on its own** — see the BREAKING entries under Changed before upgrading.

### Added

- **`client.checkout.createPlanChangeSession(params)`** — issues a link that changes an existing subscription to another plan. It hits the same `create-session` endpoint as a new purchase, in the mode selected by `originOrderId`, and returns a `checkoutUrl` pointing at the change confirmation page (`…/store/{slug}/change/{sessionId}`). `changeAmount` (charge this much) and `changeCreditAmount` (credit this much) are two ways to price the same change, mutually exclusive and rejected together with a 400; they and `withTrial` are merchant-credential only. Nothing about the mode rules is enforced client-side — the SDK forwards what you pass.
- **`client.checkout.authenticated.createPlanChange(params)`** — the authenticated form: same `buyerIdentity` split as `authenticated.create()`, with the issued token appended to the confirmation URL as `#token=...`.
- **`CreatePlanChangeSessionParams` / `AuthenticatedPlanChangeParams`** — plan change params with **`originOrderId` required**. `CreateCheckoutSessionParams` and `AnonymousCheckoutParams` carry no plan change field, and `checkout.anonymous` has no plan change method: a Store Slug session is anonymous and the platform answers 403 for it, so the shape makes the invalid combinations unrepresentable rather than deferring them to a 400.
- **`ChangeTiming` enum** (`Immediate` / `NextPeriod`) — when the new plan takes effect. Omit it and the platform derives the tier from the change direction; the derived tier is not echoed back, so pass it when you need certainty.
- **`customer.createPlanChangeSession(params)`** — the self-service half: a customer switches one of their own subscriptions to another plan, using their session token. This is the call `selfServicePlanChange` actually gates. The platform applies three checks here that merchant-issued links never face, each a 403: the subscription is the session customer's, the target plan is in the **same product group**, and that group's switch is on.
- **`CustomerPlanChangeParams`** — deliberately narrower than the merchant params. A customer-session request carries no merchant id, so the platform silently drops every API-Key-only field; rather than accept and ignore them, the type omits `changeAmount`, `changeCreditAmount`, `withTrial`, `priceSnapshot`, `expiresInSeconds`, `metadata`, `orderMerchantExternalId`, `includePaymentMethods` and `excludePaymentMethods`. What remains: `originOrderId`, `productId`, `currency`, `changeTiming`, `successUrl`, `darkMode`, `language`.
- **`GroupRules.selfServicePlanChange`** — the group-level master switch for customers changing plans within the group from the customer portal. While it is off, `customer.createPlanChangeSession()` is rejected with a 403; merchant-issued links are unaffected. Writable through `subscriptionProductGroups.create()` / `update()`, readable back on the group entity.

### Changed

- **BREAKING: the SDK no longer sends `X-Idempotency-Key` on its own.** Until now every write carried a key derived as `sha256(merchantId + path + body)` (with a 60-second window on checkout-session calls), which made the gateway deduplicate writes for 24 hours whether you wanted it or not — and made identical calls replay an old response, the failure mode behind the stale-token warning in the API Reference. Now the header is sent **only** when you pass one.
  - **What you lose by doing nothing**: writes are no longer deduplicated. A request that times out and is retried executes twice — two stores, two refund tickets, two checkout sessions.
  - **What to do if you want idempotency**: pass a key as the last argument of the write, e.g. `client.stores.create(params, { idempotencyKey: "MER_store-create-9f2c" })`. Uniqueness is yours to guarantee (≤256 chars of letters, numbers, `-`, `_`; malformed keys are rejected with a 400). Same key within 24h returns the first response; same key while the original is in flight returns 409.
  - **No compensating behavior was added** — no automatic retry, no local dedup, no fallback key.
- **BREAKING: `PostOptions` is replaced by `RequestOptions`.** `idempotencyWindow` and `noIdempotency` are gone (the first has no meaning without a derived key; the second is now the default). The new type carries `idempotencyKey` only and is accepted as the optional last argument of every write method — including `CustomerSession`'s, whose requests now also send a key when you pass one. GraphQL query methods take no options: a key on a read would serve cached data.
- **`CustomerSession` documents that its writes are not idempotent by default** — the same rule as every other method now that no client derives a key. A retried customer write executes twice unless you pass an `idempotencyKey`.
- **The two plan change methods validate their input; `checkout.createSession()` still does not.** They sit in the same class, so the difference is now stated in the class JSDoc rather than left implicit. Reasoning: local validation is the SDK-wide default for resource methods, and `createSession()` is the single documented escape hatch ("full control"). The plan change methods are the *only* entry points to their flow, not escape hatches, and every other method that takes an `ORD_` id validates its format — leaving that out here would make a malformed id cost a network round trip to learn. What is validated stays purely formal (Short ID shape, currency, amount strings); no mode rule is enforced client-side.
- **`GroupRules` split into an entity type and an input type.** `GroupRules` (entity, returned on a group) now has both switches **required** — the platform always reports a complete set, an unset switch as `false`. The new `GroupRulesInput` (accepted on create / update) has both **optional**, matching the platform's field-by-field merge: sending only `selfServicePlanChange` leaves `sharedTrial` at its stored value. Code that reads `group.rules` is unaffected; code that builds a `rules` payload keeps compiling, and `sharedTrial` is no longer mandatory there.

## [0.22.0] - 2026-09-17

Subscription webhooks carry the payment channel's billing period number, and merchants can switch off the trial-ending reminder their buyers receive.

### Added

- **`WebhookEventData.periodNumber` (optional `number`)** — which billing period the event refers to, exactly as reported by the payment channel: `1` on the first charge, `N` on the Nth renewal. A failed charge still consumes a period, so it is not a count of successful charges; `0` means the channel authorized the subscription but has not charged it yet. On payment events it is the period of that charge, on refund events the period of the **refunded** charge. Present on the subscription domain events and on `subscription.payment_succeeded`; **absent on one-time orders and their refunds**. Several events in one period share the number, so it is not a deduplication key — use `id` or `eventId`.

### Changed

- **`MerchantWritableNotificationSettings` picks `emailTrialEnding`** — the customer email sent before a paid trial ends is now a merchant decision, writable through `client.stores.update({ notificationSettings: { emailTrialEnding: false } })` and readable back from `Store.notificationSettings`. It defaults to on, is decided per store (there is no per-recipient form of it), and joins `emailUpcomingCharge` as the second `email*` key this type accepts. Every other `email*` toggle stays platform-managed: `update-store` drops it and names it in the response's `warnings`.
- **`notificationSettings: null` clears `emailTrialEnding` too.** The documented clearing semantics apply to every merchant-writable key, so a store that switched the reminder off gets it back on. Send a partial update carrying only the keys you want to change to keep it off.

## [0.20.0] - 2026-09-02

Subscription period and status now travel on the subscription events only; `subscription.payment_succeeded` is a pure payment event.

### Removed

- **`WebhookEventType.SubscriptionUpdated` (`subscription.updated`)** — the platform has no publisher for it. Plan changes are published as `subscription.plan_changed`.
- **`subscription.payment_succeeded` no longer carries `billingPeriod`, `currentPeriodStart`, `currentPeriodEnd`, `canceledAt` or `orderStatus`.** Those five fields described the subscription, not the charge, and were populated from whichever channel notification happened to land first — 10.3% of first payments arrived without a period. They now travel on the subscription domain events, which write and publish inside the same request. `docs/webhook-guide.md` has the field-by-event table and a per-use-case migration path; the payment fields on this event are unchanged.

### Added

- **`WebhookEventType.SubscriptionRenewed` (`subscription.renewed`)** — emitted when the current billing period actually rolls forward. Carries the new period. The first period is not a renewal and does not emit it; a redelivered channel notification does not emit a second one.
- **`WebhookEventType.SubscriptionRecovered` (`subscription.recovered`)** — emitted when a retried charge brings a past-due subscription back to active, closing the loop with `subscription.past_due`. Ordinary renewals and first payments do not emit it.
- **`WebhookEventType.SubscriptionPlanChanged` / `SubscriptionPlanChangeScheduled` / `SubscriptionPlanChangeFailed`** — the three plan-change events, subscribable from the dashboard.
- **`NotificationSettings.emailSubscriptionPlanChanged`** — the platform-managed toggle shared by the three plan-change customer emails. Read-only from this SDK, like the other `email*` keys.

### Changed

- **`NotificationSettings.notifySubscriptionUpdated` renamed to `notifySubscriptionPlanChanged`** — the old key was never accepted by `update-store`, so a settings object built from the previous type was rejected by server-side validation. `MerchantWritableNotificationSettings` picks the new key.

## [0.19.0] - 2026-08-18

Subscription products can now charge for the trial period.

### Added

- **`PriceInfo.trialAmount`** — trial period price as a display string, subscription products only. Omit it for a free trial. It requires `metadata.trialDays` on the product and must be lower than `amount`; the API rejects either violation with a 400.
- **`PriceSnapshot`** — the type `CreateCheckoutSessionParams.priceSnapshot` accepts. Same shape as `PriceInfo` without `trialAmount`.

### Changed

- **`CreateCheckoutSessionParams.priceSnapshot` is typed `PriceSnapshot` rather than `PriceInfo`.** A session-level override replaces the regular period price; the trial price comes from the product version locked into the session, so a `trialAmount` passed here would be dropped server-side. Existing calls compile unchanged — the fields `PriceSnapshot` declares are exactly the two `PriceInfo` had before `trialAmount` was added.

## [0.18.0] - 2026-08-08

Customer sessions never reached the API, and webhook retries were rejected as replays.

### Fixed

- **Customer session requests now send `X-Environment`.** A session token carries no environment of its own, so the gateway requires the header next to the Bearer credential and rejects the request with a 400 without it. The header was missing, which made every `client.customer(...)` method unusable: `cancelSubscription`, `cancelOnetimeOrder`, `reactivateSubscription`, `createRefundTicket`, `resubmitRefundTicket`, and `graphql.query`. API Key requests were never affected — the gateway derives their environment from the key.
- **Webhook verification no longer rejects legitimate retries.** The signature timestamp is stamped once, before the first delivery attempt, and retries reuse the original header — so the last retry of a schedule arrives with a timestamp as old as the schedule itself (observed above 31 minutes). Against the old 5-minute window every late retry failed verification as a suspected replay. `verifyWebhook` now allows timestamps up to **45 minutes** old.

### Added

- **`WaffoPancakeConfig.environment`** — `"test"` or `"prod"`, the environment customer sessions operate in.
- **`CustomerSessionOptions`** — second argument to `client.customer(token, options)`, overriding the config for a single session.
- **`VerifyWebhookOptions.futureToleranceMs`** — how far in the future a signature timestamp may be, default `60000` (1 minute). Raise it for a receiving server with known clock skew.

### Changed

- **`client.customer(token)` requires an environment** from either the config or the per-session options, and throws `WaffoPancakeError` (400, `layer: "sdk"`) when neither supplies one. There is no default — guessing would route the call to the other environment. This turns a request that always failed at the gateway into a local error; no working call changes behavior. Migration: add `environment` to your client config, or pass `client.customer(token, { environment: "test" })`.
- `client.buyer(token, options)` (deprecated) accepts and forwards the same options.
- **`VerifyWebhookOptions.toleranceMs` default raised from `300000` to `2700000`, and the window is now asymmetric** — matching the gateway's API Key check, which pairs a wide past-facing window with a tight future-facing one. `toleranceMs` now means "how far in the past"; the future direction is `futureToleranceMs`. `toleranceMs: 0` still disables the check entirely. A captured request stays replayable for longer under the wider window, so keep your handler idempotent on the event `id` — that, not the window, is the real defense.


## [0.17.0] - 2026-08-03

`supportEmail` and `website` were never applied by the update-store endpoint — passing them was silently ignored.

### Removed

- `UpdateStoreParams.supportEmail` and `UpdateStoreParams.website` — the endpoint never wrote these fields, so passing them had no effect. They are derived from ownership verification and are set only by the flows that prove it: email code binding, domain verification, or KYB approval. Both remain readable on `Store`. Migration: drop them from your `stores.update()` calls; a `null` you were passing to "clear" them was never clearing anything.

## [0.16.1] - 2026-07-30

Pre-filling a billing country restricts which payment methods the hosted cashier offers.

### Changed

- `createCheckoutSession` — passing `billingDetail` couples the hosted cashier to the order's billing country: it then offers only that country's payment market and the customer cannot switch. The country that applies is the one on the finished order, not the one you sent; a country outside the payment markets we cover applies no restriction. If the coupled market offers none of your enabled payment methods the order cannot be paid. Omit `billingDetail` to leave the cashier unrestricted. Types unchanged — no code migration.

## [0.16.0] - 2026-07-28

Per-transaction payment method selection on the hosted checkout page.

### Added

- `PaymentMethod` — payment methods offered on the checkout page: `card` / `applepay` / `googlepay` / `wechat`
- `CreateCheckoutSessionParams.includePaymentMethods` — whitelist: offer only these. Every value must be supported by the product type × currency pair, otherwise the request is rejected with a 400.
- `CreateCheckoutSessionParams.excludePaymentMethods` — blacklist: offer everything the currency supports except these. Values the currency does not offer are ignored, so one blacklist can be reused across currencies. Mutually exclusive with `includePaymentMethods`; omit both to offer every method the currency supports.

### Changed

- Currencies outside the payment method matrix are now rejected at checkout session creation (400) instead of falling through to the provider. One-time supports `USD` / `EUR` / `GBP` / `HKD` / `JPY` / `CNY`; subscription supports `USD` / `EUR` / `GBP` / `HKD` / `JPY`. Affects one-time `THB` and subscription `CNY`, neither of which has ever produced a successful charge.
- Both fields require API Key authentication. Store Slug (visitor) sessions ignore them and always offer every method the currency supports — payment method selection is a merchant-side commercial decision (channel fees, settlement terms).

---

## [0.15.0] - 2026-07-27

Notification settings contract update for platform-managed payout notifications.

### Added

- `NotificationSettings.emailUpcomingCharge` — platform-managed toggle for the upcoming-charge reminder email (renewal notice sent before a subscription charge).

### Removed

- **Breaking**: `NotificationSettings.notifyPayoutCompleted` / `notifyPayoutFailed` and their entries in `MerchantWritableNotificationSettings`. Payout result emails are platform-managed and always delivered (merchant-level platform notification) — they have no toggle. The `update-store` endpoint silently drops the legacy keys with a `warnings[]` entry.

## [0.14.0] - 2026-07-18

Adds content-safety prompt scanning for AIGC generation.

### Added

- `client.contentSafety.scanPrompt(params)` — scan a user prompt before AIGC generation; returns a redacted verdict (`action` = allow / review / block, continue only when `allow`). Stateless (prompt text never stored); fails closed to `review` if the safety service is briefly unavailable.
- Types: `ScanPromptParams`, `ScanResult`; enums `ScanAction`, `ScanReasonCode`, `ScanPolicyCategory`, `ScanSemanticMode`, `ScanSemanticStatus`.

## [0.13.0] - 2026-07-17

Adds cashier language selection to checkout sessions.

### Added

- **`CashierLanguage`** — exported union type of the 22 supported checkout cashier languages (IETF BCP 47, e.g. `"en"`, `"pt-BR"`, `"zh-Hant-TW"`).
- **`CreateCheckoutSessionParams.language`** — optional cashier language, forwarded to `create-session`. Sets the hosted checkout page's default language; the customer can still switch it on the page. Omit to let the payment provider infer.

## [0.12.0] - 2026-07-14

Renames the "buyer" persona to "customer" across the SDK's public API — "customer" is the Waffo term for the merchant's end consumer (the session-token JWT role). Old names remain available as deprecated aliases. Wire-level request and webhook field names (`buyerIdentity`, `buyerEmail`, `merchantProvidedBuyerIdentity`) are part of the server contract and are unchanged.

### Changed

- **`client.customer(token)`** — creates the customer self-service session (class `CustomerSession`, previously `BuyerSession`). Same methods: `cancelSubscription()`, `cancelOnetimeOrder()`, `reactivateSubscription()`, `createRefundTicket()`, `resubmitRefundTicket()`, `graphql.query<T>()`.

### Deprecated

- **`client.buyer(token)`** — use `client.customer(token)` instead. Thin wrapper around `client.customer()`, identical behavior; will be removed in a future major version.

## [0.11.0] - 2026-06-05

Aligns Create/Update Product params with backend product-service v2026.6.4: `description` and `successUrl` accept `null` for explicit field clearing (previously only `undefined` / omitted). Backend also tightens `name` to ≤ 64 characters to match the PSP `goodsName` cap — passing a longer name now returns 400.

### Changed

- **`CreateOnetimeProductParams.description` / `successUrl`** — typed `string | null` (was `string`).
- **`UpdateOnetimeProductParams.description` / `successUrl`** — typed `string | null`.
- **`CreateSubscriptionProductParams.description` / `successUrl`** — typed `string | null`.
- **`UpdateSubscriptionProductParams.description` / `successUrl`** — typed `string | null`.

### Migration

If you currently omit `description` / `successUrl` (or pass `undefined`), no change needed — the backend keeps the existing value. To explicitly clear a previously-set value:

```diff
-await client.onetimeProducts.update({ id, description: undefined });   // keeps existing value
+await client.onetimeProducts.update({ id, description: null });        // clears the field
```

Backend also accepts `""` for the same effect; SDK uses `null` as the canonical "clear" sentinel.

Note `name.length` must now be ≤ 64. The backend enforced no limit previously; existing names > 64 chars are rare (production scan found 1 internal test outlier, no real merchant data). New attempts > 64 chars return `400 { errors: [{ message: "name must not exceed 64 characters", layer: "product" }] }`.

## [0.10.0] - 2026-06-01

Expands `NotificationSettings` to the full 19-field schema (8 consumer-email + 11 merchant-notify toggles) and narrows `UpdateStoreParams.notificationSettings` to the merchant-writable subset.

### Added

- **`NotificationSettings`** gains 11 fields aligning with the platform schema:
  - Consumer email (platform-managed): `emailTrialStarted`, `emailTrialEnding`
  - Merchant notify (merchant-writable): `notifySubscriptionCanceled`, `notifySubscriptionEnded`, `notifySubscriptionPastDue`, `notifySubscriptionRenewed`, `notifySubscriptionUncanceled`, `notifySubscriptionUpdated`, `notifyChargeback`, `notifyPayoutCompleted`, `notifyPayoutFailed`
- **`MerchantWritableNotificationSettings`** — new type exposing only the 11 `notify*` toggles. Use this for any merchant-side `update-store` call. `email*` toggles are managed by the PANCAKE platform (admin via DB) and silently dropped if passed to the merchant API.

### Changed

- **`UpdateStoreParams.notificationSettings` narrowed** from `Partial<NotificationSettings>` to `Partial<MerchantWritableNotificationSettings>`. Passing `email*` keys now fails TypeScript compilation rather than being silently dropped at the server.
- README "Update store" example pruned to only show writable `notify*` fields with an explicit comment on the platform-managed `email*` subset.

### Migration

If your `client.stores.update` calls passed any `emailOrderConfirmation` / `emailSubscription*` / `emailTrial*` keys in `notificationSettings`, remove them — these were already being dropped server-side as of v2026.5 (returned as a `warnings[].aiHint`). Only `notify*` keys are merchant-writable.

```diff
 await client.stores.update({
   id: storeId,
   notificationSettings: {
-    emailOrderConfirmation: true,
-    emailSubscriptionCycled: true,
     notifyNewOrders: true,
     notifyNewSubscriptions: false,
+    notifyChargeback: true,
+    notifyPayoutFailed: true,
   },
 });
```

## [0.9.0] - 2026-05-21

Adds flat dual-key external-id fields across write inputs, response entities, and webhook payload. The same field name now appears at every layer (REST request body / REST response / webhook payload / GraphQL).

### Added

- `CreateCheckoutSessionParams.orderMerchantExternalId` — order business identifier (optional, max 128 chars). Inherited by orders, payments, and refunds; surfaces in webhook payload (`data.orderMerchantExternalId`) and GraphQL (`Order.orderMerchantExternalId` / `Payment.orderMerchantExternalId` / `Refund.orderMerchantExternalId`).
- `CreateRefundTicketParams.refundTicketMerchantExternalId` — refund-ticket business identifier (optional, max 128 chars). Inherited by the executed refund record on PSP success; surfaces in webhook payload (`data.refundTicketMerchantExternalId`) and GraphQL (`RefundTicket.refundTicketMerchantExternalId` / `Refund.refundTicketMerchantExternalId`).
- `RefundTicket.refundTicketMerchantExternalId` — response field (immutable across resubmits, max 128 chars).
- `WebhookEventData.orderMerchantExternalId` — present on order/payment events and on refund events (inherited from the related order).
- `WebhookEventData.refundTicketMerchantExternalId` — only present on `refund.*` events; coexists with `orderMerchantExternalId` on the same refund payload.

### Notes

Non-breaking for SDK users — all five new fields are additive. The dual flat key naming is the canonical wire surface from this version onward.

## [0.8.0] - 2026-05-17

### Fixed

- **GraphQL queries actually return data.** Prior versions assumed a double-wrapped envelope (`{data:{data,errors,warnings}}`) and stripped one layer too many, so `result.data` was always `undefined` regardless of what the server returned. The wire is in fact the standard single-layer GraphQL envelope (`{data, errors?, warnings?}`); the SDK now returns it verbatim.
- **GraphQL queries no longer carry `X-Idempotency-Key`.** Queries are read-only; the gateway was caching them for 24h and serving stale snapshots on subsequent identical requests. Side-effect-free queries now hit the live DB on every call.
- **REST `warnings` are no longer dropped.** Every REST action endpoint can return `warnings: Notice[]` (handbook `command-layer.md`); prior `HttpClient.post()` returned only the unwrapped `data` field, throwing away migration `aiHint` notices like `update-store`'s `webhookSettings field ignored → Switch to client.webhooks.add/update/remove`.

### Changed

- **Resource method return types widened** from `Promise<X>` to `Promise<X & { warnings?: Notice[] }>` for every REST action method (`stores`, `storeMerchants`, `onetimeProducts`, `subscriptionProducts`, `subscriptionProductGroups`, `orders`, `checkout.*`, `webhooks.add/update/remove`, `auth.issueSessionToken`, `buyer.cancelSubscription / cancelOnetimeOrder / reactivateSubscription / createRefundTicket / resubmitRefundTicket`). Existing destructuring (`const { store } = await client.stores.create(...)`) keeps working; add `warnings` to the destructure to read advisories.
- **Transport refactored**: `HttpClient.post<T>()` now returns the parsed envelope plus HTTP status (`PostResult<T> = { status, data, errors?, warnings? }`) without throwing on `errors[]`. Throw / unwrap / warnings handling moved to the resource layer via the internal `unwrapAction` helper. GraphQL resources return the envelope verbatim.
- **`GraphQLResource.query` and `BuyerGraphQL.query` pass `noIdempotency: true`** to the transport (suppresses `X-Idempotency-Key`).

### Added

- **`Notice` type** (`{ message, layer, aiHint? }`) — unified shape used by both REST and GraphQL `errors[]` / `warnings[]`. Exported from `index.ts`.
- **`Envelope<T>` / `PostResult<T>` types** — transport-level envelope (and `PostResult` adds HTTP `status`). Exported for advanced callers.
- **`GraphQLResponse.errors[].layer?`** — optional field carrying which service stage produced the error (`"graphql"`, `"gateway"`).
- **`PostOptions.noIdempotency`** — boolean to suppress the `X-Idempotency-Key` header on a per-call basis.
- **README "Warnings (Migration Notices)" section** with REST + GraphQL examples and explicit guidance for LLM/agent consumers to act on `aiHint`.

### Deprecated

- **`ApiError`, `ApiResponse`, `ApiSuccessResponse`, `ApiErrorResponse`** — kept as type aliases for backwards compatibility; prefer `Notice` and the new `Envelope<T>` / `PostResult<T>`.

### Migration

- **Most callers need no changes.** Destructuring (`const { store } = ...`) still works; the new `warnings` field is optional and untouched code ignores it.
- **GraphQL callers**: if you have hacks that read `(result as any).stores` directly (bypassing the broken `result.data`), revert to `result.data.stores` — the bug that motivated the hack is gone.
- **LLM/agent consumers**: read `result.warnings?.[].aiHint` on every action — that's where the platform team puts canonical migration instructions when an API evolves (e.g. `update-store`'s deprecated `webhookSettings` field).
- **Direct `HttpClient.post` consumers** (rare; `HttpClient` is internal but reachable): return type changed from `T` to `PostResult<T>`; access `.data` to get the unwrapped payload, inspect `.errors` / `.warnings` directly. The transport no longer throws on `errors[]`.

## [0.7.0] - 2026-05-11

### Changed

- **`AddWebhookParams.events` / `UpdateWebhookParams.events` / `StoreWebhook.events`** typed as `` `${WebhookEventType}`[] `` instead of `string[]`. Editors now autocomplete the 10 enum values and flag typos at compile time. Runtime behavior unchanged — server still accepts string literals.
- **README webhook examples** use `WebhookEventType.OrderCompleted` enum form instead of raw string literals.

### Added

- **`GraphQLResponse.warnings?[]`** — soft warning envelope emitted when query cost approaches the hard limit (graphql-service `v2026.5.11.3`). Each warning carries `message`, `layer`, and `aiHint` (e.g. `REDUCE_QUERY_SIZE`). Server still returns HTTP 200; the next slightly-larger query may be rejected with 400.
- **`GraphQLResponse.errors[].aiHint?`** — actionable agent hint on error items (e.g. `REDUCE_QUERY_SIZE` when query cost exceeds the hard limit).

### Migration

- TypeScript compile errors in webhook event arrays — import `WebhookEventType` and use enum values (or string literals matching the enum) instead of arbitrary strings. Runtime payload unchanged.
- Client logic reading webhook errors / warnings can now surface `aiHint` to operators or feed it back to LLM agents for self-correction.

## [0.6.0] - 2026-05-07

### BREAKING

- **`UpdateStoreParams.webhookSettings` removed** — webhook configuration is no longer managed through `client.stores.update()`. The legacy single-URL JSONB shape (`testWebhookUrl` / `prodWebhookUrl` / `testEvents` / `prodEvents`) has been replaced by a multi-row `store.store_webhooks` table supporting multiple webhooks and multiple channels per store.
- **`WebhookSettings` type removed** from public exports. Replaced by `StoreWebhook`, `WebhookChannel`, and the new `Add/Update/RemoveWebhookParams` types.
- The server's `update-store` endpoint accepts the legacy `webhookSettings` field for backward compatibility but **ignores it** and returns `200` with a top-level `warnings` array containing `WEBHOOK_SETTINGS_IGNORED` and an `aiHint` describing the migration path. Old SDK calls will silently lose webhook updates — upgrade to use the new methods below.

### Added

- **`client.webhooks.add / update / remove`** — manage webhook endpoints (HTTP / Feishu / Discord / Telegram / Slack) via dedicated mutations.
  - `channel` field selects the payload format. HTTP keeps the existing RSA-signed envelope (no breakage on the merchant consumption side); IM platforms render their native card / embed / attachment formats.
  - `secret` field stores channel-specific credentials (e.g. Telegram `chat_id`).
  - Any valid HTTPS URL accepted; merchant ensures the URL matches the chosen channel.
  - Hard-delete; historical `webhook_deliveries` rows are retained with `storeWebhookId = null` for audit.
- **`StoreWebhook`, `WebhookChannel`, `AddWebhookParams`, `UpdateWebhookParams`, `RemoveWebhookParams`** types exported.

### Migration

- **List webhooks**: query GraphQL `Store.storeWebhooks` (filtered automatically by environment via `test_mode`). The SDK does not expose a `list` method — `client.graphql.query` is the only read path, by design.
- **Create/Update/Delete**: replace `client.stores.update({ id, webhookSettings: {...} })` with `client.webhooks.add({...})` / `update({...})` / `remove({ id })`.

## [0.5.2] - 2026-04-22

### Added

- **MIT LICENSE file** — repository now includes the full MIT license text. `LICENSE` is also included in the npm package via the `files` field.

## [0.5.1] - 2026-04-22

### Added

- **`storeName` in `WebhookEventData`** — webhook payloads now include the store name in `data.storeName`. Always present for all transaction events.

## [0.5.0] - 2026-04-18

### Added

- **Enriched `WebhookEventData`** — webhook payloads now include full transaction chain data. New optional fields organized by section:
  - **Order**: `orderStatus`, `merchantProvidedBuyerIdentity`, `billingDetail`, `orderMetadata`
  - **Amount**: `taxRate`, `taxName`, `subtotal`, `total`
  - **Product**: `productDescription`, `productMetadata`
  - **Payment** (payment events only): `paymentId`, `paymentStatus`, `paymentMethod`, `paymentLast4`, `paymentFailureReason`, `paymentDate`
  - **Subscription** (subscription events only): `billingPeriod`, `currentPeriodStart`, `currentPeriodEnd`, `canceledAt`
  - **Refund** (refund events only): `refundStatus`, `refundReason`, `refundCreatedAt`
- All new fields are optional — existing webhook handlers continue to work without changes.

### Documentation

- **Webhook guide** — updated `WebhookEventData` field reference with sectioned layout and conditional field documentation.
- **README** — expanded webhook verification example showing new fields.

## [0.4.2] - 2026-04-16

### Fixed

- **`merchantId` validated at construction** — `WaffoPancake` constructor now validates that `merchantId` matches `MER_{base62}` format (exactly 22 base62 characters after prefix). Previously, malformed values like `MER_1XdxrN8hqc5jBMAnWvVm1W1` (23 chars) or `merchant-123` were silently accepted, passed through to the gateway, and caused cryptic 500 errors from the database layer. Invalid formats now throw `WaffoPancakeError` (`status: 400`, `layer: "sdk"`) immediately.
- **Short ID regex tightened** — All `validateShortId()` checks (affecting `storeId`, `productId`, `orderId`, `paymentId`, `ticketId`, `merchantId`) now enforce exactly 22 base62 characters after the prefix, matching the server-side format. The previous regex (`/[A-Za-z0-9]+/`) accepted any length.

## [0.4.1] - 2026-04-15

### Changed

- **`RefundTicket.versionData` is now structured** — tightened from `Record<string, unknown> | null` to a new `RefundTicketVersionData | null` type matching the GraphQL `RefundTicketVersionData` shape: `{ reason: string; requestedAmount: RequestedAmount | null }`. Aligns with `waffo-pancake-graphql-service` v2026.04.15.1.

### Added

- **`RefundTicketVersionData`** — exported type. Reuses the existing `RequestedAmount` for the nested amount field.

## [0.4.0] - 2026-04-15

### Breaking Changes

- **`buyerEmail` no longer falls back to `buyerIdentity`** — `checkout.authenticated.create({ buyerIdentity, ... })` used to silently copy `buyerIdentity` into the outgoing `buyerEmail` when the caller omitted `buyerEmail`. It no longer does. `buyerIdentity` is for the JWT (merchant-side buyer identification) and `buyerEmail` is for pre-filling the checkout page's email input; the two fields are fully independent. Migration: if you were passing a non-email `buyerIdentity` (e.g. an internal user ID) and relying on the email input being pre-filled, pass `buyerEmail: user.email` explicitly alongside `buyerIdentity`.

### Changed

- **`AnonymousCheckoutParams` widened to full session params** — now accepts `buyerEmail` and `billingDetail` so merchants can pre-fill the checkout page without issuing a session token. Equivalent to `CreateCheckoutSessionParams`.
- **`AuthenticatedCheckoutParams` restructured** — now extends `CreateCheckoutSessionParams` with a single extra field `buyerIdentity`. Implementation uses destructure-and-forward so `buyerIdentity` can never leak into the create-session payload.

### Documentation

- **JSDoc rewrites** — `IssueSessionTokenParams.buyerIdentity`, `AuthenticatedCheckoutParams.buyerIdentity`, and both checkout wrappers now clearly state that `buyerIdentity` is JWT-only and is never rendered on the checkout page.

## [0.3.4] - 2026-04-14

### Changed

- **Store settings partial update types** — `UpdateStoreParams.webhookSettings`, `notificationSettings`, and `checkoutSettings` now use `Partial<>` types, allowing individual sub-fields to be omitted (kept unchanged) or set to `null` (cleared). Previously all sub-fields were required when passing a settings object.

### Documentation

- **`stores.update()` JSDoc** — Added partial update semantics explanation and example for clearing individual webhook URLs.

## [0.3.2] - 2026-04-10

### Fixed

- **Cloudflare Workers compatibility** — `fetch` is now bound to `globalThis` when no custom `fetch` is provided. Fixes `TypeError: Illegal invocation` in edge runtimes (Cloudflare Workers, Vercel Edge) where unbound `fetch` references lose their `this` context. Affected both `HttpClient` (merchant API Key auth) and `BuyerHttpClient` (session token auth). Users no longer need to pass `{ fetch: globalThis.fetch.bind(globalThis) }` as a workaround.

## [0.3.1] - 2026-04-09

### Changed

- **Product update simplified** — `update()` only modifies provided fields; omitted fields are preserved. `name`, `prices`, and `billingPeriod` (subscription) are now optional.

### Documentation

- **GraphQL type difference warning** — Added warnings in `graphql-guide.md`, `api-reference.md`, and external docs (EN/ZH/JA) clarifying that SDK TypeScript types reflect the REST API shape and differ from GraphQL schema types. Users should always use introspection for GraphQL queries.

## [0.3.0] - 2026-04-09

### Breaking Changes

- **Checkout params simplified** — `storeId` and `productType` removed from `CreateCheckoutSessionParams`, `AnonymousCheckoutParams`, and `AuthenticatedCheckoutParams`. The server now derives both from `productId` automatically. Only `productId` + `currency` are required.
- **`CheckoutSessionProductType` enum removed** — No longer exported. Product type is determined server-side.
- **`IssueSessionTokenParams.storeId` now optional** — Provide either `storeId` or `productId` (at least one required). When `productId` is given, the server derives the store from the product.

### Added

- **`IssueSessionTokenParams.productId`** — New optional field. When provided without `storeId`, the server derives the store from the product.

### Changed

- **`checkout.authenticated.create()`** — Now sends `productId` (instead of `storeId`) to `issue-session-token` endpoint for parallel session token + checkout session creation.

## [0.2.2] - 2026-04-03

### Fixed

- **Checkout idempotency** — Checkout methods (`anonymous.create()`, `authenticated.create()`, `createSession()`) now use time-windowed idempotency keys (60-second window) instead of fully deterministic keys. Previously, identical checkout params always produced the same `X-Idempotency-Key`, causing the gateway to return cached (and potentially expired) sessions. Now, same params within the same minute are still deduped (protects against network retries), but a new key is generated after the window elapses.
- **Timestamp consistency** — `Date.now()` is now called once per request and shared between signature timestamp and idempotency key calculation, eliminating a theoretical edge case where the two could land in different seconds.

### Internal

- **`PostOptions` interface** — Extracted inline `{ idempotencyWindow?: number }` into a named type in `types.ts` (not publicly exported).

## [0.2.1] - 2026-04-02

### Added

- **Client-side input validation** — All resource methods now validate inputs before sending network requests. Checks include: required field presence, Short ID format (`STO_xxx`, `PROD_xxx`, etc.), ISO 4217 currency codes, ISO 3166-1 country codes, display-format amount strings, enum value ranges, and positive integers. Validation errors throw `WaffoPancakeError` with `status: 400` and `layer: "sdk"`, so developers catch them uniformly with API errors.
- **`ErrorLayer.Sdk`** — New `"sdk"` value in the `ErrorLayer` enum for client-side validation errors.

### Fixed

- **Types** — `RefundTicketStatus` enum now includes all 9 statuses: added `UnderReview`, `Returned`, `Cancelled` (previously missing 3 values)
- **Types** — `RefundTicket.currentVersionId` corrected to `string | null` (was `string`)
- **Types** — `RefundTicket.versionNumber` corrected to `number | null` (was `number`)
- **Types** — `RefundTicket.versionData` corrected to `Record<string, unknown> | null` (was non-nullable)
- **Types** — `RefundTicket` now includes `createdAt` and `updatedAt` fields (previously missing)
- **Types** — `PriceInfo`, `Prices`, `WebhookEvent` JSDoc examples corrected from numeric amounts to display-format strings

## [0.2.0] - 2026-04-02

### Added

- **Checkout convenience methods** — `client.checkout.authenticated.create()` and `client.checkout.anonymous.create()` wrap the full checkout flow into a single call. Authenticated mode issues a session token, creates a checkout session, and returns a URL with the token appended as a URL fragment. Anonymous mode creates a session directly.
- **Buyer self-service** — `client.buyer(token)` creates a session-token-authenticated buyer session with methods: `cancelSubscription()`, `cancelOnetimeOrder()`, `reactivateSubscription()`, `createRefundTicket()`, `resubmitRefundTicket()`, and `graphql.query()`.
- **Types** — `AuthenticatedCheckoutParams`, `AuthenticatedCheckoutResult`, `AnonymousCheckoutParams`, `CancelOnetimeOrderParams`, `CancelOnetimeOrderResult`, `ReactivateSubscriptionParams`, `ReactivateSubscriptionResult`, `CreateRefundTicketParams`, `ResubmitRefundTicketParams`, `RefundTicket`, `RequestedAmount`
- **Resources** — `CheckoutAnonymousResource`, `CheckoutAuthenticatedResource`, `BuyerSession`, `BuyerHttpClient`

### Changed

- **Base URL** — Default API endpoint changed from `waffo-pancake-auth-service.vercel.app` to `api.waffo.ai`
- **Package** — `docs/` directory now included in npm package (`files` field)
- **Docs** — `docs/api-reference.md` synced with endpoint docs: fixed `storeId` required status, added `BillingDetail` conditional field rules, fixed price amount format (display string, not integer), added subscription product group UUID note, added Buyer Self-Service section
- **Docs** — `docs/graphql-guide.md` rewritten: corrected query names (`onetimeOrders` / `subscriptionOrders`), added product version queries, exchange rate query, webhook/email delivery log queries, 9 analytics queries (`orderStatistics`, `paymentStatistics`, `productStatistics`, `trendAnalysis`, `distributionAnalysis`, `customerAnalysis`, `taxAnalysis`, `subscriptionAnalysis`, `refundTicketAnalysis`), updated count query list and filter examples
- **Docs** — `docs/webhook-guide.md` fixed `amount` / `taxAmount` type from `number` to `string` (display format), added retry mechanism section with delivery status table
- **README** — Reorganized by use-case priority (checkout → webhooks → buyer self-service → GraphQL → programmatic management), added checkout mode comparison and recommendation rationale

## [0.1.8] - 2026-03-20

### Added

- **Types** — `UpdateStoreParams` adds optional `supportEmail` and `website` fields (`string | null`) with JSDoc
- **Types** — `ErrorLayer` enum adds `Ticket = "ticket"` value

### Changed

- **Resources** — All resource method calls now use explicit generic type parameters (`http.post<T>()`) for improved type safety
- **README** — Corrected Node requirement to "Node >= 20" and build output to "ESM + CJS"

## [0.1.7] - 2026-03-20

### Added

- **Custom webhook public key** — `WaffoPancakeConfig.webhookPublicKey` accepts `string` (shared) or `{ test?, prod? }` (per-environment) to override built-in keys.
- **Multi-level key resolution** — Webhook public key is resolved per environment: `options.publicKey` (per-call) → config key → `WAFFO_WEBHOOK_{TEST|PROD}_PUBLIC_KEY` env var → `WAFFO_WEBHOOK_PUBLIC_KEY` env var → built-in hardcoded key.
- **`client.webhooks.verify()`** — New resource namespace on the client instance. Injects config-level keys into the resolution chain automatically; supports per-call override via `options.publicKey`.
- **`VerifyWebhookOptions.publicKey`** — Per-call override for the standalone `verifyWebhook()` function (highest priority, skips all resolution).
- **`VerifyWebhookOptions.publicKeys`** — Config-level key(s) for the resolution chain (typically injected by `client.webhooks.verify()`).
- **`WebhookPublicKeys` type** — `string | { test?: string; prod?: string }`, exported from the package.
- **Public key normalization** — `normalizePublicKey()` handles the same flexible input formats as `normalizePrivateKey`: literal `\n` from environment variables, Windows `\r\n` line endings, raw base64 without PEM headers, single-line base64, and PKCS#1 (`BEGIN RSA PUBLIC KEY`) format. Applied automatically at every level of the resolution chain.

## [0.1.6] - 2026-03-18

### Changed

- **Types (BREAKING)** — `PriceInfo` removes `taxIncluded` field. Prices now only require `amount` and `taxCategory`. The system internally defaults to tax-exclusive pricing; `taxIncluded` may be re-introduced in a future version.
- **Types (BREAKING)** — `Store` removes `isPublic` field from response type. `UpdateStoreParams` removes `isPublic` field from input type. Store visibility is no longer configurable (defaults to private).

### Migration

Remove `taxIncluded` from all `PriceInfo` / `Prices` objects:

```diff
 const { product } = await client.onetimeProducts.create({
   storeId: "STO_xxx",
   name: "My Product",
   prices: {
-    USD: { amount: 2900, taxIncluded: false, taxCategory: "digital_goods" },
+    USD: { amount: 2900, taxCategory: "digital_goods" },
   },
 });
```

Remove `isPublic` from `stores.update()` calls:

```diff
 const { store } = await client.stores.update({
   id: "STO_xxx",
-  isPublic: true,
   name: "Updated Name",
 });
```

## [0.1.5] - 2026-03-18

### Changed

- **Types** — `CheckoutThemeSettings` removes `checkoutColorTextSecondary` field (7→6 fields). The secondary text color is now derived server-side from `checkoutColorText` and `checkoutColorCard` via color mixing. Merchants only need to configure 5 base color/radius fields; the remaining 7 PSP variables are computed automatically.

### Migration

If your code references `checkoutColorTextSecondary`, remove it. The field is no longer accepted by the API and is silently ignored in stored data.

```diff
 const theme: CheckoutThemeSettings = {
   checkoutLogo: null,
   checkoutColorPrimary: "#6366f1",
   checkoutColorBackground: "#ffffff",
   checkoutColorCard: "#f9fafb",
   checkoutColorText: "#111827",
-  checkoutColorTextSecondary: "#6b7280",
   checkoutBorderRadius: "0.5rem",
 };
```

## [0.1.4] - 2026-03-16

### Changed

- **Types** — `CheckoutSettings` adds `defaultDarkMode: boolean` field to match API response (store create/update)
- **Types** — `CreateCheckoutSessionParams` adds optional `darkMode` field for dark mode override
- **Types** — `CreateCheckoutSessionParams.storeId` changed from optional to required to match API spec

## [0.1.3] - 2026-03-11

### Added

- **Private key normalization** — `privateKey` is automatically normalized at construction time. Accepts literal `\n` from environment variables, Windows `\r\n` line endings, raw base64 without PEM headers, single-line base64, and PKCS#1 (`BEGIN RSA PRIVATE KEY`) format. Invalid or empty keys throw a descriptive error immediately instead of failing on the first API call.
- **Checkout integration guide** in README — Step-by-step instructions (Issue Token → Create Session → Open Checkout Page) with recommendation to open the checkout URL in a new browser tab.

## [0.1.2] - 2026-03-11

### Fixed

- **Signing** — Body hash encoding changed from `hex` to `base64` to match auth-service canonical request format

## [0.1.1] - 2026-03-10

### Changed

- **Build** — Switch from `tsc` to `tsup`, output ESM + CJS dual format
- **Package** — Rename from `@waffo-pancake/sdk` to `@waffo/pancake-ts`
- **CI/CD** — Add GitHub Actions workflow (`ci-cd.yml`) with lint, test, coverage, build, and npm publish on `v*` tag
- **Node** — Minimum Node version raised from 18 to 20 (`@vitest/coverage-v8` requires `node:inspector/promises`)

## [0.1.0] - 2026-03-10

### Added

- **Client** — `WaffoPancake` SDK client with RSA-SHA256 request signing and deterministic idempotency key (`X-Idempotency-Key = SHA256(merchantId:path:body)`)
- **Auth** — `client.auth.issueSessionToken()` for buyer session token issuance
- **Stores** — `client.stores.create()` / `update()` / `delete()` for store management (webhook, notification, checkout settings)
- **Store Merchants** — `client.storeMerchants.add()` / `remove()` / `updateRole()` (endpoints return 501, coming soon)
- **Onetime Products** — `client.onetimeProducts.create()` / `update()` / `publish()` / `updateStatus()` with multi-currency pricing
- **Subscription Products** — `client.subscriptionProducts.create()` / `update()` / `publish()` / `updateStatus()` with billing period support
- **Subscription Product Groups** — `client.subscriptionProductGroups.create()` / `update()` / `delete()` / `publish()` for shared trial and plan switching
- **Orders** — `client.orders.cancelSubscription()` with status machine (pending→canceled, active→canceling)
- **Checkout** — `client.checkout.createSession()` with trial toggle, billing detail, price snapshot, and metadata
- **GraphQL** — `client.graphql.query<T>()` for typed GraphQL queries (Query only, no Mutations)
- **Webhooks** — `verifyWebhook()` with embedded RSA-SHA256 public keys (test/prod), auto environment detection, and replay protection (default 5min tolerance)
- **Error handling** — `WaffoPancakeError` with HTTP status and call-stack-ordered `errors` array
- **Types** — 15 runtime enums, 40+ TypeScript interfaces covering all API resources
- **Engineering** — ESLint 9 (TypeScript ESLint + import order + naming convention + JSDoc), Vitest 4 with v8 coverage, `tsconfig.build.json` for clean `dist/` output
- **Documentation** — Split into focused documents: README (project intro), `docs/api-reference.md` (complete API reference), `docs/graphql-guide.md` (GraphQL usage guide), `docs/webhook-guide.md` (webhook verification guide)
