export interface AdminIdentity {
  subjectId: string;
  email: string | null;
  clientId: string;
  systemAdmin: boolean;
}

export interface MarketingAgentStatus {
  enabled: boolean;
  openAiConfigured: boolean;
  googleAnalyticsConfigured: boolean;
  timezone: string;
  pendingReview: number;
  actionsLast24h: number;
  failedLast24h: number;
  lastActionAtMillis: number;
}

export interface SystemStatus {
  status: 'UP' | 'DEGRADED';
  databaseUp: boolean;
  databaseProduct: string;
  uptimeMillis: number;
  startedAtMillis: number;
  serverTimeMillis: number;
  activeProfiles: string[];
  javaVersion: string;
  applicationVersion: string;
  tracedErrorsLast24h: number;
  tracedErrorsLast7d: number;
  propertyManagers: number;
  tenants: number;
  properties: number;
  clients: number;
  marketingAgent: MarketingAgentStatus;
}

export interface HealthResponse {
  message: string;
}

export interface PagedResponse<T> {
  items: T[];
  page: number;
  size: number;
  totalItems: number;
  totalPages: number;
}

export interface TracedErrorSummary {
  tracedErrorId: string;
  timestampMillis: number;
  errorCode: string | null;
  errorDescription: string | null;
  path: string | null;
  subjectId: string | null;
  subjectEntityType: string | null;
}

export interface TracedError {
  tracedErrorId: string;
  timestamp: string;
  errorDescription: string | null;
  exceptionTrace: string | null;
  subjectId: string | null;
  subjectEntityType: string | null;
  path: string | null;
  inputPayload: string | null;
  errorCode: string | null;
}

export interface AdministratorSummary {
  administratorId: string;
  email: string;
  createdAt: number;
  default: boolean;
}

export interface ClientConfiguration {
  clientId: string;
  clientName?: string;
  isDefault?: boolean;
  [key: string]: unknown;
}

export interface Entitlement {
  entitlementId: string;
  clientId: string;
  resourceId: string;
  resourceOwnerId: string;
  resourceType: string;
  role: string;
  [key: string]: unknown;
}

export type ScreeningEmailDomainRuleType = 'ALLOW' | 'BLOCK';

export interface ScreeningEmailDomainRule {
  ruleId: string;
  clientId: string;
  emailDomain: string;
  ruleType: ScreeningEmailDomainRuleType;
  createdBy: string | null;
  creationTimestamp: number;
}

export interface ScreeningApprovedEmail {
  approvalId: string;
  clientId: string;
  email: string;
  createdBy: string | null;
  creationTimestamp: number;
}

export interface ScreeningDomainPolicy {
  clientId: string;
  allowedDomainsSource: 'CLIENT_RULES' | 'DEFAULTS';
  effectiveAllowedDomains: string[];
  effectiveBlockedDomains: string[];
  rules: ScreeningEmailDomainRule[];
  approvedEmails?: ScreeningApprovedEmail[];
}

// ---- maintenance repair payments ------------------------------------------

export interface MaintenanceRepairCard {
  last4: string;
  expMonth: number | null;
  expYear: number | null;
  status: 'ACTIVE' | 'FROZEN' | 'CANCELLED' | string;
  limitCents: number;
  spentCents: number;
  remainingCents: number;
  issuer: 'STRIPE' | 'SIMULATED' | string;
  issuerCardId: string;
}

export interface MaintenanceRepairApproval {
  approvalId: string;
  repairAmountCents: number;
  feeAmountCents: number;
  totalAmountCents: number;
  status: string;
  approvedAt: number;
  note: string | null;
}

export interface MaintenanceCardTransaction {
  transactionId: string;
  kind: 'AUTHORIZATION' | 'CAPTURE' | 'REFUND' | string;
  approved: boolean;
  /** Approved authorization still holding card funds. */
  pending?: boolean;
  declineReason: string | null;
  amountCents: number;
  merchantName: string | null;
  createdAt: number;
}

export interface MaintenanceAuditEntry {
  eventId: string;
  category: string;
  action: string;
  actorType: string;
  actorId: string | null;
  newValue: string | null;
  ipAddress: string | null;
  createdAt: number;
}

export interface MaintenancePaymentLedger {
  paymentStatus: string;
  approvedRepairCents: number;
  fundedRepairCents: number;
  chargedToLandlordCents: number;
  spentCents: number;
  pendingCents: number;
  refundedToLandlordCents: number;
  autoCloseAt: number | null;
  cancellationRequestedAt: number | null;
  cancellationReason: string | null;
  card: MaintenanceRepairCard | null;
  approvals: MaintenanceRepairApproval[];
  transactions: MaintenanceCardTransaction[];
  auditTrail: MaintenanceAuditEntry[];
  simulated: boolean;
}

export interface MaintenanceCoordinationLink {
  linkId: string;
  createdAt: number;
  expiresAt: number;
  revokedAt: number | null;
  revokedBy: string | null;
}

export interface AdminCoordinationRequestSummary {
  requestId: string;
  issueTitle: string | null;
  status: string | null;
  paymentStatus: string;
  cardStatus: string | null;
  propertyAddress: string | null;
  unitLabel: string | null;
  landlordName: string | null;
  coordinationRequested: boolean;
  coordinationRequestedAt: number | null;
  openTimestamp: number;
  cancellationRequestedAt: number | null;
  approvedRepairCents: number;
  spentCents: number;
  pendingCents: number;
  remainingCents: number;
  activeLinkCount: number;
  needsAttention: boolean;
}

export interface AdminMaintenancePaymentView {
  request: {
    requestId: string;
    issueTitle: string | null;
    status: string | null;
    unitId: string | null;
    propertyAddress: string | null;
    unitLabel: string | null;
    landlordName: string | null;
    coordinationRequested: boolean;
    coordinationRequestedAt: number | null;
  };
  payments: MaintenancePaymentLedger;
  coordinationLinks: MaintenanceCoordinationLink[];
}

export interface IssuingFinancialAccountStatus {
  enabled?: boolean;
  provider: 'stripe' | 'simulated' | 'disabled' | string;
  testMode: boolean;
  configured: boolean;
  source: 'ENV' | 'DATABASE' | 'STRIPE_DISCOVERED' | 'NONE' | 'SIMULATED' | 'DISABLED' | string;
  financialAccountId: string | null;
  displayName: string | null;
  accountStatus: string | null;
  financialAccountAvailableCents: number;
  financialAccountInboundPendingCents: number;
  financialAccountOutboundPendingCents: number;
  paymentsBalanceAvailableCents: number;
  paymentsBalancePendingCents: number;
}

export interface IssuingFinancialAccountTransferResult {
  payoutId: string;
  payoutStatus: string;
  amountCents: number;
  financialAccountId: string;
  status: IssuingFinancialAccountStatus;
}
