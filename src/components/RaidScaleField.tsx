import { chosenRaidScale, RAID_SCALE_KEY } from '../encounters/raidScale';
import type { MechanicsConfig } from '../types/simulation';
import { MechanicsChoiceSegments } from './MechanicsSettings';

/** The row's own name for no choice, which is saved as an absent key. */
const AUTO = 'auto';

interface RaidScaleFieldProps {
  config: MechanicsConfig;
  onConfigChange: (config: MechanicsConfig) => void;
  maxScale: number;
  hint?: string;
  /** How many players the next run starts with. */
  players: number;
  /** The scale it starts at. */
  scale: number;
  /** The scale of the fight in progress, which only a restart changes. Absent when this is not its setup. */
  runningScale?: number;
}

export function RaidScaleField({
  config,
  onConfigChange,
  maxScale,
  hint,
  players,
  scale,
  runningScale,
}: RaidScaleFieldProps) {
  const restart = runningScale !== undefined && runningScale !== scale && (
    <span className="configurer-restart">
      <span>Now: {runningScale}</span> <span>On restart: {scale}</span>
    </span>
  );
  // Auto takes the place of 1. Keep each number in its column as the party grows.
  const chosen = chosenRaidScale(config, maxScale);
  const auto = chosen === null || chosen === 1;
  const full = players === maxScale;
  const choices = Array.from({ length: maxScale }, (_, index) => {
    const size = index + 1;
    return size === 1
      ? { value: AUTO, label: 'Auto' }
      : { value: String(size), label: String(size), disabled: size < players };
  });
  return (
    <>
      <div className="mechanics-choice">
        <div className="mechanics-choice-label">
          Raid scale
          {full ? (
            <span className="mechanics-row-note">{players} players (full party)</span>
          ) : auto && !restart ? (
            <span className="mechanics-row-note">Scale {scale}</span>
          ) : null}
        </div>
        <MechanicsChoiceSegments
          label="Raid scale"
          choices={choices}
          selected={choices[auto && !full ? 0 : scale - 1]}
          disabled={full}
          onSelect={(value) => onConfigChange({ ...config, [RAID_SCALE_KEY]: value === AUTO ? undefined : value })}
        />
      </div>
      {restart}
      <p className="raid-scale-hint">
        {full
          ? `A full party always uses scale ${scale}.`
          : !auto && chosen < players
            ? `Your minimum is ${chosen}. Your party has ${players} players.`
            : 'Auto follows your party size. A number sets the minimum.'}
        {hint && <span>{hint}</span>}
      </p>
    </>
  );
}
