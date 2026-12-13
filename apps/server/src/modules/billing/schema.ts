import { Type } from 'typebox'

export { CreateBillingPortalBody, CreateCheckoutBody } from '@huriro/contracts'

export const BillingQuoteQuery = Type.Object({
	item: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
	country: Type.Optional(Type.String({ minLength: 2, maxLength: 2 }))
})

export const BillingIntentParams = Type.Object({
	id: Type.String({ format: 'uuid' })
})
