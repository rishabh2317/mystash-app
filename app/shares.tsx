/** Preserve the existing /shares deep link as the unified Find history entry. */
import { Redirect, type Href } from 'expo-router';
import { FIND_ROUTES } from '@/src/ui/find';
export default function YourSharesScreen() { return <Redirect href={FIND_ROUTES.history as Href} />; }
