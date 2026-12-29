import { CustomerHttpClient } from "./customer-http-client.js";
import { WaffoPancakeError } from "./errors.js";
import { HttpClient } from "./http-client.js";
import { AuthResource } from "./resources/auth.js";
import { CheckoutResource } from "./resources/checkout.js";
import { ContentSafetyResource } from "./resources/content-safety.js";
import { CouponsResource } from "./resources/coupons.js";
import { CustomerSession } from "./resources/customer.js";
import { GraphQLResource } from "./resources/graphql.js";
import { InvoicesResource } from "./resources/invoices.js";
import { OnetimeProductsResource } from "./resources/onetime-products.js";
import { OrdersResource } from "./resources/orders.js";
import { PromotionCodesResource } from "./resources/promotion-codes.js";
import { StoreMerchantsResource } from "./resources/store-merchants.js";
import { StoresResource } from "./resources/stores.js";
import { SubscriptionProductGroupsResource } from "./resources/subscription-product-groups.js";
import { SubscriptionProductsResource } from "./resources/subscription-products.js";
import { WebhooksResource } from "./resources/webhooks.js";
import { validateEnum, validateShortId } from "./validation.js";

import type { CustomerSessionOptions, WaffoPancakeConfig } from "./types.js";

/**
 * Waffo Pancake TypeScript SDK client.
 *
 * Uses Merchant API Key (RSA-SHA256) authentication. All requests are
 * automatically signed — no manual header construction needed.
 *
 * @example
 * import { WaffoPancake } from "@waffo/pancake-ts";
 *
 * const client = new WaffoPancake({
 *   merchantId: "MER_2D5F8G3H1K4M6N9P0Q7R8S", // MER_{base62} format
 *   privateKey: process.env.WAFFO_PRIVATE_KEY!,
 * });
 *
 * // Create a store — IDs are returned in {prefix}_{base62} format
 * const { store } = await client.stores.create({ name: "My Store" });
 * // => store.id = "STO_..."
 *
 * // Create a product
 * const { product } = await client.onetimeProducts.create({
 *   storeId: store.id, // "STO_..."
 *   name: "E-Book",
 *   prices: { USD: { amount: "29.00", taxCategory: "digital_goods" } },
 * });
 * // => product.id = "PROD_..."
 *
 * // Create a checkout session
 * const session = await client.checkout.createSession({
 *   productId: product.id,
 *   currency: "USD",
 * });
 * // => redirect customer to session.checkoutUrl
 *
 * // Query data via GraphQL
 * const result = await client.graphql.query({
 *   query: `query { stores { id name status } }`,
 * });
 *
 * @example
 * // Per-environment webhook public keys
 * const client = new WaffoPancake({
 *   merchantId: "...",
 *   privateKey: "...",
 *   webhookPublicKey: {
 *     test: process.env.WAFFO_TEST_PUB_KEY!,
 *     prod: process.env.WAFFO_PROD_PUB_KEY!,
 *   },
 * });
 * const event = client.webhooks.verify(rawBody, signatureHeader);
 */
export class WaffoPancake {
  private readonly http: HttpClient;
  private readonly config: WaffoPancakeConfig;

  readonly auth: AuthResource;
  readonly stores: StoresResource;
  readonly storeMerchants: StoreMerchantsResource;
  readonly onetimeProducts: OnetimeProductsResource;
  readonly subscriptionProducts: SubscriptionProductsResource;
  readonly subscriptionProductGroups: SubscriptionProductGroupsResource;
  readonly coupons: CouponsResource;
  readonly promotionCodes: PromotionCodesResource;
  readonly orders: OrdersResource;
  readonly invoices: InvoicesResource;
  readonly checkout: CheckoutResource;
  readonly graphql: GraphQLResource;
  readonly webhooks: WebhooksResource;
  readonly contentSafety: ContentSafetyResource;

  constructor(config: WaffoPancakeConfig) {
    validateShortId("merchantId", config.merchantId, "MER");
    this.config = config;
    this.http = new HttpClient(config);

    this.auth = new AuthResource(this.http);
    this.stores = new StoresResource(this.http);
    this.storeMerchants = new StoreMerchantsResource(this.http);
    this.onetimeProducts = new OnetimeProductsResource(this.http);
    this.subscriptionProducts = new SubscriptionProductsResource(this.http);
    this.subscriptionProductGroups = new SubscriptionProductGroupsResource(this.http);
    this.coupons = new CouponsResource(this.http);
    this.promotionCodes = new PromotionCodesResource(this.http);
    this.orders = new OrdersResource(this.http);
    this.invoices = new InvoicesResource(this.http);
    this.checkout = new CheckoutResource(this.http);
    this.graphql = new GraphQLResource(this.http);
    this.webhooks = new WebhooksResource(this.http, config.webhookPublicKey);
    this.contentSafety = new ContentSafetyResource(this.http);
  }

  /**
   * Create a customer session for self-service operations.
   *
   * The returned session uses Bearer token authentication and provides
   * methods for order cancellation, subscription management, refund tickets,
   * and scoped GraphQL queries.
   *
   * Session tokens expire 5 minutes after issuance, so issue one right before
   * use rather than caching it.
   *
   * @param token - Session token from `client.auth.issueSessionToken()`
   * @param options - Per-session overrides
   * @returns A customer session with self-service methods
   * @throws {WaffoPancakeError} When no environment is available from either
   *   `options.environment` or `WaffoPancakeConfig.environment`
   *
   * @example
   * const { token } = await client.auth.issueSessionToken({
   *   storeId: "STO_xxx",
   *   buyerIdentity: "customer@example.com",
   * });
   * const customer = client.customer(token, { environment: "test" });
   * await customer.cancelSubscription({ orderId: "ORD_xxx" });
   *
   * @example
   * // Set the environment once on the client instead
   * const client = new WaffoPancake({ merchantId, privateKey, environment: "test" });
   * const customer = client.customer(token);
   */
  customer(token: string, options?: CustomerSessionOptions): CustomerSession {
    const environment = options?.environment ?? this.config.environment;
    if (environment === undefined) {
      throw new WaffoPancakeError(400, [
        {
          message:
            "Missing required field: environment — set it on the client config or pass client.customer(token, { environment: 'test' | 'prod' })",
          layer: "sdk",
        },
      ]);
    }
    validateEnum("environment", environment, ["test", "prod"]);

    const customerHttp = new CustomerHttpClient(token, environment, {
      baseUrl: this.config.baseUrl,
      fetch: this.config.fetch,
    });
    return new CustomerSession(customerHttp);
  }

  /**
   * Create a customer session for self-service operations.
   *
   * @param token - Session token from `client.auth.issueSessionToken()`
   * @param options - Per-session overrides
   * @returns A customer session with self-service methods
   *
   * @example
   * ```typescript
   * const session = client.buyer(token); // prefer client.customer(token)
   * ```
   *
   * @deprecated Use {@link WaffoPancake.customer} instead.
   */
  buyer(token: string, options?: CustomerSessionOptions): CustomerSession {
    return this.customer(token, options);
  }
}
