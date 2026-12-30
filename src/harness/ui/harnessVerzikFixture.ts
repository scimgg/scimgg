import { VERZIK_CONTROLS, VERZIK_START_KEY } from '../../encounters/verzik/VerzikEncounter';
import { PERSISTED_SETTINGS_KEY } from '../../hooks/usePersistedSettings';
import { loadSetting, saveSetting } from '../../util/storage';
import type { HarnessOptions } from './harnessOptions';

/** The Start choices the Verzik setup offers (P2, P3, Webs, Enrage), the values `?verzikStart=` takes. */
export const HARNESS_VERZIK_STARTS: readonly string[] =
  VERZIK_CONTROLS.mechanicsToggles.find(({ key }) => key === VERZIK_START_KEY)?.choices?.map(({ value }) => value) ??
  [];

/**
 * Saves `?verzikStart=` as Verzik's Start before the app mounts, as the setup control saves a player's
 * choice, so the fight is entered at that start like any saved one (`seedHarnessColosseumStartWave`
 * does the same for the Colosseum). Call after the harness storage namespace is installed: it writes
 * only harness storage, and the value stays there for later harness runs until changed or reset.
 */
export function seedHarnessVerzikStart(options: Pick<HarnessOptions, 'verzikStart'>): void {
  if (options.verzikStart === null) return;
  const stored = loadSetting<Record<string, unknown>>(PERSISTED_SETTINGS_KEY);
  const settings = stored !== null && typeof stored === 'object' ? stored : {};
  const rawPerEncounter = settings.mechanicsConfigPerEncounter;
  const perEncounter =
    rawPerEncounter !== null && typeof rawPerEncounter === 'object'
      ? (rawPerEncounter as Record<string, Record<string, unknown>>)
      : {};
  saveSetting(PERSISTED_SETTINGS_KEY, {
    ...settings,
    mechanicsConfigPerEncounter: {
      ...perEncounter,
      verzik: { ...perEncounter.verzik, [VERZIK_START_KEY]: options.verzikStart },
    },
  });
}
