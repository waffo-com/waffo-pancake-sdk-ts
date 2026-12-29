import { unwrapAction } from "./internal.js";
import { validateShortId } from "../validation.js";

import type { HttpClient } from "../http-client.js";
import type { CreateInvoiceDownloadLinkParams, CreateInvoiceDownloadLinkResult, Notice } from "../types.js";

/** Invoice resource — get the invoice of a payment and a temporary PDF download link. */
export class InvoicesResource {
  constructor(private readonly http: HttpClient) {}

  /**
   * Get the invoice of a payment: its number, a temporary PDF download link,
   * the invoice page link and the current billing details.
   *
   * Every successful payment has one invoice, including each subscription
   * charge; refunds and disputes do not remove it. The payment must belong to
   * one of the merchant's stores and to the API key's environment.
   *
   * - Each call renders the PDF with the billing details as they are at that
   *   moment. `downloadUrl` works without signing in and expires after 1 hour,
   *   so call again when you need the file instead of storing the link
   * - The PDF uses the language the customer saw at checkout, English when it is
   *   unknown, unsupported or Arabic; it cannot be chosen
   * - An `idempotencyKey` has no effect on this endpoint, so the method takes no
   *   request options; retrying is safe
   *
   * @param params - Payment to get the invoice of
   * @returns Invoice number, links, billing details and customer email
   * @throws {WaffoPancakeError} 404 `Payment not found`; 403 when the payment is in
   *   the other environment; 409 when the payment has no invoice (not successful);
   *   503 when the invoice is temporarily unavailable and the call can be retried
   *
   * @example
   * const invoice = await client.invoices.createDownloadLink({ paymentId: "PAY_xxx" });
   * // invoice.invoiceNumber => "INV-202612-7N2KQ"
   * // invoice.downloadUrl   => temporary PDF link, valid until invoice.expiresAt
   */
  async createDownloadLink(params: CreateInvoiceDownloadLinkParams): Promise<CreateInvoiceDownloadLinkResult & { warnings?: Notice[] }> {
    validateShortId("paymentId", params.paymentId, "PAY");
    return unwrapAction(await this.http.post<CreateInvoiceDownloadLinkResult>("/v1/actions/invoice/create-download-link", params));
  }
}
