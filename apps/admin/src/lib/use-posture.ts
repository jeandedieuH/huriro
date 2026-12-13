import { useQuery } from '@tanstack/react-query'
import { adminApi } from './api'

export function useAdminPosture() {
	return useQuery({
		queryKey: ['admin', 'me'],
		queryFn: () => adminApi.getMe(),
		staleTime: 30_000
	})
}
