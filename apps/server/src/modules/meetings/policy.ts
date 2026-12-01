import { type ActorContext, can } from '@huriro/domain'
import { HttpError } from '../../api/error'

function assertAllowed(actor: ActorContext, action: Parameters<typeof can>[1]): void {
	const decision = can(actor, action, { type: 'workspace' })
	if (decision.effect !== 'allow') {
		throw new HttpError(403, 'forbidden', `Missing permission: ${action}`)
	}
}

export function authorizeMeetingsManage(actor: ActorContext): void {
	assertAllowed(actor, 'meetings.manage')
}

export function authorizeMeetingsCreate(actor: ActorContext): void {
	assertAllowed(actor, 'meetings.create')
}

export function authorizeMeetingsJoin(actor: ActorContext): void {
	if (actor.kind === 'agent') {
		throw new HttpError(403, 'forbidden', 'Agent credentials cannot join live WebRTC media sessions')
	}
	assertAllowed(actor, 'meetings.join')
}

export function authorizeMeetingsHost(actor: ActorContext): void {
	assertAllowed(actor, 'meetings.host')
}

export function authorizeCalendarManage(actor: ActorContext): void {
	assertAllowed(actor, 'meetings.calendar.manage')
}
