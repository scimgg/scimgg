import { LauncherIcon } from '../launcher/launcherIcons';
import './StatusBadge.css';

/**
 * Playable with known limitations: parts rest on thin or unverified evidence.
 *
 * NOT "WIP": these encounters and contracts run end to end, and a player reading "work in
 * progress" one click from Enter hears "broken". Beta says the same thing about our confidence
 * without lying about whether it works.
 */
export function BetaBadge({ compact }: { compact?: boolean }) {
  return <span className={`status-badge${compact ? ' status-badge--compact' : ''}`}>Beta</span>;
}

/** Keep the pair together when a long name leaves room for only one badge. */
export function EncounterBadges({ beta, training }: { beta?: boolean; training: boolean }) {
  if (!beta && !training) return null;
  return (
    <span className="encounter-badges">
      {beta && <BetaBadge />}
      {training && (
        <span className="lessons-available" role="img" aria-label="Lessons available">
          <LauncherIcon glyph="training" />
          Lessons
        </span>
      )}
    </span>
  );
}
