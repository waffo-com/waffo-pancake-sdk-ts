import { unwrapAction } from "./internal.js";
import { validateShortId } from "../validation.js";

import type { HttpClient } from "../http-client.js";
import type { Benefit, BenefitReference, CreateBenefitParams, RequestOptions, SetProductBenefitParams, UpdateBenefitParams } from "../types.js";

/** Merchant-side management of independent post-payment benefits. */
export class BenefitsResource {
  constructor(private readonly http: HttpClient) {}

  async create(params: CreateBenefitParams, options?: RequestOptions) {
    validateShortId("storeId", params.storeId, "STO");
    return unwrapAction(await this.http.post<{ benefit: Benefit }>("/v1/actions/benefit/create-benefit", params, options));
  }

  async update(params: UpdateBenefitParams, options?: RequestOptions) {
    validateShortId("storeId", params.storeId, "STO");
    validateShortId("benefitId", params.benefitId, "BNF");
    return unwrapAction(await this.http.post<{ benefit: Benefit }>("/v1/actions/benefit/update-benefit", params, options));
  }

  async activate(params: BenefitReference, options?: RequestOptions) {
    validateShortId("storeId", params.storeId, "STO");
    validateShortId("benefitId", params.benefitId, "BNF");
    return unwrapAction(await this.http.post<{ benefit: Benefit }>("/v1/actions/benefit/activate-benefit", params, options));
  }

  async deactivate(params: BenefitReference, options?: RequestOptions) {
    validateShortId("storeId", params.storeId, "STO");
    validateShortId("benefitId", params.benefitId, "BNF");
    return unwrapAction(await this.http.post<{ benefit: Benefit }>("/v1/actions/benefit/deactivate-benefit", params, options));
  }

  async setProduct(params: SetProductBenefitParams, options?: RequestOptions) {
    validateShortId("storeId", params.storeId, "STO");
    validateShortId("productId", params.productId, "PROD");
    if (params.benefitId !== null) validateShortId("benefitId", params.benefitId, "BNF");
    return unwrapAction(await this.http.post<Pick<SetProductBenefitParams, "productId" | "benefitId">>("/v1/actions/benefit/set-product-benefits", params, options));
  }
}
