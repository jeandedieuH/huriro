// Client-side validation for registry tool inputs (P1-8). The generated
// commands embed the TypeBox-emitted JSON Schema; validate and coerce flags
// against it before sending so numeric-looking IDs are never mistyped.

export interface JsonSchema {
	readonly type?: string
	readonly anyOf?: readonly JsonSchema[]
	readonly properties?: Readonly<Record<string, JsonSchema>>
	readonly required?: readonly string[]
	readonly additionalProperties?: boolean
	readonly items?: JsonSchema
	readonly enum?: readonly unknown[]
	readonly const?: unknown
	readonly minimum?: number
	readonly maximum?: number
	readonly minLength?: number
	readonly maxLength?: number
	readonly format?: string
}

const GLOBAL_FLAGS = new Set([
	'url',
	'workspace',
	'profile',
	'json',
	'md',
	'no-input',
	'help',
	'input',
	'input-file',
	'idempotency-key',
	'fields',
	'jq',
	'all',
	'error-format'
])

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function matchesType(type: string | undefined, value: unknown): boolean {
	switch (type) {
		case undefined:
			return true
		case 'object':
			return typeof value === 'object' && value !== null && !Array.isArray(value)
		case 'array':
			return Array.isArray(value)
		case 'string':
			return typeof value === 'string'
		case 'integer':
			return typeof value === 'number' && Number.isInteger(value)
		case 'number':
			return typeof value === 'number' && Number.isFinite(value)
		case 'boolean':
			return typeof value === 'boolean'
		case 'null':
			return value === null
		default:
			return true
	}
}

export function validateJsonSchema(schema: JsonSchema, value: unknown, path = '$'): string[] {
	if (schema.anyOf) {
		const branchErrors = schema.anyOf.map((branch) => validateJsonSchema(branch, value, path))
		if (branchErrors.some((errors) => errors.length === 0)) return []
		const expected = schema.anyOf.map((branch) => branch.const ?? branch.type ?? 'value').join(' | ')
		return [`${path}: expected ${expected}`]
	}
	if ('const' in schema && value !== schema.const) {
		return [`${path}: expected ${JSON.stringify(schema.const)}`]
	}
	if (schema.enum && !schema.enum.includes(value)) {
		return [`${path}: expected one of ${schema.enum.map((v) => JSON.stringify(v)).join(', ')}`]
	}
	if (!matchesType(schema.type, value)) {
		return [
			`${path}: expected ${schema.type ?? 'valid value'}, got ${Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value}`
		]
	}
	const errors: string[] = []
	if (typeof value === 'string') {
		if (schema.minLength !== undefined && value.length < schema.minLength) {
			errors.push(`${path}: must be at least ${schema.minLength} characters`)
		}
		if (schema.maxLength !== undefined && value.length > schema.maxLength) {
			errors.push(`${path}: must be at most ${schema.maxLength} characters`)
		}
		if (schema.format === 'uuid' && !UUID_RE.test(value)) {
			errors.push(`${path}: must be a UUID`)
		}
	}
	if (typeof value === 'number') {
		if (schema.minimum !== undefined && value < schema.minimum) {
			errors.push(`${path}: must be >= ${schema.minimum}`)
		}
		if (schema.maximum !== undefined && value > schema.maximum) {
			errors.push(`${path}: must be <= ${schema.maximum}`)
		}
	}
	if (Array.isArray(value) && schema.items) {
		const items = schema.items
		value.forEach((item, idx) => {
			errors.push(...validateJsonSchema(items, item, `${path}[${idx}]`))
		})
	}
	if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
		const obj = value as Record<string, unknown>
		for (const requiredKey of schema.required ?? []) {
			if (!(requiredKey in obj) || obj[requiredKey] === undefined) {
				errors.push(`${path}.${requiredKey}: required`)
			}
		}
		for (const [key, child] of Object.entries(obj)) {
			const childSchema = schema.properties?.[key]
			if (!childSchema) {
				if (schema.additionalProperties === false) errors.push(`${path}.${key}: unknown field`)
				continue
			}
			errors.push(...validateJsonSchema(childSchema, child, `${path}.${key}`))
		}
	}
	return errors
}

function coerceFlagValue(raw: string | boolean, schema: JsonSchema | undefined): unknown {
	if (!schema) return raw
	if (schema.anyOf) {
		if (typeof raw === 'string') {
			const constMatch = schema.anyOf.find((branch) => 'const' in branch && String(branch.const) === raw)
			if (constMatch) return raw
		}
		const typed = schema.anyOf.find(
			(branch) => branch.type && branch.type !== 'null' && branch.type !== 'string'
		)
		if (typed) return coerceFlagValue(raw, typed)
		return raw
	}
	switch (schema.type) {
		case 'boolean':
			if (typeof raw === 'boolean') return raw
			if (raw === 'true') return true
			if (raw === 'false') return false
			return raw
		case 'integer': {
			if (typeof raw === 'string' && /^-?\d+$/.test(raw.trim())) return Number(raw)
			return raw
		}
		case 'number': {
			if (typeof raw === 'string' && raw.trim() !== '' && Number.isFinite(Number(raw))) {
				return Number(raw)
			}
			return raw
		}
		case 'string':
			// Never coerce numeric-looking identifiers: keep the original string.
			return typeof raw === 'string' ? raw : raw
		case 'array':
		case 'object':
			if (typeof raw !== 'string') return raw
			try {
				return JSON.parse(raw)
			} catch {
				return raw
			}
		default:
			return raw
	}
}

function camelCaseFlag(name: string): string {
	return name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())
}

/**
 * Build a tool input object from `--flag` values using the tool's JSON Schema.
 * Complex arrays/objects must be passed as JSON (or via --input JSON).
 */
export function parseToolFlags(
	flags: Record<string, string | boolean>,
	schema: JsonSchema
): { input: Record<string, unknown> } | { error: string; message: string } {
	const input: Record<string, unknown> = {}
	for (const [flag, raw] of Object.entries(flags)) {
		if (GLOBAL_FLAGS.has(flag)) continue
		const key = camelCaseFlag(flag)
		const propertySchema = schema.properties?.[key]
		if (!propertySchema) {
			return { error: 'unknown_flag', message: `unknown flag --${flag} for this tool` }
		}
		if ((propertySchema.type === 'array' || propertySchema.type === 'object') && typeof raw === 'string') {
			try {
				input[key] = JSON.parse(raw)
			} catch {
				return {
					error: 'invalid_json',
					message: `flag --${flag} expects JSON (use --input JSON for complex inputs)`
				}
			}
			continue
		}
		input[key] = coerceFlagValue(raw, propertySchema)
	}
	return { input }
}

export function formatValidationErrors(errors: readonly string[]): string {
	return errors.slice(0, 5).join('; ')
}
