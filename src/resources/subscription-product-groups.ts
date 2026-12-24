import { unwrapAction } from "./internal.js";
import { validateRequired, validateShortId } from "../validation.js";

import type { HttpClient } from "../http-client.js";
import type {
  CreateSubscriptionProductGroupParams,
  DeleteSubscriptionProductGroupParams,
  Notice,
  PublishSubscriptionProductGroupParams,
  RequestOptions,
  SubscriptionProductGroup,
  UpdateSubscriptionProductGroupParams,
} from "../types.js";

/** Subscription product group management resource (shared trial, plan switching). */
export class SubscriptionProductGroupsResource {
  constructor(private readonly http: HttpClient) {}

  /**
   * Create a subscription product group for shared-trial or plan switching.
   *
   * Both `rules` switches are optional; one left out is created off.
   * `selfServicePlanChange` is what lets customers switch plans within the group
   * from the customer portal — without it their plan-change links are rejected.
   *
   * @param params - Group creation parameters
   * @returns Created group entity
   *
   * @example
   * const { group } = await client.subscriptionProductGroups.create({
   *   storeId: "STO_xxx",
   *   name: "Pro Plans",
   *   rules: { sharedTrial: true, selfServicePlanChange: true },
   *   productIds: ["PROD_aaa", "PROD_bbb"],
   * });
   */
  async create(
    params: CreateSubscriptionProductGroupParams,
    options?: RequestOptions,
  ): Promise<{ group: SubscriptionProductGroup; warnings?: Notice[] }> {
    validateShortId("storeId", params.storeId, "STO");
    validateRequired("name", params.name);
    return unwrapAction(
      await this.http.post<{ group: SubscriptionProductGroup }>("/v1/actions/subscription-product-group/create-group", params, options),
    );
  }

  /**
   * Update a subscription product group. `productIds` is a full replacement;
   * `rules` is merged switch by switch, so sending one switch leaves the other
   * at its stored value. The returned entity always carries both switches.
   *
   * @param params - Group update parameters
   * @returns Updated group entity
   *
   * @example
   * const { group } = await client.subscriptionProductGroups.update({
   *   id: "d4e5f6a7-b8c9-0d1e-2f3a-4b5c6d7e8f9a",
   *   productIds: ["PROD_aaa", "PROD_bbb", "PROD_ccc"],
   * });
   *
   * @example
   * // Open self-service plan change; sharedTrial keeps whatever it was
   * const { group } = await client.subscriptionProductGroups.update({
   *   id: "d4e5f6a7-b8c9-0d1e-2f3a-4b5c6d7e8f9a",
   *   rules: { selfServicePlanChange: true },
   * });
   */
  async update(
    params: UpdateSubscriptionProductGroupParams,
    options?: RequestOptions,
  ): Promise<{ group: SubscriptionProductGroup; warnings?: Notice[] }> {
    validateRequired("id", params.id);
    return unwrapAction(
      await this.http.post<{ group: SubscriptionProductGroup }>("/v1/actions/subscription-product-group/update-group", params, options),
    );
  }

  /**
   * Hard-delete a subscription product group.
   *
   * @param params - Group to delete
   * @returns Deleted group entity
   *
   * @example
   * const { group } = await client.subscriptionProductGroups.delete({ id: "d4e5f6a7-b8c9-0d1e-2f3a-4b5c6d7e8f9a" });
   */
  async delete(
    params: DeleteSubscriptionProductGroupParams,
    options?: RequestOptions,
  ): Promise<{ group: SubscriptionProductGroup; warnings?: Notice[] }> {
    validateRequired("id", params.id);
    return unwrapAction(
      await this.http.post<{ group: SubscriptionProductGroup }>("/v1/actions/subscription-product-group/delete-group", params, options),
    );
  }

  /**
   * Publish a test-environment group to production (upsert).
   *
   * @param params - Group to publish
   * @returns Published group entity
   *
   * @example
   * const { group } = await client.subscriptionProductGroups.publish({ id: "d4e5f6a7-b8c9-0d1e-2f3a-4b5c6d7e8f9a" });
   */
  async publish(
    params: PublishSubscriptionProductGroupParams,
    options?: RequestOptions,
  ): Promise<{ group: SubscriptionProductGroup; warnings?: Notice[] }> {
    validateRequired("id", params.id);
    return unwrapAction(
      await this.http.post<{ group: SubscriptionProductGroup }>("/v1/actions/subscription-product-group/publish-group", params, options),
    );
  }
}
