export const BILLING_EVENTS = {
	CheckoutCreated: 'billing.checkout.created.v1',
	SubscriptionUpdated: 'billing.subscription.updated.v1',
	AddonUpdated: 'billing.addon.updated.v1',
	TopupCredited: 'billing.topup.credited.v1',
	AiAddonUpdated: 'billing.ai_addon.updated.v1',
	AiTopupCredited: 'billing.ai_topup.credited.v1',
	AiCreditsWarned80: 'billing.ai_credits.warned_80.v1',
	AiCreditsCapped100: 'billing.ai_credits.capped_100.v1',
	FlutterwaveIntentSettled: 'billing.flutterwave.intent_settled.v1',
	PassExpiringReminder: 'billing.pass.expiring_reminder.v1',
	PassGraceEntered: 'billing.pass.grace_entered.v1',
	PassDowngradedSoftFreeze: 'billing.pass.soft_freeze.v1',
	UsageSnapshotRecorded: 'billing.usage.snapshot.v1'
} as const
