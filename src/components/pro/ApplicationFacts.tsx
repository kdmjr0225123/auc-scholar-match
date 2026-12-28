import { ExternalLink } from 'lucide-react';
import { formatDeadline } from '@/lib/dates';
import { track } from '@/lib/analytics';
import type { Scholarship } from '@/types/database';

type Facts = Pick<Scholarship, 'id' | 'deadline' | 'application_url' | 'application_requirements' | 'link_status'>;

/** Deadline, what the application asks for, and the way out to the real form. */
export function ApplicationFacts({ scholarship: s }: { scholarship: Facts }) {
  const showLink = !!s.application_url && s.link_status !== 'broken';
  return (
    <div className="pro-facts">
      <div className="pro-facts-top">
        <span>{s.deadline ? `Due ${formatDeadline(s.deadline)}` : 'No deadline listed'}</span>
        {showLink && (
          <a href={s.application_url} target="_blank" rel="noopener noreferrer"
            onClick={() => track('apply_clicked', { scholarship_id: s.id, surface: 'pro' })}>
            Open the application <ExternalLink size={13} />
          </a>
        )}
      </div>
      {s.application_requirements && <p>They ask for: {s.application_requirements}</p>}
    </div>
  );
}
