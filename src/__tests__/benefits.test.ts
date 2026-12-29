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

  it("supports instructions alone or links alone and sends both status commands", async () => {
    const post = vi.fn().mockResolvedValue({ data: { benefit: { id: benefitId } } });
    const resource = new BenefitsResource({ post } as unknown as HttpClient);
    const ref = { storeId, benefitId };
    const create = { storeId, type: "link_and_instructions" as const, name: "Guide", content: { title: "Start", description: "Read me" } };
    const update = { ...ref, name: "Guide", content: { title: "Start", links: [{ label: "Open", url: "https://example.org" }] } };
    expect((await resource.create(create)).benefit.id).toBe(benefitId);
    await resource.update(update);
    await resource.deactivate(ref);
    await resource.activate(ref);
    expect(post.mock.calls).toEqual([
      ["/v1/actions/benefit/create-benefit", create, undefined],
      ["/v1/actions/benefit/update-benefit", update, undefined],
      ["/v1/actions/benefit/deactivate-benefit", ref, undefined],
      ["/v1/actions/benefit/activate-benefit", ref, undefined],
    ]);
  });

  it("validates identifiers before sending a change", async () => {
    const post = vi.fn();
    const resource = new BenefitsResource({ post } as unknown as HttpClient);
    await expect(resource.activate({ storeId, benefitId: productId })).rejects.toThrow();
    await expect(resource.setProduct({ storeId, productId: benefitId, benefitId })).rejects.toThrow();
    expect(post).not.toHaveBeenCalled();
  });
});
