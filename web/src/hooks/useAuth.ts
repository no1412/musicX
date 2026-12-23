import { useQuery } from '@tanstack/react-query'
import { ApiError, get } from '../lib/api'
import type { AuthStatus, MeResponse, User } from '../lib/types'

export function useAuthStatus() {
  return useQuery({
    queryKey: ['auth', 'status'],
    queryFn: () => get<AuthStatus>('/auth/status'),
    staleTime: 10_000,
    retry: false,
  })
}

export function useMe() {
  return useQuery({
    queryKey: ['me'],
    queryFn: async (): Promise<MeResponse | null> => {
      try {
        return await get<MeResponse>('/me')
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return null
        throw err
      }
    },
    retry: false,
    staleTime: 60_000,
  })
}

export function useCurrentUser(): User | null {
  const { data } = useMe()
  return data?.user ?? null
}

export function useMyLibraries() {
  const { data } = useMe()
  return data?.libraries ?? []
}
