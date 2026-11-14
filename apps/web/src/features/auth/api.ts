import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { LoginInput, PublicUser, RegisterInput, UpdateProfileInput } from '@bk-mart/shared';
import { api, ApiError } from '@/lib/api-client';

const meKey = ['auth', 'me'] as const;

/** The logged-in user, or null for guests (a 401 is an expected answer, not an error). */
export function useCurrentUser() {
  return useQuery({
    queryKey: meKey,
    queryFn: async () => {
      try {
        return await api.get<PublicUser>('/auth/me');
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: 5 * 60 * 1000,
  });
}

export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: LoginInput) => api.post<PublicUser>('/auth/login', input),
    onSuccess: (user) => queryClient.setQueryData(meKey, user),
  });
}

export function useRegister() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RegisterInput) => api.post<PublicUser>('/auth/register', input),
    onSuccess: (user) => queryClient.setQueryData(meKey, user),
  });
}

export function useUpdateProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateProfileInput) => api.patch<PublicUser>('/auth/me', input),
    onSuccess: (user) => {
      queryClient.setQueryData(meKey, user);
      // Reviews carry their author's name, and "is this my review" compares it with the user's.
      void queryClient.invalidateQueries({ queryKey: ['reviews'] });
    },
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<void>('/auth/logout'),
    onSuccess: () => {
      queryClient.setQueryData(meKey, null);
      queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== 'auth' });
    },
  });
}
