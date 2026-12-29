// Client
export { WaffoPancake } from "./client.js";

// Errors
export { WaffoPancakeError } from "./errors.js";

// Webhooks
export { verifyWebhook } from "./webhooks.js";

// Enums (runtime values)
export {
  BillingPeriod,
  ChangeTiming,
  CouponDiscountType,
  CouponDuration,
  CouponStatus,
  EntityStatus,
  Environment,
  ErrorLayer,
  MediaType,
  OnetimeOrderStatus,
  PaymentStatus,
  ProductVersionStatus,
  PromotionCodeStatus,
  RefundStatus,
  RefundTicketStatus,
  ScanAction,
  ScanPolicyCategory,
  ScanReasonCode,
  ScanSemanticMode,
  ScanSemanticStatus,
  StoreRole,
  SubscriptionOrderStatus,
  TaxCategory,
  WebhookEventType,
} from "./types.js";

// Types (interfaces & type aliases)
export type {
  // Config
  WaffoPancakeConfig,
  CustomerSessionOptions,

  // Response envelope (handbook: { data, errors?, warnings? } — same shape for REST + GraphQL)
  Notice,
  Envelope,
  PostResult,
  RequestOptions,
  /** @deprecated Use {@link Notice}. */
  ApiError,

  // Auth
  IssueSessionTokenParams,
  SessionToken,
  CreateCustomerPortalLinkParams,
  CustomerPortalLink,

  // Store
  CheckoutSettings,
  CheckoutThemeSettings,
  CreateStoreParams,
  DeleteStoreParams,
  MerchantWritableNotificationSettings,
  NotificationSettings,
  Store,
  UpdateStoreParams,

  // Webhook management
  StoreWebhook,
  WebhookChannel,
  CashierLanguage,
  PaymentMethod,
  AddWebhookParams,
  UpdateWebhookParams,
  RemoveWebhookParams,

  // Store Merchant
  AddMerchantParams,
  AddMerchantResult,
  RemoveMerchantParams,
  RemoveMerchantResult,
  UpdateRoleParams,
  UpdateRoleResult,

  // Product shared
  MediaItem,
  PriceInfo,
  PriceSnapshot,
  Prices,

  // Onetime Product
  CreateOnetimeProductParams,
  OnetimeProductDetail,
  PublishOnetimeProductParams,
  UpdateOnetimeProductParams,
  UpdateOnetimeStatusParams,

  // Coupon & Promotion Code
  Benefit, BenefitContent, BenefitContentInput, BenefitReference, CreateBenefitParams, UpdateBenefitParams, SetProductBenefitParams,
  CouponDetail,
  CouponDiscount,
  CreateCouponParams,
  CreateCouponPromotionCodeParams,
  CreatedCouponDetail,
  CreatePromotionCodeParams,
  DeactivateCouponParams,
  DeactivatePromotionCodeParams,
  GeneratePromotionCodesParams,
  PromotionCodeDetail,
  PromotionCodeRestrictions,
  UpdateCouponParams,

  // Subscription Product
  CreateSubscriptionProductParams,
  PublishSubscriptionProductParams,
  SubscriptionProductDetail,
  UpdateSubscriptionProductParams,
  UpdateSubscriptionStatusParams,

  // Subscription Product Group
  CreateSubscriptionProductGroupParams,
  DeleteSubscriptionProductGroupParams,
  GroupRules,
  GroupRulesInput,
  PublishSubscriptionProductGroupParams,
  SubscriptionProductGroup,
  UpdateSubscriptionProductGroupParams,

  // Customer self-service
  CancelOnetimeOrderParams,
  CancelOnetimeOrderResult,
  CreateRefundTicketParams,
  CustomerPlanChangeParams,
  ReactivateSubscriptionParams,
  ReactivateSubscriptionResult,
  RefundTicket,
  RefundTicketVersionData,
  RequestedAmount,
  ResubmitRefundTicketParams,

  // Checkout convenience
  AnonymousCheckoutParams,
  AuthenticatedCheckoutParams,
  AuthenticatedCheckoutResult,
  AuthenticatedPlanChangeParams,

  // Order
  BillingDetail,
  CancelSubscriptionParams,
  CancelSubscriptionResult,
  CheckoutSessionResult,
  CreateCheckoutSessionParams,
  CreatePlanChangeSessionParams,
  ExpireCheckoutSessionParams,
  ExpireCheckoutSessionResult,

  // GraphQL
  GraphQLParams,
  GraphQLResponse,

  // Webhook
  WebhookCheckoutSessionData,
  VerifyWebhookOptions,
  WebhookAmountBreakdown,
  WebhookChargeback,
  WebhookDispute,
  WebhookDisputeEventData,
  WebhookDisputeMessage,
  WebhookEvent,
  WebhookEventData,
  WebhookPublicKeys,
  WebhookStoreDomainChangedData,
  WebhookStoreDomainUnboundData,

  // Content Safety
  ScanPromptParams,
  ScanResult,
} from "./types.js";
