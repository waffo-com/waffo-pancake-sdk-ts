import { describe, expect, it, vi } from "vitest";

import { BenefitsResource } from "../resources/benefits.js";

import type { HttpClient } from "../http-client.js";

const storeId = "STO_0000000000000000000000";
const productId = "PROD_0000000000000000000000";
const benefitId = "BNF_0000000000000000000000";

describe("product benefits", () => {
  it("passes an explicit null to remove a binding and preserves request options", async () => {
    const post = vi.fn().mockResolvedValue({ data: { productId, benefitId: null } });
    const resource = new BenefitsResource({ post } as unknown as HttpClient);
    const options = { idempotencyKey: "remove-binding" };
    await expect(resource.setProduct({ storeId, productId, benefitId: null }, options)).resolves.toEqual({ productId, benefitId: null });
    expect(post).toHaveBeenCalledWith("/v1/actions/benefit/set-product-benefits", { storeId, productId, benefitId: null }, options);
  });

  it("validates identifiers before sending a change", async () => {
    const post = vi.fn();
    const resource = new BenefitsResource({ post } as unknown as HttpClient);
    await expect(resource.activate({ storeId, benefitId: productId })).rejects.toThrow();
    await expect(resource.setProduct({ storeId, productId: benefitId, benefitId })).rejects.toThrow();
    expect(post).not.toHaveBeenCalled();
  });
});
