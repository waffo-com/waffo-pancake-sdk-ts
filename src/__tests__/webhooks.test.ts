import { createSign, generateKeyPairSync } from "node:crypto";

import { afterEach, describe, expect, it, vi } from "vitest";

import { WaffoPancake } from "../client.js";
import { WaffoPancakeError } from "../errors.js";
import { WebhookEventType } from "../types.js";
import { verifyWebhook } from "../webhooks.js";

import type {
  WebhookAmountBreakdown,
  WebhookCheckoutSessionData,
  WebhookDispute,
  WebhookDisputeEventData,
  WebhookEventData,
  WebhookStoreDomainChangedData,
  WebhookStoreDomainUnboundData,
} from "../types.js";

describe("WebhookEventType", () => {
  it("should list exactly the event types the platform delivers, in order", () => {
    expect(Object.values(WebhookEventType)).toEqual([
      "order.completed",
      "subscription.activated",
      "subscription.payment_succeeded",
      "subscription.renewed",
      "subscription.recovered",
      "subscription.plan_changed",
      "subscription.plan_change_scheduled",
      "subscription.plan_change_failed",
      "subscription.canceling",
      "subscription.uncanceled",
      "subscription.canceled",
      "subscription.past_due",
      "refund.succeeded",
      "refund.failed",
      "checkout.completed",
      "checkout.expired",
      "chargeback.filed",
      "chargeback.updated",
      "store.domain_changed",
      "store.domain_unbound",
      "dispute.created",
      "dispute.updated",
      "dispute.message_received",
    ]);
  });
});

describe("verifyWebhook", () => {
  describe("header validation", () => {
    it("should throw on missing signature header", () => {
      expect(() => verifyWebhook("{}", null)).toThrow("Missing X-Waffo-Signature header");
    });

    it("should throw on undefined signature header", () => {
      expect(() => verifyWebhook("{}", undefined)).toThrow("Missing X-Waffo-Signature header");
    });

    it("should throw on empty string signature header", () => {
      expect(() => verifyWebhook("{}", "")).toThrow("Missing X-Waffo-Signature header");
    });

    it("should throw on malformed header without t", () => {
      expect(() => verifyWebhook("{}", "v1=abc123")).toThrow("Malformed X-Waffo-Signature header");
    });

    it("should throw on malformed header without v1", () => {
      expect(() => verifyWebhook("{}", "t=123456")).toThrow("Malformed X-Waffo-Signature header");
    });

    it("should throw on completely invalid header", () => {
      expect(() => verifyWebhook("{}", "garbage")).toThrow("Malformed X-Waffo-Signature header");
    });
  });

  describe("replay protection", () => {
    it("should throw on stale timestamp", () => {
      const staleTs = (Date.now() - 60 * 60 * 1000).toString(); // 60 min ago
      const header = `t=${staleTs},v1=dummysig`;

      expect(() => verifyWebhook("{}", header)).toThrow("tolerance window");
    });

    it("should accept a timestamp from within the retry schedule", () => {
      const retryTs = (Date.now() - 31 * 60 * 1000).toString(); // last retry of a 31-min schedule
      const header = `t=${retryTs},v1=dummysig`;

      // Passes the timestamp check, then fails on signature verification
      expect(() => verifyWebhook("{}", header)).toThrow("Invalid webhook signature");
    });

    it("should throw on a timestamp too far in the future", () => {
      const futureTs = (Date.now() + 5 * 60 * 1000).toString(); // 5 min ahead
      const header = `t=${futureTs},v1=dummysig`;

      expect(() => verifyWebhook("{}", header)).toThrow("tolerance window");
    });

    it("should tolerate small clock skew ahead of now", () => {
      const skewedTs = (Date.now() + 30 * 1000).toString(); // 30s ahead, within the 60s window
      const header = `t=${skewedTs},v1=dummysig`;

      expect(() => verifyWebhook("{}", header)).toThrow("Invalid webhook signature");
    });

    it("should honor a custom futureToleranceMs", () => {
      const futureTs = (Date.now() + 5 * 60 * 1000).toString();
      const header = `t=${futureTs},v1=dummysig`;

      expect(() => verifyWebhook("{}", header, { futureToleranceMs: 10 * 60 * 1000 })).toThrow("Invalid webhook signature");
    });

    it("should throw on invalid timestamp", () => {
      const header = "t=not-a-number,v1=dummysig";

      expect(() => verifyWebhook("{}", header)).toThrow("Invalid timestamp");
    });

    it("should skip replay check when toleranceMs is 0", () => {
      const staleTs = "1000000000"; // very old
      const header = `t=${staleTs},v1=dummysig`;

      // Will fail on signature verification, not timestamp
      expect(() => verifyWebhook("{}", header, { toleranceMs: 0 })).toThrow("Invalid webhook signature");
    });
  });

  describe("signature verification", () => {
    it("should reject invalid signature with auto-detect", () => {
      const ts = Date.now().toString();
      const header = `t=${ts},v1=invalidsignaturedata`;

      expect(() => verifyWebhook("{}", header)).toThrow("Invalid webhook signature");
    });

    it("should reject invalid signature with explicit test environment", () => {
      const ts = Date.now().toString();
      const header = `t=${ts},v1=invalidsignaturedata`;

      expect(() => verifyWebhook("{}", header, { environment: "test" })).toThrow("Invalid webhook signature (test key)");
    });

    it("should reject invalid signature with explicit prod environment", () => {
      const ts = Date.now().toString();
      const header = `t=${ts},v1=invalidsignaturedata`;

      expect(() => verifyWebhook("{}", header, { environment: "prod" })).toThrow("Invalid webhook signature (prod key)");
    });
  });

  describe("end-to-end with known keys", () => {
    // Generate a test key pair to validate the full verification flow
    const { publicKey, privateKey } = generateKeyPairSync("rsa", {
      modulusLength: 2048,
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
    });

    function signPayload(ts: string, payload: string): string {
      const signer = createSign("RSA-SHA256");
      signer.update(`${ts}.${payload}`);
      return signer.sign(privateKey, "base64");
    }

    it("should reject signature from unknown key pair", () => {
      const event = {
        id: "evt_123",
        timestamp: "2026-03-10T08:30:00.000Z",
        eventType: "order.completed",
        eventId: "PAY_456",
        storeId: "store_789",
        mode: "prod",
        data: {
          orderId: "order_abc",
          buyerEmail: "test@example.com",
          currency: "USD",
          amount: "29.00",
          taxAmount: "2.90",
          productName: "Pro Plan",
        },
      };

      const payload = JSON.stringify(event);
      const ts = Date.now().toString();
      const v1 = signPayload(ts, payload);
      const header = `t=${ts},v1=${v1}`;

      // Should fail because our test key pair is not the embedded one
      expect(() => verifyWebhook(payload, header)).toThrow("Invalid webhook signature");
    });

    it("should verify signature with custom publicKey option", () => {
      const event = {
        id: "evt_custom_1",
        timestamp: "2026-03-10T08:30:00.000Z",
        eventType: "order.completed",
        eventId: "PAY_789",
        storeId: "store_abc",
        mode: "prod",
        data: { orderId: "order_xyz", buyerEmail: "a@b.com", currency: "USD", amount: "1.00", taxAmount: "0.10", productName: "Test" },
      };

      const payload = JSON.stringify(event);
      const ts = Date.now().toString();
      const v1 = signPayload(ts, payload);
      const header = `t=${ts},v1=${v1}`;

      const result = verifyWebhook(payload, header, { publicKey: publicKey as string });
      expect(result.id).toBe("evt_custom_1");
      expect(result.eventType).toBe("order.completed");
    });

    it("should expose listTotal / discountAmount on a discounted amount block", () => {
      const listPrice: WebhookAmountBreakdown = {
        total: "86.40",
        subtotal: "99.99",
        taxAmount: "6.40",
        taxRate: 8,
        taxName: "JCT",
        listTotal: "107.99",
        discountAmount: "21.59",
      };
      const event = {
        id: "evt_discount_1",
        timestamp: "2026-10-19T08:30:00.000Z",
        eventType: "order.completed",
        eventId: "PAY_disc",
        storeId: "STO_abc",
        mode: "test",
        data: {
          orderId: "ORD_disc",
          buyerEmail: "a@b.com",
          currency: "USD",
          amount: "86.40",
          taxAmount: "6.40",
          productName: "Pro",
          listPrice,
        },
      };

      const payload = JSON.stringify(event);
      const ts = Date.now().toString();
      const header = `t=${ts},v1=${signPayload(ts, payload)}`;

      const result = verifyWebhook<WebhookEventData>(payload, header, { publicKey: publicKey as string });
      const block = result.data.listPrice;
      expect(block?.listTotal).toBe("107.99");
      expect(block?.discountAmount).toBe("21.59");
      expect(Number(block?.listTotal) - Number(block?.discountAmount)).toBeCloseTo(Number(block?.total), 2);
    });

    it("should leave listTotal / discountAmount absent on a block recorded without them", () => {
      const event = {
        id: "evt_discount_2",
        eventType: "refund.succeeded",
        data: { originalPayment: { total: "4.08", subtotal: "3.20", taxAmount: "0.88" } },
      };

      const payload = JSON.stringify(event);
      const ts = Date.now().toString();
      const header = `t=${ts},v1=${signPayload(ts, payload)}`;

      const result = verifyWebhook<WebhookEventData>(payload, header, { publicKey: publicKey as string });
      expect(result.data.originalPayment).not.toHaveProperty("listTotal");
      expect(result.data.originalPayment).not.toHaveProperty("discountAmount");
    });

    it.each(["wechatpay", "alipay", "alipayhk", "visa", "future_wallet", undefined])(
      "should preserve optional paymentMethodBrand %s without requiring paymentMethod",
      (brand) => {
        const data: WebhookEventData = {
          orderId: "ORD_brand",
          paymentId: "PAY_brand",
          buyerEmail: "a@b.com",
          currency: "USD",
          amount: "10.00",
          taxAmount: "0.00",
          productName: "Pro",
          ...(brand === undefined ? {} : { paymentMethodBrand: brand }),
        };
        const payload = JSON.stringify({ id: "PAY_brand", eventType: "order.completed", data });
        const ts = Date.now().toString();
        const header = `t=${ts},v1=${signPayload(ts, payload)}`;

        const result = verifyWebhook<WebhookEventData>(payload, header, { publicKey: publicKey as string });
        expect(result.data.paymentMethodBrand).toBe(brand);
        expect(result.data).not.toHaveProperty("paymentMethod");
        if (brand === undefined) expect(result.data).not.toHaveProperty("paymentMethodBrand");
      },
    );

    describe("dispute events", () => {
      const baseDispute: WebhookDispute = {
        disputeId: "DSP_7n2KqLs",
        source: "wechat",
        status: "open",
        escalated: false,
        category: null,
        reason: "Item not received",
        description: "I paid but never got access.",
        respondBy: "2026-11-28T08:00:00.000Z",
        paymentId: "PAY_5xK9mRt",
        orderId: "ORD_3hBfDe",
        buyerEmail: "buyer@example.com",
        amount: "19.99",
        currency: "CNY",
        pspDisputeId: "200000020251125000001",
      };

      const cases: Array<[WebhookEventType, WebhookDispute]> = [
        [WebhookEventType.DisputeCreated, baseDispute],
        [WebhookEventType.DisputeUpdated, { ...baseDispute, status: "in_progress", previousStatus: "open", escalated: true }],
        [
          WebhookEventType.DisputeMessageReceived,
          {
            ...baseDispute,
            message: {
              messageId: "DMSG_9pQr",
              authorType: "buyer",
              body: "Any update?",
              attachmentCount: 2,
              createdAt: "2026-11-25T09:00:00.000Z",
            },
          },
        ],
      ];

      it.each(cases)("should verify %s and expose a typed data.dispute", (eventType, dispute) => {
        const payload = JSON.stringify({
          id: dispute.disputeId,
          timestamp: "2026-11-25T09:00:01.000Z",
          eventType,
          eventId: `${dispute.disputeId}-2026-11-25T09:00:00.000Z`,
          storeId: "STO_2aUyqj",
          storeName: "My Store",
          mode: "test",
          data: { dispute },
        });
        const ts = Date.now().toString();
        const header = `t=${ts},v1=${signPayload(ts, payload)}`;

        const event = verifyWebhook<WebhookDisputeEventData>(payload, header, { publicKey: publicKey as string });
        expect(event.eventType).toBe(eventType);
        expect(event.id).toBe("DSP_7n2KqLs");
        expect(event.data.dispute).toEqual(dispute);
        expect(event.data.dispute.escalated).toBe(eventType === WebhookEventType.DisputeUpdated);
        if (eventType === WebhookEventType.DisputeUpdated) {
          expect(event.data.dispute.previousStatus).toBe("open");
        } else {
          expect(event.data.dispute).not.toHaveProperty("previousStatus");
        }
        if (eventType === WebhookEventType.DisputeMessageReceived) {
          expect(event.data.dispute.message?.messageId).toBe("DMSG_9pQr");
          expect(event.data.dispute.message?.attachmentCount).toBe(2);
        } else {
          expect(event.data.dispute).not.toHaveProperty("message");
        }
      });

      it("should verify the same dispute payload through client.webhooks.verify", () => {
        const payload = JSON.stringify({ id: "DSP_x", eventType: "dispute.created", mode: "prod", data: { dispute: baseDispute } });
        const ts = Date.now().toString();
        const header = `t=${ts},v1=${signPayload(ts, payload)}`;
        const client = new WaffoPancake({
          merchantId: "MER_0000000000000000000000",
          privateKey: privateKey as string,
          webhookPublicKey: publicKey as string,
        });

        const event = client.webhooks.verify<WebhookDisputeEventData>(payload, header);
        expect(event.data.dispute.source).toBe("wechat");
        expect(event.data.dispute.pspDisputeId).toBe("200000020251125000001");
      });
    });

    it("should expose data.chargeback on chargeback.updated", () => {
      const payload = JSON.stringify({
        id: "CHB_1",
        eventType: "chargeback.updated",
        data: {
          orderId: "ORD_1",
          buyerEmail: "a@b.com",
          currency: "USD",
          amount: "10.00",
          taxAmount: "0.00",
          productName: "Pro",
          chargeback: {
            chargebackId: "CHB_1",
            pspChargebackId: "psp-1",
            lifeCycle: "FIRST_CYCLE",
            status: "WON",
            previousStatus: "UNDER_REVIEW",
            disputedAmount: "10.00",
            currency: "USD",
            chargebackFee: "15.00",
            feeCurrency: "USD",
            deadline: "2026-12-01T00:00:00.000Z",
          },
        },
      });
      const ts = Date.now().toString();
      const header = `t=${ts},v1=${signPayload(ts, payload)}`;

      const event = verifyWebhook<WebhookEventData>(payload, header, { publicKey: publicKey as string });
      expect(event.data.chargeback?.previousStatus).toBe("UNDER_REVIEW");
      expect(event.data.chargeback?.disputedAmount).toBe("10.00");
    });

    it("should expose the store-level domain data shapes", () => {
      const sign = (body: unknown): [string, string] => {
        const payload = JSON.stringify(body);
        const ts = Date.now().toString();
        return [payload, `t=${ts},v1=${signPayload(ts, payload)}`];
      };
      const opts = { publicKey: publicKey as string };

      const changed = verifyWebhook<WebhookStoreDomainChangedData>(
        ...sign({
          eventType: "store.domain_changed",
          data: {
            storeId: "STO_1",
            storeName: "S",
            oldDomain: null,
            newDomain: "shop.example.com",
            effectiveAt: "2026-11-25T00:00:00.000Z",
          },
        }),
        opts,
      );
      expect(changed.data.oldDomain).toBeNull();
      expect(changed.data.newDomain).toBe("shop.example.com");

      const unbound = verifyWebhook<WebhookStoreDomainUnboundData>(
        ...sign({
          eventType: "store.domain_unbound",
          data: { storeId: "STO_1", domain: "shop.example.com", unboundAt: "2026-11-25T00:00:00.000Z", method: "admin" },
        }),
        opts,
      );
      expect(unbound.data.method).toBe("admin");
    });

    it("should parse a checkout.completed event with the session and its order", () => {
      const data: WebhookCheckoutSessionData = {
        sessionId: "cs_3f2b9c1e-7a4d-4e8b-9c21-5d6f0a1b2c3d",
        status: "completed",
        orderId: "ORD_5xK9mRtYvWnPqLsJ3hBfDe",
      };
      const event = {
        id: data.sessionId,
        timestamp: "2026-11-15T08:00:00.000Z",
        eventType: "checkout.completed",
        eventId: data.sessionId,
        storeId: "STO_2aUyqjCzEIiEcYMKj7TZtw",
        storeName: "My Store",
        mode: "prod",
        data,
      };

      const payload = JSON.stringify(event);
      const ts = Date.now().toString();
      const header = `t=${ts},v1=${signPayload(ts, payload)}`;

      const result = verifyWebhook<WebhookCheckoutSessionData>(payload, header, { publicKey: publicKey as string });
      expect(result.eventType).toBe(WebhookEventType.CheckoutCompleted);
      expect(result.id).toBe(result.data.sessionId);
      expect(result.eventId).toBe(result.data.sessionId);
      expect(result.data).toEqual(data);
    });

    it("should parse a checkout.completed event carrying recovery details", () => {
      const data: WebhookCheckoutSessionData = {
        sessionId: "cs_9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d",
        status: "completed",
        orderId: "ORD_5xK9mRtYvWnPqLsJ3hBfDe",
        recovery: {
          isRecoveredOrder: true,
          recoveredType: "clicked",
          isRecoverySession: true,
          originalSessionId: "cs_3f2b9c1e-7a4d-4e8b-9c21-5d6f0a1b2c3d",
          originalOrderId: "ORD_2pQwErTyUiOpAsDfGhJkL0",
        },
      };
      const payload = JSON.stringify({ id: data.sessionId, eventType: "checkout.completed", eventId: data.sessionId, mode: "prod", data });
      const ts = Date.now().toString();
      const header = `t=${ts},v1=${signPayload(ts, payload)}`;

      const result = verifyWebhook<WebhookCheckoutSessionData>(payload, header, { publicKey: publicKey as string });
      expect(result.data.recovery?.recoveredType).toBe("clicked");
      expect(result.data.recovery?.originalSessionId).toBe("cs_3f2b9c1e-7a4d-4e8b-9c21-5d6f0a1b2c3d");
      expect(result.data).toEqual(data);
    });

    it("should parse a checkout.expired event without an order", () => {
      const data: WebhookCheckoutSessionData = {
        sessionId: "cs_9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d",
        status: "expired",
        orderId: null,
      };
      const payload = JSON.stringify({ id: data.sessionId, eventType: "checkout.expired", eventId: data.sessionId, mode: "test", data });
      const ts = Date.now().toString();
      const header = `t=${ts},v1=${signPayload(ts, payload)}`;

      const result = verifyWebhook<WebhookCheckoutSessionData>(payload, header, { publicKey: publicKey as string });
      expect(result.eventType).toBe(WebhookEventType.CheckoutExpired);
      expect(result.data).toEqual({ sessionId: data.sessionId, status: "expired", orderId: null });
    });

    it("should reject invalid signature with custom publicKey", () => {
      const payload = JSON.stringify({ id: "evt_bad" });
      const ts = Date.now().toString();
      const header = `t=${ts},v1=invalidsig`;

      expect(() => verifyWebhook(payload, header, { publicKey: publicKey as string })).toThrow("Invalid webhook signature (custom key)");
    });

    it("should verify with raw base64 public key (no PEM headers)", () => {
      const event = { id: "evt_raw_b64", eventType: "order.completed", data: {} };
      const payload = JSON.stringify(event);
      const ts = Date.now().toString();
      const v1 = signPayload(ts, payload);
      const header = `t=${ts},v1=${v1}`;

      // Strip PEM headers to get raw base64
      const rawBase64 = (publicKey as string)
        .replace(/-----BEGIN PUBLIC KEY-----/g, "")
        .replace(/-----END PUBLIC KEY-----/g, "")
        .replace(/\s+/g, "");

      const result = verifyWebhook(payload, header, { publicKey: rawBase64 });
      expect(result.id).toBe("evt_raw_b64");
    });

    it("should verify with literal \\n in public key", () => {
      const event = { id: "evt_literal_nl", eventType: "order.completed", data: {} };
      const payload = JSON.stringify(event);
      const ts = Date.now().toString();
      const v1 = signPayload(ts, payload);
      const header = `t=${ts},v1=${v1}`;

      // Replace real newlines with literal \n
      const literalNewlines = (publicKey as string).trim().replace(/\n/g, "\\n");

      const result = verifyWebhook(payload, header, { publicKey: literalNewlines });
      expect(result.id).toBe("evt_literal_nl");
    });

    it("should ignore environment option when publicKey is provided", () => {
      const event = { id: "evt_env_override", eventType: "order.completed", data: {} };
      const payload = JSON.stringify(event);
      const ts = Date.now().toString();
      const v1 = signPayload(ts, payload);
      const header = `t=${ts},v1=${v1}`;

      // environment: "prod" should be ignored, custom key used instead
      const result = verifyWebhook(payload, header, { publicKey: publicKey as string, environment: "prod" });
      expect(result.id).toBe("evt_env_override");
    });
  });

  describe("publicKeys config (multi-level fallback)", () => {
    // Two separate key pairs for test/prod simulation
    const testKeyPair = generateKeyPairSync("rsa", {
      modulusLength: 2048,
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
    });
    const prodKeyPair = generateKeyPairSync("rsa", {
      modulusLength: 2048,
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
    });

    function signWith(privateKey: string, ts: string, payload: string): string {
      const signer = createSign("RSA-SHA256");
      signer.update(`${ts}.${payload}`);
      return signer.sign(privateKey, "base64");
    }

    it("should use publicKeys string for any environment", () => {
      const payload = JSON.stringify({ id: "evt_shared" });
      const ts = Date.now().toString();
      const v1 = signWith(testKeyPair.privateKey, ts, payload);
      const header = `t=${ts},v1=${v1}`;

      const result = verifyWebhook(payload, header, {
        publicKeys: testKeyPair.publicKey as string,
        environment: "test",
      });
      expect(result.id).toBe("evt_shared");
    });

    it("should use publicKeys.test when environment is test", () => {
      const payload = JSON.stringify({ id: "evt_pk_test" });
      const ts = Date.now().toString();
      const v1 = signWith(testKeyPair.privateKey, ts, payload);
      const header = `t=${ts},v1=${v1}`;

      const result = verifyWebhook(payload, header, {
        publicKeys: {
          test: testKeyPair.publicKey as string,
          prod: prodKeyPair.publicKey as string,
        },
        environment: "test",
      });
      expect(result.id).toBe("evt_pk_test");
    });

    it("should use publicKeys.prod when environment is prod", () => {
      const payload = JSON.stringify({ id: "evt_pk_prod" });
      const ts = Date.now().toString();
      const v1 = signWith(prodKeyPair.privateKey, ts, payload);
      const header = `t=${ts},v1=${v1}`;

      const result = verifyWebhook(payload, header, {
        publicKeys: {
          test: testKeyPair.publicKey as string,
          prod: prodKeyPair.publicKey as string,
        },
        environment: "prod",
      });
      expect(result.id).toBe("evt_pk_prod");
    });

    it("should auto-detect with per-env publicKeys (prod first, then test)", () => {
      // Signed with test key — auto-detect should try prod (fail) then test (pass)
      const payload = JSON.stringify({ id: "evt_pk_auto" });
      const ts = Date.now().toString();
      const v1 = signWith(testKeyPair.privateKey, ts, payload);
      const header = `t=${ts},v1=${v1}`;

      const result = verifyWebhook(payload, header, {
        publicKeys: {
          test: testKeyPair.publicKey as string,
          prod: prodKeyPair.publicKey as string,
        },
      });
      expect(result.id).toBe("evt_pk_auto");
    });

    it("should prefer publicKey over publicKeys", () => {
      const payload = JSON.stringify({ id: "evt_pk_priority" });
      const ts = Date.now().toString();
      // Signed with test key
      const v1 = signWith(testKeyPair.privateKey, ts, payload);
      const header = `t=${ts},v1=${v1}`;

      // publicKey (per-call) = test key, publicKeys.prod = prod key
      // publicKey should win
      const result = verifyWebhook(payload, header, {
        publicKey: testKeyPair.publicKey as string,
        publicKeys: { prod: prodKeyPair.publicKey as string },
        environment: "prod",
      });
      expect(result.id).toBe("evt_pk_priority");
    });
  });

  describe("environment variable fallback", () => {
    const envKeyPair = generateKeyPairSync("rsa", {
      modulusLength: 2048,
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
    });

    function signWith(ts: string, payload: string): string {
      const signer = createSign("RSA-SHA256");
      signer.update(`${ts}.${payload}`);
      return signer.sign(envKeyPair.privateKey, "base64");
    }

    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it("should use WAFFO_WEBHOOK_TEST_PUBLIC_KEY env var for test environment", () => {
      vi.stubEnv("WAFFO_WEBHOOK_TEST_PUBLIC_KEY", envKeyPair.publicKey as string);

      const payload = JSON.stringify({ id: "evt_env_test" });
      const ts = Date.now().toString();
      const v1 = signWith(ts, payload);
      const header = `t=${ts},v1=${v1}`;

      const result = verifyWebhook(payload, header, { environment: "test" });
      expect(result.id).toBe("evt_env_test");
    });

    it("should use WAFFO_WEBHOOK_PROD_PUBLIC_KEY env var for prod environment", () => {
      vi.stubEnv("WAFFO_WEBHOOK_PROD_PUBLIC_KEY", envKeyPair.publicKey as string);

      const payload = JSON.stringify({ id: "evt_env_prod" });
      const ts = Date.now().toString();
      const v1 = signWith(ts, payload);
      const header = `t=${ts},v1=${v1}`;

      const result = verifyWebhook(payload, header, { environment: "prod" });
      expect(result.id).toBe("evt_env_prod");
    });

    it("should use WAFFO_WEBHOOK_PUBLIC_KEY as shared fallback", () => {
      vi.stubEnv("WAFFO_WEBHOOK_PUBLIC_KEY", envKeyPair.publicKey as string);

      const payload = JSON.stringify({ id: "evt_env_shared" });
      const ts = Date.now().toString();
      const v1 = signWith(ts, payload);
      const header = `t=${ts},v1=${v1}`;

      const result = verifyWebhook(payload, header, { environment: "test" });
      expect(result.id).toBe("evt_env_shared");
    });

    it("should prefer config key over env var", () => {
      // Set env var to a different key (will fail)
      vi.stubEnv("WAFFO_WEBHOOK_TEST_PUBLIC_KEY", "MIIBIjAN..invalid..");

      const payload = JSON.stringify({ id: "evt_config_over_env" });
      const ts = Date.now().toString();
      const v1 = signWith(ts, payload);
      const header = `t=${ts},v1=${v1}`;

      // Config key should win over env var
      const result = verifyWebhook(payload, header, {
        publicKeys: { test: envKeyPair.publicKey as string },
        environment: "test",
      });
      expect(result.id).toBe("evt_config_over_env");
    });
  });
});

// ===========================================================================
// Webhook management resource (add / update / remove)
// ===========================================================================

const { privateKey: TEST_RESOURCE_KEY } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});

function createMockFetch(handler: (url: string, options: RequestInit) => object) {
  return vi.fn(async (url: string, options: RequestInit) => ({
    status: 200,
    json: () => Promise.resolve(handler(url, options)),
  }));
}

function createClient(mockFetch: ReturnType<typeof vi.fn>) {
  return new WaffoPancake({
    merchantId: "MER_0000000000000000000000",
    privateKey: TEST_RESOURCE_KEY as string,
    baseUrl: "https://api.test.com",
    fetch: mockFetch as unknown as typeof fetch,
  });
}

describe("webhooks.add", () => {
  it("should call /v1/actions/store/add-webhook with full body", async () => {
    const mockFetch = createMockFetch(() => ({
      data: {
        webhook: {
          id: "11111111-2222-3333-4444-555555555555",
          storeId: "STO_0000000000000000000000",
          channel: "http",
          url: "https://example.com/wh",
          events: ["order.completed"],
          testMode: false,
          secret: null,
          createdAt: "2026-05-07T00:00:00Z",
          updatedAt: "2026-05-07T00:00:00Z",
        },
      },
    }));
    const client = createClient(mockFetch);

    const { webhook } = await client.webhooks.add({
      storeId: "STO_0000000000000000000000",
      channel: "http",
      url: "https://example.com/wh",
      events: ["order.completed"],
      testMode: false,
    });

    expect(webhook.channel).toBe("http");
    const [url, options] = mockFetch.mock.calls[0];
    expect(url).toBe("https://api.test.com/v1/actions/store/add-webhook");
    const body = JSON.parse(options.body as string);
    expect(body.storeId).toBe("STO_0000000000000000000000");
    expect(body.events).toEqual(["order.completed"]);
  });

  it("should reject invalid storeId", async () => {
    const client = createClient(createMockFetch(() => ({})));

    await expect(
      client.webhooks.add({
        storeId: "bad-id",
        channel: "http",
        url: "https://example.com/wh",
        events: [],
        testMode: false,
      }),
    ).rejects.toThrow(WaffoPancakeError);
  });
});

describe("webhooks.update", () => {
  it("should call /v1/actions/store/update-webhook with id", async () => {
    const mockFetch = createMockFetch(() => ({
      data: { webhook: { id: "11111111-2222-3333-4444-555555555555", events: ["refund.succeeded"] } },
    }));
    const client = createClient(mockFetch);

    await client.webhooks.update({
      id: "11111111-2222-3333-4444-555555555555",
      events: ["refund.succeeded"],
    });

    const [url] = mockFetch.mock.calls[0];
    expect(url).toBe("https://api.test.com/v1/actions/store/update-webhook");
  });
});

describe("webhooks.remove", () => {
  it("should call /v1/actions/store/remove-webhook and return removed snapshot", async () => {
    const mockFetch = createMockFetch(() => ({
      data: { webhook: { id: "11111111-2222-3333-4444-555555555555", url: "https://example.com/wh" } },
    }));
    const client = createClient(mockFetch);

    const { webhook } = await client.webhooks.remove({ id: "11111111-2222-3333-4444-555555555555" });

    expect(webhook.url).toBe("https://example.com/wh");
    const [url] = mockFetch.mock.calls[0];
    expect(url).toBe("https://api.test.com/v1/actions/store/remove-webhook");
  });
});
