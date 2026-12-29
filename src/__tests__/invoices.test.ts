import { generateKeyPairSync } from "node:crypto";

import { describe, expect, it, vi } from "vitest";

import { WaffoPancake } from "../client.js";
import { WaffoPancakeError } from "../errors.js";

const { privateKey: TEST_PRIVATE_KEY } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});

function createMockFetch(handler: (url: string, options: RequestInit) => object, status = 200) {
  return vi.fn(async (url: string, options: RequestInit) => ({
    status,
    json: () => Promise.resolve(handler(url, options)),
  }));
}

function createClient(mockFetch: ReturnType<typeof vi.fn>) {
  return new WaffoPancake({
    merchantId: "MER_0000000000000000000000",
    privateKey: TEST_PRIVATE_KEY,
    baseUrl: "https://api.test.com",
    fetch: mockFetch as unknown as typeof fetch,
  });
}

const PAYMENT_ID = "PAY_1111111111111111111111";

const INVOICE = {
  paymentId: PAYMENT_ID,
  invoiceNumber: "INV-202612-11111",
  downloadUrl: "https://files.test.com/receipt.pdf?signature=abc",
  expiresAt: "2026-12-29T09:00:00.000Z",
  invoiceUrl: `https://portal.test.com/invoice/${PAYMENT_ID}?token=tok`,
  billingDetail: {
    name: "Jane Doe",
    businessName: null,
    taxId: null,
    country: "US",
    city: null,
    state: "CA",
    postcode: "94105",
  },
  revisedAt: null,
  buyerEmail: "customer@example.com",
};

describe("invoices.createDownloadLink", () => {
  it("should post the payment ID to the correct path and return every field", async () => {
    const mockFetch = createMockFetch(() => ({ data: INVOICE }));
    const client = createClient(mockFetch);

    const invoice = await client.invoices.createDownloadLink({ paymentId: PAYMENT_ID });

    expect(invoice).toEqual(INVOICE);
    const [url, options] = mockFetch.mock.calls[0];
    expect(url).toBe("https://api.test.com/v1/actions/invoice/create-download-link");
    expect(JSON.parse(options.body as string)).toEqual({ paymentId: PAYMENT_ID });
    expect(options.headers).not.toHaveProperty("X-Idempotency-Key");
  });

  it("should return warnings alongside the invoice", async () => {
    const warnings = [{ message: "heads up", layer: "order" }];
    const client = createClient(createMockFetch(() => ({ data: INVOICE, warnings })));

    const invoice = await client.invoices.createDownloadLink({ paymentId: PAYMENT_ID });

    expect(invoice.warnings).toEqual(warnings);
  });

  it.each([
    [404, "Payment not found"],
    [403, "Payment belongs to a different environment"],
    [409, "No invoice available for this payment"],
    [503, "Invoice is temporarily unavailable, please retry"],
  ])("should throw WaffoPancakeError on %i", async (status, message) => {
    const client = createClient(createMockFetch(() => ({ data: null, errors: [{ message, layer: "order" }] }), status));

    const error = await client.invoices.createDownloadLink({ paymentId: PAYMENT_ID }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(WaffoPancakeError);
    expect((error as WaffoPancakeError).status).toBe(status);
    expect((error as WaffoPancakeError).errors[0].message).toBe(message);
  });

  it.each(["", "PAY_short", "ORD_1111111111111111111111"])("should reject paymentId %j before sending", async (paymentId) => {
    const mockFetch = createMockFetch(() => ({ data: INVOICE }));
    const client = createClient(mockFetch);

    await expect(client.invoices.createDownloadLink({ paymentId })).rejects.toThrow(WaffoPancakeError);
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
