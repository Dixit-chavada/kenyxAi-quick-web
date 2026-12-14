import type { UserDto } from '@kenyx/shared';
import { createContext, use } from 'react';

export const UserContext = createContext<UserDto | null>(null);
export const useUser = () => use(UserContext)!;
/** Hides buttons the server would refuse anyway. */
export const useCanReview = () => useUser().role !== 'OPERATOR';
