export const CATALOG = {
  "users": {
    "label": "Utilisateurs",
    "table": "users",
    "icon": "user",
    "fields": [
      "id",
      "status",
      "country_code",
      "kyc_status",
      "phone_verified_at",
      "created_at",
      "updated_at"
    ],
    "search": [
      "id"
    ],
    "sort": "created_at",
    "status": "status",
    "roles": [
      "SUPER_ADMIN",
      "SUPPORT"
    ]
  },
  "tests": {
    "label": "Tests",
    "table": "tests",
    "icon": "test",
    "fields": [
      "id",
      "public_code",
      "status",
      "initiator_id",
      "recipient_user_id",
      "reward_amount",
      "service_fee_amount",
      "total_amount",
      "currency",
      "created_at",
      "expires_at",
      "completed_at",
      "archived_at"
    ],
    "search": [
      "id",
      "public_code",
      "initiator_id",
      "recipient_user_id"
    ],
    "sort": "created_at",
    "status": "status",
    "roles": [
      "SUPER_ADMIN",
      "SUPPORT",
      "FINANCE"
    ]
  },
  "invitations": {
    "label": "Invitations",
    "table": "invitations",
    "icon": "send",
    "fields": [
      "id",
      "test_id",
      "channel",
      "status",
      "created_at",
      "sent_at",
      "delivered_at",
      "opened_at",
      "accepted_at",
      "expires_at"
    ],
    "search": [
      "id",
      "test_id"
    ],
    "sort": "created_at",
    "status": "status",
    "roles": [
      "SUPER_ADMIN",
      "SUPPORT"
    ]
  },
  "claims": {
    "label": "Réclamations",
    "table": "reward_claims",
    "icon": "gift",
    "fields": [
      "id",
      "test_id",
      "status",
      "identity_verified_at",
      "destination_verified_at",
      "authorized_at",
      "expires_at",
      "created_at",
      "updated_at"
    ],
    "search": [
      "id",
      "test_id"
    ],
    "sort": "created_at",
    "status": "status",
    "roles": [
      "SUPER_ADMIN",
      "SUPPORT",
      "FINANCE"
    ]
  },
  "payments": {
    "label": "Financements",
    "table": "payments",
    "icon": "wallet",
    "fields": [
      "id",
      "test_id",
      "provider",
      "status",
      "amount",
      "currency",
      "service_fee_amount",
      "provider_fee_amount",
      "provider_reference",
      "failure_code",
      "confirmed_at",
      "created_at",
      "updated_at"
    ],
    "search": [
      "id",
      "test_id",
      "provider_reference"
    ],
    "sort": "created_at",
    "status": "status",
    "roles": [
      "SUPER_ADMIN",
      "FINANCE"
    ]
  },
  "deposits": {
    "label": "Dépôts pawaPay",
    "table": "pawapay_deposit_requests",
    "icon": "arrow-down",
    "fields": [
      "id",
      "payment_id",
      "correspondent",
      "initiation_status",
      "attempt_count",
      "last_error_code",
      "last_attempt_at",
      "accepted_at",
      "created_at",
      "updated_at"
    ],
    "search": [
      "id",
      "payment_id"
    ],
    "sort": "created_at",
    "status": "initiation_status",
    "roles": [
      "SUPER_ADMIN",
      "FINANCE"
    ]
  },
  "payouts": {
    "label": "Versements",
    "table": "payouts",
    "icon": "arrow-up",
    "fields": [
      "id",
      "test_id",
      "status",
      "provider",
      "operator",
      "amount_gross",
      "amount_net",
      "currency",
      "provider_reference",
      "failure_code",
      "confirmed_at",
      "created_at",
      "updated_at"
    ],
    "search": [
      "id",
      "test_id",
      "provider_reference"
    ],
    "sort": "created_at",
    "status": "status",
    "roles": [
      "SUPER_ADMIN",
      "FINANCE"
    ]
  },
  "refunds": {
    "label": "Remboursements",
    "table": "refunds",
    "icon": "refresh",
    "fields": [
      "id",
      "test_id",
      "payment_id",
      "provider",
      "operator",
      "status",
      "amount",
      "currency",
      "reason",
      "provider_reference",
      "confirmed_at",
      "created_at",
      "updated_at"
    ],
    "search": [
      "id",
      "test_id",
      "payment_id",
      "provider_reference"
    ],
    "sort": "created_at",
    "status": "status",
    "roles": [
      "SUPER_ADMIN",
      "FINANCE"
    ]
  },
  "ledger": {
    "label": "Comptabilité",
    "table": "ledger_transactions",
    "icon": "book",
    "fields": [
      "id",
      "type",
      "currency",
      "test_id",
      "payment_id",
      "payout_id",
      "refund_id",
      "created_at"
    ],
    "search": [
      "id",
      "test_id",
      "payment_id",
      "payout_id",
      "refund_id"
    ],
    "sort": "created_at",
    "status": null,
    "roles": [
      "SUPER_ADMIN",
      "FINANCE"
    ]
  },
  "entries": {
    "label": "Écritures comptables",
    "table": "ledger_entries",
    "icon": "book",
    "fields": [
      "id",
      "transaction_id",
      "account_id",
      "side",
      "amount",
      "currency",
      "created_at"
    ],
    "search": [
      "id",
      "transaction_id",
      "account_id"
    ],
    "sort": "created_at",
    "status": null,
    "roles": [
      "SUPER_ADMIN",
      "FINANCE"
    ]
  },
  "reconciliation": {
    "label": "Réconciliation",
    "table": "reconciliation_breaks",
    "icon": "check",
    "fields": [
      "id",
      "run_id",
      "payment_id",
      "payout_id",
      "refund_id",
      "break_type",
      "amount_expected",
      "amount_actual",
      "currency",
      "status",
      "created_at",
      "resolved_at"
    ],
    "search": [
      "id",
      "payment_id",
      "payout_id",
      "refund_id"
    ],
    "sort": "created_at",
    "status": "status",
    "roles": [
      "SUPER_ADMIN",
      "FINANCE"
    ]
  },
  "approvals": {
    "label": "Validations",
    "table": "admin_approvals",
    "icon": "shield",
    "fields": [
      "id",
      "action",
      "target_type",
      "target_id",
      "requester_id",
      "approver_id",
      "amount",
      "currency",
      "status",
      "created_at",
      "decided_at"
    ],
    "search": [
      "id",
      "target_id"
    ],
    "sort": "created_at",
    "status": "status",
    "roles": [
      "SUPER_ADMIN",
      "FINANCE"
    ]
  },
  "tickets": {
    "label": "Support",
    "table": "support_tickets",
    "icon": "message",
    "fields": [
      "id",
      "reference",
      "user_id",
      "test_id",
      "assigned_admin_id",
      "status",
      "priority",
      "created_at",
      "updated_at",
      "resolved_at"
    ],
    "search": [
      "id",
      "reference",
      "user_id",
      "test_id"
    ],
    "sort": "created_at",
    "status": "status",
    "roles": [
      "SUPER_ADMIN",
      "SUPPORT"
    ]
  },
  "disputes": {
    "label": "Litiges",
    "table": "disputes",
    "icon": "flag",
    "fields": [
      "id",
      "test_id",
      "reason_code",
      "status",
      "due_at",
      "created_at",
      "resolved_at"
    ],
    "search": [
      "id",
      "test_id"
    ],
    "sort": "created_at",
    "status": "status",
    "roles": [
      "SUPER_ADMIN",
      "SUPPORT",
      "FINANCE"
    ]
  },
  "outbox": {
    "label": "Automatisation",
    "table": "outbox_events",
    "icon": "activity",
    "fields": [
      "id",
      "event_type",
      "aggregate_type",
      "aggregate_id",
      "status",
      "attempts",
      "available_at",
      "published_at",
      "created_at"
    ],
    "search": [
      "id",
      "aggregate_id"
    ],
    "sort": "created_at",
    "status": "status",
    "roles": [
      "SUPER_ADMIN"
    ]
  },
  "webhooks": {
    "label": "Webhooks",
    "table": "webhook_events",
    "icon": "activity",
    "fields": [
      "id",
      "provider",
      "event_type",
      "signature_verified",
      "payment_id",
      "payout_id",
      "refund_id",
      "received_at",
      "processed_at"
    ],
    "search": [
      "id",
      "payment_id",
      "payout_id",
      "refund_id"
    ],
    "sort": "received_at",
    "status": null,
    "roles": [
      "SUPER_ADMIN",
      "FINANCE"
    ]
  },
  "countries": {
    "label": "Pays",
    "table": "countries",
    "icon": "globe",
    "fields": [
      "code",
      "name",
      "default_currency",
      "min_reward_amount",
      "enabled",
      "updated_at"
    ],
    "search": [
      "code",
      "name"
    ],
    "sort": "updated_at",
    "status": null,
    "roles": [
      "SUPER_ADMIN"
    ]
  },
  "fees": {
    "label": "Tarifs",
    "table": "fee_schedules",
    "icon": "settings",
    "fields": [
      "id",
      "name",
      "country_code",
      "currency",
      "provider",
      "operation_type",
      "fixed_amount",
      "rate_bps",
      "version",
      "active",
      "effective_from",
      "effective_to",
      "created_at"
    ],
    "search": [
      "id",
      "name",
      "country_code"
    ],
    "sort": "created_at",
    "status": null,
    "roles": [
      "SUPER_ADMIN",
      "FINANCE"
    ]
  },
  "admins": {
    "label": "Administrateurs",
    "table": "admin_users",
    "icon": "shield",
    "fields": [
      "id",
      "display_name",
      "status",
      "last_login_at",
      "created_at"
    ],
    "search": [
      "id"
    ],
    "sort": "created_at",
    "status": "status",
    "roles": [
      "SUPER_ADMIN"
    ]
  },
  "audit": {
    "label": "Journal d’audit",
    "table": "audit_log",
    "icon": "list",
    "fields": [
      "id",
      "actor_type",
      "admin_user_id",
      "action",
      "target_type",
      "target_id",
      "created_at"
    ],
    "search": [
      "id",
      "admin_user_id",
      "target_id"
    ],
    "sort": "created_at",
    "status": null,
    "roles": [
      "SUPER_ADMIN"
    ]
  }
} as const;
export type Section = keyof typeof CATALOG;
export type PortalRole = "SUPER_ADMIN" | "SUPPORT" | "FINANCE";
