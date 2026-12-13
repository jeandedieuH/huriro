import { QueryClient } from '@tanstack/react-query'

export const queryClient = new QueryClient({
	defaultOptions: {
		queries: {
			staleTime: 10_000,
			retry: (failureCount, err) => {
				if (err && typeof err === 'object' && 'status' in err) {
					const status = Number((err as { status: number }).status)
					if (status >= 400 && status < 500) return false
				}
				return failureCount < 2
			},
			refetchOnWindowFocus: true
		}
	}
})
