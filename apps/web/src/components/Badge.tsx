import type { SessionStatus, WebsiteStatus } from '@kenyx/shared';
import { sessionLabel, websiteLabel, type Tone } from '../lib/labels.ts';
import { Mark } from './Mark.tsx';

export function Badge({ tone, text }: { tone: Tone; text: string }) {
  return (
    <span className={`badge ${tone}`}>
      <Mark tone={tone} />
      {text}
    </span>
  );
}
export const SessionBadge = ({ status }: { status: SessionStatus }) => <Badge {...sessionLabel(status)} />;
export const WebsiteBadge = ({ status }: { status: WebsiteStatus }) => <Badge {...websiteLabel(status)} />;
