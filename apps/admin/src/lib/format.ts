export function formatUsdCents(cents: number): string {
	return new Intl.NumberFormat('en-US', {
		style: 'currency',
		currency: 'USD',
		maximumFractionDigits: cents % 100 === 0 ? 0 : 2
	}).format(cents / 100)
}

export function formatNumber(n: number): string {
	return new Intl.NumberFormat('en-US').format(n)
}

export function formatBytes(bytes: number): string {
	if (bytes <= 0) return '0 B'
	const units = ['B', 'KB', 'MB', 'GB', 'TB']
	const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
	const value = bytes / 1024 ** idx
	return `${value >= 100 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`
}

export function formatDateTime(iso: string | null | undefined): string {
	if (!iso) return '—'
	const ms = Date.parse(iso)
	if (!Number.isFinite(ms)) return iso
	return new Intl.DateTimeFormat('en-US', {
		month: 'short',
		day: 'numeric',
		year: 'numeric',
		hour: '2-digit',
		minute: '2-digit'
	}).format(new Date(ms))
}

export function formatRelativeTime(iso: string | null | undefined): string {
	if (!iso) return '—'
	const ms = Date.parse(iso)
	if (!Number.isFinite(ms)) return '—'
	const diffSec = Math.round((ms - Date.now()) / 1000)
	const abs = Math.abs(diffSec)
	if (abs < 60) return diffSec >= 0 ? `in ${abs}s` : `${abs}s ago`
	if (abs < 3600) {
		const m = Math.round(abs / 60)
		return diffSec >= 0 ? `in ${m}m` : `${m}m ago`
	}
	if (abs < 86400) {
		const h = Math.round(abs / 3600)
		return diffSec >= 0 ? `in ${h}h` : `${h}h ago`
	}
	const d = Math.round(abs / 86400)
	return diffSec >= 0 ? `in ${d}d` : `${d}d ago`
}
