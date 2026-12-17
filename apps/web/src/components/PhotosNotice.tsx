import type { WebsiteDto } from '@kenyx/shared';
import { api } from '../lib/api.ts';
import { useCanReview } from '../lib/session.ts';
import { Failure, Notice, useAction } from './ui.tsx';

/**
 * Photos of the website that could not be made, why (no credit is said plainly), and one button that
 * makes only those photos again; the content stays as it is. Until then the website draws art in
 * their place, so it never shows an empty box.
 */
export function PhotosNotice({
  site,
  busy = false,
  onJob,
}: {
  site: WebsiteDto;
  busy?: boolean;
  onJob?: (id: string) => void;
}) {
  const canReview = useCanReview();
  const again = useAction(async () => {
    const { jobId } = await api.makePhotos(site.businessId);
    onJob?.(jobId);
  });
  const photos = site.photos;
  if (!photos) return null;
  return (
    <>
      <Notice
        kind="warn"
        action={
          canReview && (
            <button disabled={again.isPending || busy || !!site.activeJobId} onClick={() => again.mutate()}>
              Make the photos again
            </button>
          )
        }
      >
        <strong>{photos.reason}</strong> {photos.action}{' '}
        <span className="muted">
          {photos.failed === 1 ? '1 photo is' : `${photos.failed} photos are`} drawn as colour art until then.
        </span>
      </Notice>
      <Failure error={again.error} />
    </>
  );
}
