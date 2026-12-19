import type { WebsiteDto } from '@kenyx/shared';
import { api } from '../lib/api.ts';
import { useCanReview } from '../lib/session.ts';
import { Failure, Notice, useAction } from './ui.tsx';

/**
 * Photos of the website that could not be made, why (no credit is said plainly), or products that never
 * got one, and one button that makes only those photos; the content stays as it is. Until then the
 * website draws art in their place, so it never shows an empty box.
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
  const count = photos.failed + (photos.missing ?? 0);
  return (
    <>
      <Notice
        kind="warn"
        action={
          canReview && (
            <button disabled={again.isPending || busy || !!site.activeJobId} onClick={() => again.mutate()}>
              {photos.failed
                ? 'Make the photos again'
                : count === 1
                  ? 'Make the photo'
                  : `Make ${count} photos`}
            </button>
          )
        }
      >
        <strong>{photos.reason}</strong> {photos.action}{' '}
        <span className="muted">
          {photos.failed > 0 &&
            !!photos.missing &&
            `${photos.failed} failed and ${photos.missing} product${photos.missing === 1 ? ' has' : 's have'} none yet. `}
          {count === 1 ? '1 photo is' : `${count} photos are`} drawn as an icon or colour art until then.
        </span>
      </Notice>
      <Failure error={again.error} />
    </>
  );
}
