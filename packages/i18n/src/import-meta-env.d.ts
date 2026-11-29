// bun-types declares import.meta.env as a bare index signature, so
// noPropertyAccessFromIndexSignature rejects import.meta.env.DEV — augment the
// vite-style boolean props vite statically replaces in production builds.
declare global {
	interface ImportMetaEnv {
		readonly DEV: boolean
		readonly PROD: boolean
	}
}

export {}
