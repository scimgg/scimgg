import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CUSTOM_PRESET_KEY, resolveSelectedPresetKey } from '../components/EncounterPanel.helpers';
import { resolveEncounterPresetsKey } from '../core/encounters/variantTypes';
import {
  type CustomEquipmentPreset,
  findMatchingCustomEquipmentPreset,
  getCustomEquipmentPresets,
} from '../data/customEquipmentPresets';
import { sanitizeEquipmentAgainstCatalog } from '../data/equipmentSanitization';
import { EQUIPMENT_PRESETS } from '../data/playerPresets';
import { canonicalEncounterKind } from '../encounters/catalog';
import { encounterControlsForKind } from '../encounters/modules';
import { encounterRegistry } from '../encounters/registry';
import type { PlayerEquipment } from '../rs/model/PlayerModelLoader';
import { type CombatSupplies, cloneCombatSupplies, type EncounterLoadout } from '../types/encounterLoadout';
import type { Inventory } from '../types/inventory';
import { type MechanicsConfig, mergeMechanicsConfig } from '../types/simulation';
import { cloneEquipment, cloneInventory } from '../util/loadoutUtils';
import { loadSetting, saveSetting } from '../util/storage';
import {
  cloneEncounterLoadout,
  type EncounterLoadoutMap,
  getDefaultLoadout,
  normalizeLoadoutMap,
} from './encounterLoadoutStorage';
import { loadCustomEquipmentPresets } from './useCustomEquipmentPresets';

const STORAGE_KEY = 'osrs-encounter-equipment';

type SavedMechanics = Readonly<Record<string, Partial<MechanicsConfig>>>;
/** Presets key -> the preset its saved setup starts in, for encounters whose default follows the setup. */
type SetupDefaultPresets = Readonly<Record<string, string>>;

const NO_SAVED_MECHANICS: SavedMechanics = {};

function loadoutForUse(loadout: EncounterLoadout): EncounterLoadout {
  return {
    ...cloneEncounterLoadout(loadout),
    equipment: sanitizeEquipmentAgainstCatalog(loadout.equipment),
  };
}

/**
 * The preset (its `EQUIPMENT_PRESETS` key) a setup of `kind` with `mechanics` (saved overrides or a
 * whole config) starts in, where the encounter's default follows its setup
 * (`EncounterDescriptor.defaultPreset`); undefined where it is simply the first preset.
 */
export function setupDefaultPreset(kind: string, mechanics: Readonly<Partial<MechanicsConfig>>): string | undefined {
  const defaultPreset = encounterRegistry.getDescriptorForKind(kind)?.defaultPreset;
  return defaultPreset?.(mergeMechanicsConfig(encounterControlsForKind(kind)?.defaultMechanicsConfig, mechanics));
}

/** Each encounter's default preset where it follows the saved setup, by presets key. */
function setupDefaultPresets(savedMechanics: SavedMechanics): SetupDefaultPresets {
  const defaults: Record<string, string> = {};
  for (const kind of encounterRegistry.getRegisteredKinds()) {
    const descriptor = encounterRegistry.getDescriptor(kind);
    const preset = descriptor && setupDefaultPreset(kind, savedMechanics[kind] ?? {});
    if (descriptor && preset !== undefined) defaults[resolveEncounterPresetsKey(kind, descriptor.variants)] = preset;
  }
  return defaults;
}

/**
 * The saved loadout once a deliberate setup change has moved the setup's default preset to
 * `presetKey`: that set where the player wears an unmodified shipped set other than it, else the saved
 * loadout unchanged. A loadout matching one of the player's own saved sets (`customPresets`) stays,
 * even where it also matches a shipped one, as does every edited or imported loadout. With nothing
 * saved the default already follows the setup. Pure.
 */
export function followDefaultPreset(
  saved: EncounterLoadout | undefined,
  presetsKey: string,
  presetKey: string,
  customPresets: readonly CustomEquipmentPreset[],
): EncounterLoadout | undefined {
  const shipped = Object.entries(EQUIPMENT_PRESETS[presetsKey] ?? {}).filter(([, preset]) => !preset.isFallback);
  if (!saved || !shipped.some(([key]) => key === presetKey)) return saved;
  const worn = loadoutForUse(saved);
  const wornPreset = resolveSelectedPresetKey(shipped, worn);
  if (wornPreset === CUSTOM_PRESET_KEY || wornPreset === presetKey) return saved;
  if (findMatchingCustomEquipmentPreset(customPresets, worn)) return saved;
  return getDefaultLoadout(presetsKey, presetKey);
}

/**
 * The saved loadout per encounter. `savedMechanics` is the saved setup per encounter kind
 * (`mechanicsConfigPerEncounter`): with nothing saved, an encounter whose default preset follows its
 * setup starts in that setup's default. A saved loadout changes only through a setter,
 * `commitSetupLoadout` or `keepLoadoutThroughReset`, never by watching the setup, so a reset of the
 * setup and its undo leave the worn gear.
 */
export function useEncounterEquipment(savedMechanics: SavedMechanics = NO_SAVED_MECHANICS) {
  const needsInitialSave = useRef(false);
  // Keep catalog-omitted ids in state/storage: an item may return to the catalog later.
  const [map, setMap] = useState<EncounterLoadoutMap>(() => {
    const normalized = normalizeLoadoutMap(loadSetting<unknown>(STORAGE_KEY));
    needsInitialSave.current = normalized.repaired;
    return normalized.map;
  });
  const isInitial = useRef(true);

  const defaults = useMemo(() => setupDefaultPresets(savedMechanics), [savedMechanics]);
  // Read by the setters, which stay stable: an edit on nothing saved edits the setup's default.
  const defaultsRef = useRef(defaults);
  defaultsRef.current = defaults;
  const defaultLoadout = useCallback(
    (encounterKind: string) => getDefaultLoadout(encounterKind, defaultsRef.current[encounterKind]),
    [],
  );

  useEffect(() => {
    if (isInitial.current) {
      isInitial.current = false;
      if (!needsInitialSave.current) return;
      needsInitialSave.current = false;
    }
    saveSetting(STORAGE_KEY, map);
  }, [map]);

  // Every read and write goes through the kind's canonical key, so a retired kind (`zuk`) and the
  // encounter that now owns it share one saved loadout.
  const getLoadout = useCallback(
    (requestedKind: string): EncounterLoadout => {
      const encounterKind = canonicalEncounterKind(requestedKind);
      return loadoutForUse(map[encounterKind] ?? getDefaultLoadout(encounterKind, defaults[encounterKind]));
    },
    [map, defaults],
  );

  const getEquipment = useCallback(
    (encounterKind: string): PlayerEquipment => cloneEquipment(getLoadout(encounterKind).equipment),
    [getLoadout],
  );

  const getInventory = useCallback(
    (encounterKind: string): Inventory => cloneInventory(getLoadout(encounterKind).inventory),
    [getLoadout],
  );

  const getSupplies = useCallback(
    (encounterKind: string): CombatSupplies => cloneCombatSupplies(getLoadout(encounterKind).supplies),
    [getLoadout],
  );

  // Explicit edits save what the player sees; other encounters retain their hidden saved ids.
  const setLoadout = useCallback((requestedKind: string, loadout: EncounterLoadout) => {
    const encounterKind = canonicalEncounterKind(requestedKind);
    setMap((previous) => ({ ...previous, [encounterKind]: loadoutForUse(loadout) }));
  }, []);

  /**
   * A deliberate change of `kind`'s setup from `before` to `after` (a start-wave pick in the setup or
   * Practice, a setup link's or an entry's own setup), as saved overrides or whole configs. Where it
   * moves the default preset (a Colosseum start wave across Sol), a worn shipped set moves with it
   * (`followDefaultPreset`), saved at once. Returns the loadout `after` starts in, for an entry that
   * starts it in this same handler. A reset and its undo are not setup changes in this sense.
   */
  const commitSetupLoadout = useCallback(
    (
      kind: string,
      before: Readonly<Partial<MechanicsConfig>>,
      after: Readonly<Partial<MechanicsConfig>>,
    ): EncounterLoadout => {
      const presetsKey = canonicalEncounterKind(
        resolveEncounterPresetsKey(kind, encounterRegistry.getDescriptorForKind(kind)?.variants),
      );
      const to = setupDefaultPreset(kind, after);
      if (to === undefined || to === setupDefaultPreset(kind, before)) {
        return loadoutForUse(map[presetsKey] ?? getDefaultLoadout(presetsKey, to));
      }
      // Read once, at the change: the picker writes every edit of the player's own sets straight back.
      const customPresets = getCustomEquipmentPresets(loadCustomEquipmentPresets(), presetsKey);
      const followed = followDefaultPreset(map[presetsKey], presetsKey, to, customPresets);
      setMap((previous) => {
        const next = followDefaultPreset(previous[presetsKey], presetsKey, to, customPresets);
        return next === undefined || next === previous[presetsKey] ? previous : { ...previous, [presetsKey]: next };
      });
      return loadoutForUse(followed ?? getDefaultLoadout(presetsKey, to));
    },
    [map],
  );

  /**
   * A reset of `kind`'s saved setup from `before` to its defaults, which changes no gear. With nothing
   * saved the worn set is the default `before` starts in; where the reset moves that default (a
   * Colosseum start wave across Sol), it is saved first, so the reset, its undo and any later edit all
   * keep it.
   */
  const keepLoadoutThroughReset = useCallback((kind: string, before: Readonly<Partial<MechanicsConfig>>) => {
    const presetsKey = canonicalEncounterKind(
      resolveEncounterPresetsKey(kind, encounterRegistry.getDescriptorForKind(kind)?.variants),
    );
    const worn = setupDefaultPreset(kind, before);
    if (worn === setupDefaultPreset(kind, {})) return;
    setMap((previous) =>
      previous[presetsKey] ? previous : { ...previous, [presetsKey]: getDefaultLoadout(presetsKey, worn) },
    );
  }, []);

  const setEquipment = useCallback(
    (requestedKind: string, equipment: PlayerEquipment) => {
      const encounterKind = canonicalEncounterKind(requestedKind);
      setMap((previous) => ({
        ...previous,
        [encounterKind]: {
          ...(previous[encounterKind] ?? defaultLoadout(encounterKind)),
          equipment: sanitizeEquipmentAgainstCatalog(equipment),
        },
      }));
    },
    [defaultLoadout],
  );

  const setInventory = useCallback(
    (requestedKind: string, inventory: Inventory) => {
      const encounterKind = canonicalEncounterKind(requestedKind);
      setMap((previous) => ({
        ...previous,
        [encounterKind]: {
          ...loadoutForUse(previous[encounterKind] ?? defaultLoadout(encounterKind)),
          inventory: cloneInventory(inventory),
        },
      }));
    },
    [defaultLoadout],
  );

  const setSupplies = useCallback(
    (requestedKind: string, supplies: CombatSupplies) => {
      const encounterKind = canonicalEncounterKind(requestedKind);
      setMap((previous) => ({
        ...previous,
        [encounterKind]: {
          ...loadoutForUse(previous[encounterKind] ?? defaultLoadout(encounterKind)),
          supplies: cloneCombatSupplies(supplies),
        },
      }));
    },
    [defaultLoadout],
  );

  return {
    getEquipment,
    getInventory,
    getSupplies,
    getLoadout,
    setEquipment,
    setInventory,
    setSupplies,
    setLoadout,
    commitSetupLoadout,
    keepLoadoutThroughReset,
  } as const;
}
