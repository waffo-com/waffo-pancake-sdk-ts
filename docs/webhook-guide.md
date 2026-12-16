# Webhook Guide

Waffo Pancake sends webhook events to your configured endpoint when payment, subscription, refund, and checkout session state changes occur. The SDK provides `verifyWebhook()` to validate signatures and parse events.

## Overview

- **Algorithm**: RSA-SHA256 with environment-specific key pairs
- **Dual environment**: Test and production use separate key pairs; the SDK resolves the correct key automatically
- **Multi-level key loading**: Config parameter → environment variable → built-in hardcoded key
- **Replay protection**: 45-minute past / 1-minute future timestamp tolerance by default
- **Environment auto-detection**: Tries the production key first, falls back to test

## Signature Verification

```
1. Parse X-Waffo-Signature header → t (timestamp) + v1 (Base64 signature)
2. Build signature input: `${t}.${rawBody}`
3. Verify v1 with RSA-SHA256 using the Waffo public key
4. Check timestamp (default: up to 45 minutes old, up to 1 minute ahead)
```

The timestamp is stamped once, before the first delivery attempt. Retries reuse
the original header, so the final retry of a schedule arrives with a timestamp as
old as the schedule itself — the past-facing window has to cover it. Treat the
window as a bound on how long a captured request stays replayable, not as your
primary defense: every event carries a stable `eventType` + `eventId` pair, and
your handler should be idempotent on it (see [Best Practices](#best-practices)).

## Usage

### Express

```typescript
import { verifyWebhook, WebhookEventType } from "@waffo/pancake-ts";

// IMPORTANT: Use raw body — parsed JSON will break signature verification
app.post("/webhooks", express.raw({ type: "application/json" }), (req, res) => {
  try {
    const event = verifyWebhook(req.body.toString("utf-8"), req.headers["x-waffo-signature"] as string);

    // Respond immediately, process asynchronously
    res.status(200).send("OK");

    // Deduplicate on (event.eventType, event.eventId) — not on event.id
    switch (event.eventType) {
      case WebhookEventType.OrderCompleted:
        console.log(`Order ${event.data.orderId} completed`);
        break;
      case WebhookEventType.SubscriptionActivated:
        console.log(`Subscription activated for ${event.data.buyerEmail}`);
        break;
      case WebhookEventType.SubscriptionCanceled:
        console.log(`Subscription canceled: ${event.data.orderId}`);
        break;
      case WebhookEventType.RefundSucceeded:
        console.log(`Refund ${event.data.amount} ${event.data.currency}`);
        break;
    }
  } catch {
    res.status(401).send("Invalid signature");
  }
});
```

### Next.js App Router

```typescript
import { verifyWebhook } from "@waffo/pancake-ts";

export async function POST(request: Request) {
  const body = await request.text();
  const sig = request.headers.get("x-waffo-signature");

  try {
    const event = verifyWebhook(body, sig);
    // handle event ...
    return new Response("OK");
  } catch {
    return new Response("Invalid signature", { status: 401 });
  }
}
```

### Options

```typescript
// Specify environment explicitly (skip auto-detection)
const event = verifyWebhook(body, sig, { environment: "prod" });

// Disable replay protection (useful for testing)
const event = verifyWebhook(body, sig, { toleranceMs: 0 });

// Custom past-facing tolerance window (10 minutes)
const event = verifyWebhook(body, sig, { toleranceMs: 600000 });

// Loosen the future-facing window for a server with known clock skew
const event = verifyWebhook(body, sig, { futureToleranceMs: 300000 });
```

## Parameters

| Parameter         | Type                          | Description                                                               |
| ----------------- | ----------------------------- | ------------------------------------------------------------------------- |
| `payload`         | `string`                      | Raw request body string (must be unparsed)                                |
| `signatureHeader` | `string \| undefined \| null` | `X-Waffo-Signature` header value (format: `t=<timestamp>,v1=<signature>`) |
| `options`         | `VerifyWebhookOptions`        | Optional configuration                                                    |

### `VerifyWebhookOptions`

| Field               | Type                         | Default            | Description                                                                                                     |
| ------------------- | ---------------------------- | ------------------ | --------------------------------------------------------------------------------------------------------------- |
| `environment`       | `"test" \| "prod"`           | auto-detect        | Which environment's key to resolve. When omitted, tries prod first, then test. Ignored when `publicKey` is set. |
| `toleranceMs`       | `number`                     | `2700000` (45 min) | How far in the past a timestamp may be, in ms. Set to `0` to skip the timestamp check entirely                  |
| `futureToleranceMs` | `number`                     | `60000` (1 min)    | How far in the future a timestamp may be, in ms. Ignored when `toleranceMs` is `0`                              |
| `publicKey`         | `string`                     | —                  | Per-call public key override (highest priority, skips all resolution)                                           |
| `publicKeys`        | `string \| { test?, prod? }` | —                  | Config-level key(s) for the resolution chain. Typically injected automatically by `client.webhooks.verify()`    |

## Dual-Environment Public Key Architecture

Waffo Pancake uses **separate RSA key pairs** for test and production environments. Webhook events from test mode are signed with the test private key; production events are signed with the production private key. The SDK must use the corresponding public key to verify each event.

```
                           ┌──────────────────┐
                           │   Waffo Server    │
                           ├──────────────────┤
                           │ Test Private Key  │──sign──→ test webhook events
                           │ Prod Private Key  │──sign──→ prod webhook events
                           └──────────────────┘
                                    │
                                    ▼
                           ┌──────────────────┐
                           │   Your Server     │
                           │   (SDK verify)    │
                           ├──────────────────┤
                           │ Test Public Key   │──verify──→ test webhook events
                           │ Prod Public Key   │──verify──→ prod webhook events
                           └──────────────────┘
```

When `environment` is specified, the SDK uses only the key for that environment. When omitted, the SDK **auto-detects** by trying the production key first, then falling back to the test key.

### Why Dual Keys?

- **Isolation**: Test and production environments are cryptographically separated. A test key cannot verify a production event and vice versa.
- **Key rotation**: Keys can be rotated independently per environment without affecting the other.
- **Security boundary**: Even if a test private key is compromised, production webhook integrity is unaffected.

## Multi-Level Public Key Resolution

For each environment, the SDK resolves the public key by walking a **6-level fallback chain**. The first non-empty value wins:

```
┌─────────────────────────────────────────────────────────┐
│                     Resolution Chain                     │
│                  (per environment: test/prod)            │
├─────┬───────────────────────────────────────────────────┤
│  1  │  options.publicKey (per-call override)            │ ← highest priority
├─────┼───────────────────────────────────────────────────┤
│  2  │  config.webhookPublicKey[env]                     │
│     │  (WaffoPancakeConfig per-env object key)          │
├─────┼───────────────────────────────────────────────────┤
│  3  │  config.webhookPublicKey (string)                 │
│     │  (WaffoPancakeConfig shared key)                  │
├─────┼───────────────────────────────────────────────────┤
│  4  │  WAFFO_WEBHOOK_TEST_PUBLIC_KEY (test)             │
│     │  WAFFO_WEBHOOK_PROD_PUBLIC_KEY (prod)             │
│     │  (environment variable, per-env)                  │
├─────┼───────────────────────────────────────────────────┤
│  5  │  WAFFO_WEBHOOK_PUBLIC_KEY                         │
│     │  (environment variable, shared)                   │
├─────┼───────────────────────────────────────────────────┤
│  6  │  Built-in hardcoded key                           │ ← default fallback
│     │  (SDK-embedded Waffo public key)                  │
└─────┴───────────────────────────────────────────────────┘
```

### Level 1 — Per-call Override (`options.publicKey`)

The highest priority. When set, the SDK uses this key directly and **skips the entire resolution chain** — config keys, env vars, and built-in keys are all ignored. The `environment` option is also ignored.

```typescript
// Use a specific key for this one call
const event = verifyWebhook(body, sig, {
  publicKey: "-----BEGIN PUBLIC KEY-----\nMIIBIjAN...",
});

// Or via client instance
const event = client.webhooks.verify(body, sig, {
  publicKey: rotatedKey,
});
```

**Use cases**: Key rotation testing, debugging with a known key, temporary override during migration.

### Level 2 — Config Per-Environment Keys (`webhookPublicKey: { test, prod }`)

Pass an object with `test` and/or `prod` fields to `WaffoPancakeConfig.webhookPublicKey`. The SDK picks the key matching the resolved environment.

```typescript
const client = new WaffoPancake({
  merchantId: "MER_xxx",
  privateKey: "...",
  webhookPublicKey: {
    test: process.env.MY_TEST_PUB_KEY!,
    prod: process.env.MY_PROD_PUB_KEY!,
  },
});

// Uses test key
client.webhooks.verify(body, sig, { environment: "test" });

// Uses prod key
client.webhooks.verify(body, sig, { environment: "prod" });

// Auto-detect: tries prod first, then test
client.webhooks.verify(body, sig);
```

You can provide only one environment — the other falls through to env vars or built-in keys:

```typescript
webhookPublicKey: {
  prod: customProdKey,
  // test: not set → falls through to env var → built-in test key
}
```

### Level 3 — Config Shared Key (`webhookPublicKey: string`)

A single string key applies to **both** environments. Useful when you use the same key pair for test and production (e.g., self-hosted deployments).

```typescript
const client = new WaffoPancake({
  merchantId: "MER_xxx",
  privateKey: "...",
  webhookPublicKey: process.env.WAFFO_PUB_KEY!, // used for both test and prod
});
```

### Level 4 — Environment Variables (Per-Environment) ⭐ Recommended Migration Path

When no config key is found, the SDK reads from process environment variables:

| Environment | Variable Name                   |
| ----------- | ------------------------------- |
| test        | `WAFFO_WEBHOOK_TEST_PUBLIC_KEY` |
| prod        | `WAFFO_WEBHOOK_PROD_PUBLIC_KEY` |

> **When built-in hardcoded keys become invalid (e.g., Waffo rotates platform keys, or you migrate to a self-hosted deployment), the minimum-effort fix is to set environment variables. No code changes, no redeployment of application code — just update the env vars in your hosting platform (Vercel, AWS, Docker, etc.) and the SDK picks them up automatically on the next request.**

```bash
# .env, Vercel dashboard, AWS Parameter Store, Docker env, etc.
WAFFO_WEBHOOK_TEST_PUBLIC_KEY="-----BEGIN PUBLIC KEY-----\nMIIBIjAN..."
WAFFO_WEBHOOK_PROD_PUBLIC_KEY="-----BEGIN PUBLIC KEY-----\nMIIBIjAN..."
```

```typescript
// No code changes needed — same code as before
const event = verifyWebhook(body, sig);
// SDK auto-reads from env vars when built-in keys fail to match

// Or via client — also zero code change
const client = new WaffoPancake({
  merchantId: "MER_xxx",
  privateKey: "...",
  // No webhookPublicKey needed — env vars take effect automatically
});
client.webhooks.verify(body, sig, { environment: "prod" });
// → reads WAFFO_WEBHOOK_PROD_PUBLIC_KEY
```

**Migration checklist when hardcoded keys expire:**

1. Obtain the new public keys from the Waffo dashboard or your platform admin
2. Set `WAFFO_WEBHOOK_PROD_PUBLIC_KEY` (and `WAFFO_WEBHOOK_TEST_PUBLIC_KEY` if needed) in your environment
3. Done — no code changes, no package upgrade, no redeployment of application code

### Level 5 — Environment Variable (Shared)

A single env var for both environments:

| Variable Name              | Used for           |
| -------------------------- | ------------------ |
| `WAFFO_WEBHOOK_PUBLIC_KEY` | Both test and prod |

```bash
WAFFO_WEBHOOK_PUBLIC_KEY="-----BEGIN PUBLIC KEY-----\nMIIBIjAN..."
```

### Level 6 — Built-in Hardcoded Keys (Default)

If no custom key is found at any level, the SDK uses its embedded Waffo public keys. These are the official Waffo Pancake platform keys and are the default for most users.

**No configuration required** — this is the zero-config default.

```typescript
// Simplest usage — built-in keys handle everything
const event = verifyWebhook(body, sig);
```

### Resolution Examples

| Scenario            | Config                                | Env Var                               | Result (prod)            |
| ------------------- | ------------------------------------- | ------------------------------------- | ------------------------ |
| Default (no config) | —                                     | —                                     | Built-in prod key        |
| Shared config key   | `webhookPublicKey: "KEY_A"`           | —                                     | `KEY_A`                  |
| Per-env config      | `webhookPublicKey: { prod: "KEY_B" }` | —                                     | `KEY_B`                  |
| Env var only        | —                                     | `WAFFO_WEBHOOK_PROD_PUBLIC_KEY=KEY_C` | `KEY_C`                  |
| Config + env var    | `webhookPublicKey: { prod: "KEY_D" }` | `WAFFO_WEBHOOK_PROD_PUBLIC_KEY=KEY_E` | `KEY_D` (config wins)    |
| Per-call override   | `webhookPublicKey: { prod: "KEY_F" }` | —                                     | `options.publicKey` wins |

## Public Key Formats

All public key inputs at every level (config, env vars, per-call) are automatically **normalized** by the SDK. The following formats are accepted:

| Format                  | Example                                                     | Notes                                   |
| ----------------------- | ----------------------------------------------------------- | --------------------------------------- |
| Standard SPKI PEM       | `-----BEGIN PUBLIC KEY-----\n...\n-----END PUBLIC KEY-----` | Recommended                             |
| PKCS#1 PEM              | `-----BEGIN RSA PUBLIC KEY-----\n...`                       | Also accepted                           |
| Literal `\n` (env vars) | `"-----BEGIN PUBLIC KEY-----\\nMIIB..."`                    | Common in `.env` files and CI secrets   |
| Windows line endings    | `\r\n`                                                      | Converted to `\n`                       |
| Raw base64 (no headers) | `MIIBIjANBgkqhki...`                                        | Wrapped with SPKI headers automatically |
| Single-line base64      | Header + all base64 on one line + footer                    | Re-wrapped to 64-char lines             |

Normalization is applied **on every call** — there is no eager validation at construction time (unlike `privateKey`). Invalid keys produce a descriptive error at verification time.

## Two Verification APIs

### Standalone Function — `verifyWebhook()`

Best for simple setups where you don't need the SDK client. Uses env vars and built-in keys by default.

```typescript
import { verifyWebhook } from "@waffo/pancake-ts";

const event = verifyWebhook(body, sig); // built-in keys
const event = verifyWebhook(body, sig, { environment: "prod" }); // explicit env
const event = verifyWebhook(body, sig, { publicKey: customKey }); // per-call key
```

### Client Instance Method — `client.webhooks.verify()`

Best when you already have a `WaffoPancake` client. Automatically injects config-level keys into the resolution chain.

```typescript
import { WaffoPancake } from "@waffo/pancake-ts";

const client = new WaffoPancake({
  merchantId: "...",
  privateKey: "...",
  webhookPublicKey: {
    test: testKey,
    prod: prodKey,
  },
});

const event = client.webhooks.verify(body, sig); // auto-detect with config keys
const event = client.webhooks.verify(body, sig, { environment: "test" }); // explicit env
const event = client.webhooks.verify(body, sig, { publicKey: oneOff }); // per-call override
```

Both APIs share the same underlying verification logic and resolution chain.

## Event Payload

### `WebhookEvent<T>`

| Field       | Type     | Description                                                                                                                                                                                              |
| ----------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`        | `string` | ID of the entity the event is about (e.g. payment ID; the checkout session ID for `checkout.*`; the complaint ID `DSP_…` for `dispute.*`) — shared by several events, not a deduplication key on its own |
| `timestamp` | `string` | Event timestamp (ISO 8601 UTC)                                                                                                                                                                           |
| `eventType` | `string` | Event type (e.g. `"order.completed"`)                                                                                                                                                                    |
| `eventId`   | `string` | Event key (e.g. payment ID, checkout session ID) — unique per occurrence within an `eventType`; deduplicate on `eventType` + `eventId`                                                                   |
| `storeId`   | `string` | Store ID the event belongs to                                                                                                                                                                            |
| `storeName` | `string` | Store name                                                                                                                                                                                               |
| `mode`      | `string` | Environment (`"test"` or `"prod"`)                                                                                                                                                                       |
| `data`      | `T`      | Event data (defaults to `WebhookEventData`; `checkout.*` events carry `WebhookCheckoutSessionData`; see [Event Types](#event-types) for the other per-event types)                                       |

### `WebhookEventData`

All order, subscription, and refund events include the **Order**, **Amount**, and **Product** sections. Additional sections are conditionally present based on event type. Checkout session events (`checkout.completed`, `checkout.expired`) carry a different shape — see [`WebhookCheckoutSessionData`](#webhookcheckoutsessiondata); so do store domain and dispute events — see [Store Events](#store-events) and [Dispute Events](#dispute-events).

**Order fields** (always present):

| Field                            | Type     | Required | Description                                                                                                                                                                            |
| -------------------------------- | -------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `orderId`                        | `string` | Yes      | Associated order ID                                                                                                                                                                    |
| `orderStatus`                    | `string` | No       | Order status (e.g., `"completed"`, `"active"`, `"canceling"`)                                                                                                                          |
| `buyerEmail`                     | `string` | Yes      | Customer email address                                                                                                                                                                 |
| `merchantProvidedBuyerIdentity`  | `string` | No       | Merchant-provided customer identity from checkout session                                                                                                                              |
| `orderMerchantExternalId`        | `string` | No       | Order business-side identifier set at checkout creation (max 128 chars). Present on order / payment / subscription events and on refund events (inherited from the originating order). |
| `refundTicketMerchantExternalId` | `string` | No       | Refund-ticket business-side identifier set at refund-ticket creation. **Only present on `refund.*` events**; coexists with `orderMerchantExternalId` on the same refund payload.       |
| `currency`                       | `string` | Yes      | Currency code (ISO 4217)                                                                                                                                                               |
| `billingDetail`                  | `object` | No       | Billing/shipping address (structured object)                                                                                                                                           |
| `orderMetadata`                  | `object` | No       | Order-level metadata from checkout session (flat key-value pairs)                                                                                                                      |

**Amount fields** — this event's own figure:

| Field            | Type     | Required | Description                                                                                            |
| ---------------- | -------- | -------- | ------------------------------------------------------------------------------------------------------ |
| `chargedAmount`  | `string` | No       | Amount actually charged, in display format. Payment events only; absent when the channel reported none |
| `refundedAmount` | `string` | No       | Amount actually refunded, in display format. Refund events only; absent when the channel reported none |
| `amount`         | `string` | Yes      | **Deprecated** — see the deprecation table below                                                       |
| `taxAmount`      | `string` | Yes      | **Deprecated** — see the deprecation table below                                                       |
| `taxRate`        | `number` | No       | **Deprecated** — see the deprecation table below                                                       |
| `taxName`        | `string` | No       | **Deprecated** — see the deprecation table below                                                       |
| `subtotal`       | `string` | No       | **Deprecated** — see the deprecation table below                                                       |
| `total`          | `string` | No       | **Deprecated** — see the deprecation table below                                                       |

**Amount fields** — the object this event's figure refers to. Each block is a `WebhookAmountBreakdown` (`total`, `subtotal?`, `taxAmount`, `taxRate?`, `taxName?`, `listTotal?`, `discountAmount?`), and at most one of them appears on a given event:

| Field             | Type                     | Present on                                                                                                              |
| ----------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `listPrice`       | `WebhookAmountBreakdown` | Payment events — the amount expected for this payment, after any discount; the price before the discount is `listTotal` |
| `originalPayment` | `WebhookAmountBreakdown` | Refund events — the amount expected for the payment being refunded, after any discount                                  |
| `planPrice`       | `WebhookAmountBreakdown` | Subscription status events — the plan's list price for the current phase                                                |

**Discounts in the block.** `listPrice` and `originalPayment` carry `listTotal` (price before the discount, tax included) and `discountAmount` (tax-inclusive discount) when the payment was recorded with them; payments recorded before these keys were introduced do not carry them. Without a discount `discountAmount` is zero and `listTotal` equals `total`. With a coupon or promotion code, `total` and `taxAmount` are the discounted amounts expected for that payment while `subtotal` stays the pre-discount amount excluding tax, so `subtotal + taxAmount` does not equal `total` — use `listTotal - discountAmount = total`. On a subscription each payment carries the amounts for its own period: `discountAmount` is zero once the coupon's duration has run out. `planPrice` never carries the two keys; it is always the list price before any discount.

```typescript
const { listPrice } = event.data;
if (listPrice?.discountAmount !== undefined && Number(listPrice.discountAmount) > 0) {
  console.log(`Discounted from ${listPrice.listTotal} to ${listPrice.total}`);
}
```

Alongside the block, refund events carry the same subject as a flat display string:

| Field                   | Type     | Required | Description                                                                                                                                                                                                                                                                                                         |
| ----------------------- | -------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `originalChargedAmount` | `string` | No       | What the payment being refunded actually collected. Refund events only; absent when the channel reported no amount for that payment. Use it as the refundable ceiling — `originalPayment.total` is the amount expected for that payment (after any discount) and refunding up to it is rejected when the two differ |

**Deprecated amount fields.** These six keep being sent and their types do not change, but their meaning drifts across event families, so each has a subject-specific replacement. Removal is no earlier than 12 months away and ships with the next major version.

| Deprecated  | Payment events        | Refund events               | Subscription status events |
| ----------- | --------------------- | --------------------------- | -------------------------- |
| `amount`    | `chargedAmount`       | `refundedAmount`            | `planPrice.total`          |
| `total`     | `listPrice.total`     | `originalPayment.total`     | `planPrice.total`          |
| `subtotal`  | `listPrice.subtotal`  | `originalPayment.subtotal`  | `planPrice.subtotal`       |
| `taxAmount` | `listPrice.taxAmount` | `originalPayment.taxAmount` | `planPrice.taxAmount`      |
| `taxRate`   | `listPrice.taxRate`   | `originalPayment.taxRate`   | `planPrice.taxRate`        |
| `taxName`   | `listPrice.taxName`   | `originalPayment.taxName`   | `planPrice.taxName`        |

On payment events `amount` is the amount actually charged, equal to `chargedAmount`; when the channel reported no amount it falls back to `listPrice.total`, the amount expected for the payment. On every other event its value is unchanged, as are all five other deprecated fields.

**Product fields** (always present):

| Field                | Type     | Required | Description                                                   |
| -------------------- | -------- | -------- | ------------------------------------------------------------- |
| `productName`        | `string` | Yes      | Product name                                                  |
| `productDescription` | `string` | No       | Product description                                           |
| `productMetadata`    | `object` | No       | Product-level metadata set when creating/updating the product |

**Payment fields** (on `order.completed`, `subscription.payment_succeeded`, `refund.succeeded` and `refund.failed`; refunds refer to the original payment):

| Field                  | Type     | Description                                                                           |
| ---------------------- | -------- | ------------------------------------------------------------------------------------- |
| `paymentId`            | `string` | Payment ID                                                                            |
| `paymentStatus`        | `string` | Payment status (e.g., `"succeeded"`, `"failed"`)                                      |
| `paymentMethod`        | `string` | Payment method type (e.g., `"card"`)                                                  |
| `paymentMethodBrand`   | `string` | Optional wallet or card brand, e.g. `"wechatpay"`, `"alipay"`, `"alipayhk"`, `"visa"` |
| `paymentLast4`         | `string` | Last 4 digits of payment instrument                                                   |
| `paymentFailureReason` | `string` | Payment failure reason (present when failed)                                          |
| `paymentDate`          | `string` | Payment date (ISO 8601 date, e.g., `"2026-04-18"`)                                    |
| `paymentTimestamp`     | `string` | When Waffo recorded the payment (ISO 8601 UTC, ms); `paymentDate` is its date part    |

**Subscription fields** — present on the subscription domain events, **not** on `subscription.payment_succeeded`:

| Field                | Type     | Description                                                           |
| -------------------- | -------- | --------------------------------------------------------------------- |
| `billingPeriod`      | `string` | Billing period: `"weekly"`, `"monthly"`, `"quarterly"`, `"yearly"`    |
| `currentPeriodStart` | `string` | Current billing period start date (ISO 8601)                          |
| `currentPeriodEnd`   | `string` | Current billing period end date (ISO 8601)                            |
| `canceledAt`         | `string` | Subscription cancellation timestamp (ISO 8601, present when canceled) |

Which events carry that block:

| Event                                                                                                                                                                                                                                                                                   | Subscription block | `orderStatus` |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ------------- |
| `subscription.activated`, `subscription.renewed`, `subscription.recovered`, `subscription.plan_changed`, `subscription.plan_change_scheduled`, `subscription.plan_change_failed`, `subscription.canceling`, `subscription.uncanceled`, `subscription.canceled`, `subscription.past_due` | Yes                | Yes           |
| `subscription.payment_succeeded`                                                                                                                                                                                                                                                        | No                 | No            |
| `order.completed`, `refund.succeeded`, `refund.failed`                                                                                                                                                                                                                                  | No                 | Yes           |

### Migrating off the subscription fields on `subscription.payment_succeeded`

`subscription.payment_succeeded` is a pure payment event: it describes one charge and carries
no `billingPeriod`, `currentPeriodStart`, `currentPeriodEnd`, `canceledAt` or `orderStatus`.
The subscription's period and status now travel on the subscription domain events only, where
they are written and published inside the same request — so they no longer arrive empty.

If your handler reads any of those five fields off `subscription.payment_succeeded`:

| You used it for                     | Read it from instead                                                                                   |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Extending access after a renewal    | `subscription.renewed` — emitted whenever the current period actually rolls forward                    |
| Detecting the first paid period     | `subscription.activated` — now always carries the full period                                          |
| Knowing the subscription is healthy | `subscription.recovered` — emitted when a retried charge brings a past-due subscription back to active |
| Reading the subscription status     | any subscription domain event (`orderStatus`), or query the order via GraphQL                          |

The renewal receipt itself is unchanged: `subscription.payment_succeeded` still carries the
payment fields (`paymentId`, `paymentStatus`, `amount`, `taxAmount`, …) and `orderId`, so a
handler that only uses those needs no change.

**Refund fields** (present for `refund.succeeded`, `refund.failed`):

| Field             | Type     | Description                               |
| ----------------- | -------- | ----------------------------------------- |
| `refundStatus`    | `string` | Refund status (`"succeeded"`, `"failed"`) |
| `refundReason`    | `string` | Refund reason                             |
| `refundCreatedAt` | `string` | Refund creation timestamp (ISO 8601)      |

**Chargeback fields** (`data.chargeback`, present for `chargeback.filed`, `chargeback.updated`). The rest of `data` describes the disputed payment and its order with the common order and payment fields (`orderId`, `buyerEmail`, `currency`, `amount`, `paymentId`, ...). The payment-event-only amount fields `chargedAmount` and `listPrice` are not included; use `chargeback.disputedAmount` for the disputed amount. Money fields are display strings; `status` and `lifeCycle` are passed through from the payment channel as an open set. Each field is `null` when the channel did not report it.

| Field             | Type             | Description                                                               |
| ----------------- | ---------------- | ------------------------------------------------------------------------- |
| `chargebackId`    | `string \| null` | Chargeback ID (`CHB_xxx`)                                                 |
| `pspChargebackId` | `string \| null` | Chargeback ID assigned by the payment channel                             |
| `lifeCycle`       | `string \| null` | Chargeback cycle (e.g., `"FIRST_CYCLE"`, `"SECOND_CYCLE"`)                |
| `status`          | `string \| null` | Current status as reported by the payment channel                         |
| `previousStatus`  | `string \| null` | Status before the change; the key is only present on `chargeback.updated` |
| `disputedAmount`  | `string \| null` | Disputed amount (display string)                                          |
| `currency`        | `string \| null` | Currency of `disputedAmount`                                              |
| `chargebackFee`   | `string \| null` | Chargeback fee (display string), in `feeCurrency`                         |
| `feeCurrency`     | `string \| null` | Currency of `chargebackFee`                                               |
| `deadline`        | `string \| null` | Deadline to respond (ISO 8601)                                            |

### Store Events

`store.domain_changed` and `store.domain_unbound` describe the store itself: no order, payment or amount fields.

`store.domain_changed` — `WebhookStoreDomainChangedData`:

| Field         | Type             | Description                                                                  |
| ------------- | ---------------- | ---------------------------------------------------------------------------- |
| `storeId`     | `string`         | Store ID (`STO_xxx`)                                                         |
| `storeName`   | `string`         | Store name                                                                   |
| `oldDomain`   | `string \| null` | Verified domain before the change; `null` when the store had no domain bound |
| `newDomain`   | `string \| null` | Domain the store switched to                                                 |
| `effectiveAt` | `string \| null` | When the new domain took effect (ISO 8601)                                   |

`store.domain_unbound` — `WebhookStoreDomainUnboundData`:

| Field       | Type             | Description                                         |
| ----------- | ---------------- | --------------------------------------------------- |
| `storeId`   | `string`         | Store ID (`STO_xxx`)                                |
| `domain`    | `string \| null` | Domain that was unbound                             |
| `unboundAt` | `string \| null` | When the domain was unbound (ISO 8601)              |
| `method`    | `string \| null` | `"merchant"` (the store owner) or `"admin"` (Waffo) |

### `WebhookCheckoutSessionData`

`checkout.completed` and `checkout.expired` describe a checkout session of the one-page checkout, not a payment. They are sent once per session, only for sessions of the one-page checkout, and in addition to the order and subscription events: a completed one-time session also produces `order.completed`, a completed subscription session `subscription.activated`. A session the customer moved back to the legacy checkout produces neither event. The envelope's `id` and `eventId` are both the session ID.

| Field       | Type                             | Required | Description                                                                                                |
| ----------- | -------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------- |
| `sessionId` | `string`                         | Yes      | Checkout session ID (`cs_` + UUID, not a Short ID) — the `sessionId` returned when the session was created |
| `status`    | `"completed" \| "expired"`       | Yes      | Terminal status of the session; matches the event type                                                     |
| `orderId`   | `string \| null`                 | Yes      | Order ID (Short ID, `ORD_...`); `null` when the session expired before an order was created                |
| `recovery`  | `WebhookCheckoutSessionRecovery` | No       | Abandoned-checkout recovery details; absent when the session has nothing to do with a recovery             |

Product, amount, customer, and metadata are not included. On completion, the order's own `order.completed` (one-time) or `subscription.activated` (subscription) event carries the full order details; look the order up by `orderId`.

`recovery` (`WebhookCheckoutSessionRecovery`) appears only when the session takes part in an abandoned-checkout recovery. Each field is present only when it applies — never `null` or `false` — and the object carries no abandonment type, recovery link or customer email:

| Field                     | Type                  | When present                                                                                               |
| ------------------------- | --------------------- | ---------------------------------------------------------------------------------------------------------- |
| `isRecoveredOrder`        | `true`                | `checkout.completed` only: this order completed a recovery (paid on the original or on a recovery session) |
| `recoveredType`           | `"clicked" \| "self"` | With `isRecoveredOrder`: paid after opening a recovery link / paid after the emails without opening a link |
| `isRecoverySession`       | `true`                | The session was opened from a recovery link                                                                |
| `originalSessionId`       | `string`              | With `isRecoverySession`: the original session (`cs_` + UUID)                                              |
| `originalOrderId`         | `string`              | With `isRecoverySession`, when the original session created an order (`ORD_...`)                           |
| `isTransferredToRecovery` | `true`                | `checkout.expired` only: the session ended because the customer opened a recovery link                     |
| `recoverySessionId`       | `string`              | With `isTransferredToRecovery`: the recovery session that took over (`cs_` + UUID)                         |

Pass the type to `verifyWebhook` once the event type is known:

```typescript
import { verifyWebhook, WebhookEventType } from "@waffo/pancake-ts";
import type { WebhookCheckoutSessionData } from "@waffo/pancake-ts";

const event = verifyWebhook<WebhookCheckoutSessionData>(body, sig);
if (event.eventType === WebhookEventType.CheckoutExpired) {
  // the customer did not finish — orderId is null if no order was created
  await markSessionExpired(event.data.sessionId);
}
```

### Dispute Events

`dispute.created`, `dispute.updated` and `dispute.message_received` — `WebhookDisputeEventData` (`{ dispute: WebhookDispute }`). Complaints come from the customer portal (`source: "portal"`) or from a payment channel such as WeChat Pay (`source: "wechat"`). The envelope's `id` is the complaint ID (`DSP_xxx`).

| Field            | Type                    | Description                                                                                                                                  |
| ---------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `disputeId`      | `string`                | Complaint ID (`DSP_xxx`)                                                                                                                     |
| `source`         | `string`                | `"portal"` or `"wechat"`                                                                                                                     |
| `status`         | `string`                | Status when the event occurred: `"open"`, `"in_progress"`, `"waiting_buyer"`, `"pending_refund"`, `"resolved"` or `"closed"`                 |
| `previousStatus` | `string`                | Status before the change; only on `dispute.updated`                                                                                          |
| `escalated`      | `boolean`               | Whether the payment channel has escalated the complaint                                                                                      |
| `category`       | `string \| null`        | Category chosen in the customer portal; `null` for payment channel complaints                                                                |
| `reason`         | `string \| null`        | Reason reported by the payment channel; `null` for portal complaints                                                                         |
| `description`    | `string`                | Complaint text written by the customer (at most 2000 characters)                                                                             |
| `respondBy`      | `string \| null`        | Deadline for the merchant to respond (ISO 8601)                                                                                              |
| `paymentId`      | `string`                | Payment the complaint is about (`PAY_xxx`)                                                                                                   |
| `orderId`        | `string \| null`        | Order of that payment (`ORD_xxx`)                                                                                                            |
| `buyerEmail`     | `string \| null`        | Customer email                                                                                                                               |
| `amount`         | `string \| null`        | Payment amount (display string)                                                                                                              |
| `currency`       | `string \| null`        | Currency of `amount`                                                                                                                         |
| `pspDisputeId`   | `string \| null`        | Complaint ID assigned by the payment channel; `null` for portal complaints                                                                   |
| `message`        | `WebhookDisputeMessage` | Only on `dispute.message_received`: `messageId` (`DMSG_xxx`), `authorType` (`"buyer"` / `"channel"`), `body`, `attachmentCount`, `createdAt` |

Each `dispute.message_received` delivery carries one message; several new messages arrive as one delivery each.

## Event Types

| Enum Value                        | String                               | Trigger                                                                                                         |
| --------------------------------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `OrderCompleted`                  | `order.completed`                    | One-time order first payment succeeded                                                                          |
| `SubscriptionActivated`           | `subscription.activated`             | New subscription activated                                                                                      |
| `SubscriptionPaymentSucceeded`    | `subscription.payment_succeeded`     | Subscription payment succeeded (pure payment event)                                                             |
| `SubscriptionRenewed`             | `subscription.renewed`               | Current billing period rolled forward (renewal)                                                                 |
| `SubscriptionRecovered`           | `subscription.recovered`             | Past-due subscription recovered by a successful retry                                                           |
| `SubscriptionPlanChanged`         | `subscription.plan_changed`          | Plan change took effect (upgrade/downgrade)                                                                     |
| `SubscriptionPlanChangeScheduled` | `subscription.plan_change_scheduled` | Plan change confirmed, effective next billing period                                                            |
| `SubscriptionPlanChangeFailed`    | `subscription.plan_change_failed`    | Plan change did not complete, current plan stays in effect                                                      |
| `SubscriptionCanceling`           | `subscription.canceling`             | Customer initiated cancellation (expires at end of billing period)                                              |
| `SubscriptionUncanceled`          | `subscription.uncanceled`            | Customer withdrew cancellation request                                                                          |
| `SubscriptionCanceled`            | `subscription.canceled`              | Subscription fully terminated                                                                                   |
| `SubscriptionPastDue`             | `subscription.past_due`              | Renewal payment failed (past due)                                                                               |
| `RefundSucceeded`                 | `refund.succeeded`                   | Refund completed successfully                                                                                   |
| `RefundFailed`                    | `refund.failed`                      | Refund failed                                                                                                   |
| `CheckoutCompleted`               | `checkout.completed`                 | Checkout session completed — its one-time order was paid or its subscription activated (one-page checkout only) |
| `CheckoutExpired`                 | `checkout.expired`                   | Checkout session expired without completing (one-page checkout only)                                            |
| `ChargebackFiled`                 | `chargeback.filed`                   | New chargeback case filed against a payment (including a second-cycle case)                                     |
| `ChargebackUpdated`               | `chargeback.updated`                 | Chargeback status changed                                                                                       |
| `StoreDomainChanged`              | `store.domain_changed`               | Store's verified domain replaced after review                                                                   |
| `StoreDomainUnbound`              | `store.domain_unbound`               | Store's domain unbound                                                                                          |
| `DisputeCreated`                  | `dispute.created`                    | Customer complaint became visible to the merchant                                                               |
| `DisputeUpdated`                  | `dispute.updated`                    | Complaint status changed                                                                                        |
| `DisputeMessageReceived`          | `dispute.message_received`           | Complaint received a new message from the customer or the payment channel                                       |

Type argument for `verifyWebhook<T>()` / `client.webhooks.verify<T>()` per event:

| Events                                                           | `data` type                     |
| ---------------------------------------------------------------- | ------------------------------- |
| `order.*`, `subscription.*`, `refund.*`, `chargeback.*`          | `WebhookEventData`              |
| `store.domain_changed`                                           | `WebhookStoreDomainChangedData` |
| `store.domain_unbound`                                           | `WebhookStoreDomainUnboundData` |
| `checkout.completed`, `checkout.expired`                         | `WebhookCheckoutSessionData`    |
| `dispute.created`, `dispute.updated`, `dispute.message_received` | `WebhookDisputeEventData`       |

## Key Rotation & Migration

### Scenario: Built-in hardcoded keys are no longer valid

This can happen when Waffo rotates its platform key pair, or when you switch to a self-hosted deployment with custom keys.

**Minimum-effort fix — set environment variables (zero code change):**

```bash
# Just add these to your hosting environment:
WAFFO_WEBHOOK_PROD_PUBLIC_KEY="-----BEGIN PUBLIC KEY-----\nMIIBIjAN..."
WAFFO_WEBHOOK_TEST_PUBLIC_KEY="-----BEGIN PUBLIC KEY-----\nMIIBIjAN..."
```

The SDK automatically checks env vars before falling back to hardcoded keys. Your existing `verifyWebhook(body, sig)` or `client.webhooks.verify(body, sig)` calls continue to work without any code change.

### Scenario: Gradual key rotation

When rotating keys, the old key remains valid for a transition period:

```typescript
// During transition: both old and new keys work
// The SDK auto-detect tries multiple keys, so both will be accepted

// After transition: update the env var to the new key
// Old signed events will fail verification — this is expected
```

### Choosing the right level

| Situation                   | Recommended Level  | Why                                     |
| --------------------------- | ------------------ | --------------------------------------- |
| Standard Waffo Pancake user | Level 6 (default)  | Built-in keys just work, zero config    |
| Built-in keys expired       | Level 4 (env var)  | No code changes, set env var and done   |
| Self-hosted deployment      | Level 2/3 (config) | Custom keys are part of your app config |
| Testing a new key           | Level 1 (per-call) | One-off override, no permanent change   |
| CI/CD with different keys   | Level 4 (env var)  | Each environment sets its own env var   |

## Retry Mechanism

When delivery fails (non-2xx response or timeout), the system automatically retries using **exponential backoff** (managed by the underlying message queue). Default: 3 retries.

| Delivery Status | Description                               |
| --------------- | ----------------------------------------- |
| `pending`       | Created, waiting for delivery or retrying |
| `success`       | Delivery successful (server returned 2xx) |
| `failed`        | All retries exhausted, final failure      |

You can view each delivery's status, HTTP status code, and response content in the dashboard's Webhook logs.

> **Note**: The same business event (same `eventType` + `eventId`) creates only one delivery record and won't be duplicated. However, the same delivery may arrive multiple times due to retries — always deduplicate on `eventType` + `eventId`. Don't deduplicate on `event.id` alone: it identifies the entity the event is about, not the occurrence — every `dispute.*` event for one complaint carries the same `event.id` (the complaint ID `DSP_…`), so keying on it would drop that complaint's later status changes and messages.

## Best Practices

1. **Respond quickly** — Return 200 immediately and process the event asynchronously. Waffo retries on timeout.
2. **Deduplicate** — Use `eventType` + `eventId` as the idempotency key to handle redeliveries. `event.id` is the entity ID and repeats across events (all `dispute.*` events of one complaint share it), so it is not a deduplication key on its own.
3. **Verify all events** — Always call `verifyWebhook()` before processing. Never trust unverified payloads.
4. **Use raw body** — The signature is computed over the raw request body. Parsing JSON first will break verification.
5. **Specify environment when known** — If your endpoint only receives test or prod events, pass `{ environment: "test" }` or `{ environment: "prod" }` to skip unnecessary key attempts and get clearer error messages.
6. **Use env vars for secrets** — Prefer `WAFFO_WEBHOOK_PROD_PUBLIC_KEY` env vars over hardcoding keys in source code. The SDK reads them automatically.
7. **Key rotation** — During rotation, temporarily use `options.publicKey` per-call to test the new key, then update config/env vars once confirmed.
