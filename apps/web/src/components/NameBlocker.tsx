import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.ts';
import { nameUnconfirmed } from '../lib/startup.ts';

/** For the team: a link to the business when its name still has to be confirmed before approval. */
export function NameBlocker({ businessId }: { businessId: string }) {
  const business = useQuery({ queryKey: ['business', businessId], queryFn: () => api.business(businessId) });
  if (!nameUnconfirmed(business.data?.flags)) return null;
  return (
    <Link className="button quiet name-blocker" to={`/admin/businesses/${businessId}`}>
      Name not confirmed
    </Link>
  );
}
