/**
 * Role-based access control catalog. This file is the source of truth; `db:bootstrap` syncs it
 * into the roles / permissions / role_permissions tables, and every admin API checks permissions
 * loaded from the database for the signed-in administrator.
 */
export const PERMISSIONS = {
  "dashboard.view": "View dashboard metrics",
  "customers.read": "Search and view customer profiles",
  "customers.manage": "Suspend or reactivate customer accounts",
  "kyc.read": "View KYC applications and identity documents",
  "kyc.review": "Start reviewing KYC applications",
  "kyc.decide": "Approve, reject or request more information on KYC applications",
  "cards.read": "View cards and card requests",
  "cards.manage": "Approve/reject card requests, submit to issuer, freeze or block cards",
  "transactions.read": "View transactions",
  "ledger.read": "View ledger accounts, postings and integrity checks",
  "reconciliation.run": "Run provider reconciliation",
  "adjustments.create": "Propose financial adjustments (maker)",
  "adjustments.approve": "Approve financial adjustments (checker)",
  "refunds.create": "Propose refunds (maker)",
  "refunds.approve": "Approve refunds (checker)",
  "compliance.read": "View AML alerts and compliance cases",
  "compliance.manage": "Triage alerts, manage cases, draft suspicious transaction reports",
  "compliance.str.approve": "Approve suspicious transaction reports for filing",
  "reports.read": "View financial and operational reports",
  "reports.export": "Export reports as CSV",
  "support.read": "View support tickets",
  "support.reply": "Reply to and manage support tickets",
  "settings.read": "View system settings",
  "settings.propose": "Propose settings changes (maker)",
  "settings.approve": "Approve settings changes (checker)",
  "rates.propose": "Propose exchange rates from an authorized source (maker)",
  "rates.approve": "Approve exchange rates (checker)",
  "admins.manage": "Create administrators and assign roles",
  "audit.read": "View and verify the audit log",
  "webhooks.manage": "View and retry provider webhook events",
  "sandbox.simulate": "Use the sandbox provider simulator (sandbox mode only)",
} as const;

export type PermissionKey = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as PermissionKey[];

export type RoleKey =
  | "SUPER_ADMIN"
  | "OPERATIONS_MANAGER"
  | "CUSTOMER_SUPPORT"
  | "COMPLIANCE_OFFICER"
  | "FINANCE_OFFICER"
  | "READ_ONLY_AUDITOR";

const READ_ONLY: PermissionKey[] = ALL_PERMISSIONS.filter(
  (p) => p.endsWith(".read") || p === "dashboard.view",
);

export const ROLES: Record<RoleKey, { name: string; description: string; permissions: PermissionKey[] }> = {
  SUPER_ADMIN: {
    name: "Super Admin",
    description: "Full access. Still subject to maker-checker (cannot approve own requests).",
    permissions: ALL_PERMISSIONS,
  },
  OPERATIONS_MANAGER: {
    name: "Operations Manager",
    description: "Customer operations, card fulfilment, provider operations and settings proposals.",
    permissions: [
      "dashboard.view", "customers.read", "customers.manage", "kyc.read", "cards.read", "cards.manage",
      "transactions.read", "ledger.read", "reconciliation.run", "refunds.create", "reports.read",
      "reports.export", "support.read", "support.reply", "settings.read", "settings.propose",
      "webhooks.manage", "sandbox.simulate",
    ],
  },
  CUSTOMER_SUPPORT: {
    name: "Customer Support",
    description: "Handles tickets and customer questions with read access to accounts.",
    permissions: ["dashboard.view", "customers.read", "kyc.read", "cards.read", "transactions.read", "support.read", "support.reply"],
  },
  COMPLIANCE_OFFICER: {
    name: "Compliance Officer",
    description: "KYC decisions, AML alert triage, case management and STR workflow.",
    permissions: [
      "dashboard.view", "customers.read", "customers.manage", "kyc.read", "kyc.review", "kyc.decide",
      "cards.read", "transactions.read", "compliance.read", "compliance.manage", "compliance.str.approve",
      "reports.read", "audit.read",
    ],
  },
  FINANCE_OFFICER: {
    name: "Finance Officer",
    description: "Ledger, reconciliation, adjustments, refunds, fees, limits and exchange rates.",
    permissions: [
      "dashboard.view", "customers.read", "transactions.read", "ledger.read", "reconciliation.run",
      "adjustments.create", "adjustments.approve", "refunds.create", "refunds.approve", "reports.read",
      "reports.export", "settings.read", "settings.propose", "settings.approve", "rates.propose", "rates.approve",
    ],
  },
  READ_ONLY_AUDITOR: {
    name: "Read-only Auditor",
    description: "Read access to everything including the audit log. No write actions.",
    permissions: [...READ_ONLY, "audit.read"],
  },
};

export const ROLE_KEYS = Object.keys(ROLES) as RoleKey[];

export function roleHasPermission(role: RoleKey, permission: PermissionKey): boolean {
  return ROLES[role].permissions.includes(permission);
}
