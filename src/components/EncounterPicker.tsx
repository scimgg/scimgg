import type React from 'react';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import './EncounterPicker.css';
import type {
  EncounterCredits as Credits,
  EncounterDescriptor,
  EncounterRegistry,
} from '../core/encounters/encounterFactory';
import type { EncounterVariant } from '../core/encounters/types';
import { isEncounterListed } from '../encounters/catalog';
import { ESC_PRIORITY, useEscapeLayer } from '../hooks/useEscapeLayer';
import { ReportIssues } from './CommunityLinks';
import { EncounterCredits } from './EncounterCredits';
import {
  type EncounterPresentation,
  encounterPresentationModuleForKind,
  VARIANT_REWARD_ICON,
} from './encounterPickerMeta';
import { PixelSprite } from './PixelSprite';
import { hasTrainingForEncounter } from './trainingCourses';
import { useBackdropDismiss } from './ui/backdropDismiss';
import { CloseButton } from './ui/CloseButton';
import { sheet } from './ui/mobileSheet';
import { OsrsButton } from './ui/OsrsButton';
import { EncounterBadges } from './ui/StatusBadge';
import { useCenteredModalSnap } from './ui/useCenteredModalSnap';

interface EncounterPickerProps {
  isOpen: boolean;
  onClose: () => void;
  onEnter: (kind: string) => void;
  onConfigure: (kind: string, displayName: string, description: string) => void;
  /**
   * Optional callback for the "Tutorial mode" entry point. When provided, the
   * selected boss gets a Learn action that loads the encounter and opens
   * the tutorial picker pre-scoped to it. Hidden when the boss has zero tutorials.
   */
  onTutorialMode?: (kind: string) => void;
  /**
   * Encounter kind the user is currently in (e.g. 'yama_p3'). When it is
   * present and selectable in the rail, it becomes the default selection on
   * open. Null/absent (or a lobby/unlisted kind) falls back to the first
   * available boss.
   */
  currentEncounterKind?: string | null;
  /**
   * What to open on instead, chosen in the quick search: a rail entry (base kind or encounter
   * group id) and optionally one of its rows (a contract, or a group's stage). A stage's own kind
   * opens its group on that stage. Read on the open transition only, like `currentEncounterKind`.
   */
  initialSelection?: { readonly kind: string; readonly variantId?: string } | null;
  encounterRegistry: EncounterRegistry;
}

export interface BossCard {
  /** The rail key: the encounter's base kind, or the group's id for an encounter group. */
  kind: string;
  title: string;
  description: string;
  /** The line under the title in the rail. */
  subtitle: string;
  /** The rail section it is listed under: its presentation's, else Bosses. */
  section: string;
  /** What a search matches the card itself on (its section's name too); its rows match on their own words. */
  searchText: string;
  isWorkInProgress: boolean;
  /** The kind Train loads, when a tutorial targets this card's encounter (or a stage of it). */
  tutorialKind: string | null;
  /** The detail list's rows: the boss's contracts. */
  variants: EncounterVariant[];
  presentation: EncounterPresentation;
  credits: Credits | undefined;
}

const LOBBY_KIND = 'lobby';

/**
 * The fights the rail offers, in registry order; the quick search indexes the same list. The lobby
 * is the "Return to Lobby" footer link instead, and an unlisted encounter (`catalog.ts`) is reached
 * by its URL only.
 */
export function encounterRailDescriptors(registry: EncounterRegistry): EncounterDescriptor[] {
  return registry
    .getRegisteredKinds()
    .map((kind) => registry.getDescriptor(kind))
    .filter((desc): desc is EncounterDescriptor => !!desc && desc.kind !== LOBBY_KIND && isEncounterListed(desc.kind));
}

/** Neutral glyph for contracts that grant no reward (e.g. "No Contract"). */
function RewardGlyph() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false">
      <path
        d="M10 2l2 5 5 .4-3.8 3.3 1.2 4.9L10 13.2 5.4 15.6l1.2-4.9L2.8 7.4 7.8 7z"
        stroke="currentColor"
        strokeWidth="1.1"
      />
    </svg>
  );
}

/**
 * The rail's sections, each holding its cards in the order given (registry order). A section comes
 * where its first card does, so the rail's first card stays the list's first, the one the picker
 * falls back to selecting; a section with no cards is not listed.
 */
function railSections(cards: readonly BossCard[]): { section: string; cards: BossCard[] }[] {
  const sections = new Map<string, BossCard[]>();
  for (const card of cards) {
    const section = sections.get(card.section);
    if (section) section.push(card);
    else sections.set(card.section, [card]);
  }
  return [...sections].map(([section, sectionCards]) => ({ section, cards: sectionCards }));
}

/** Group variants by their `group` field, preserving order; ungrouped first. */
function groupVariants(variants: readonly EncounterVariant[]) {
  const groups: { group: string | null; items: EncounterVariant[] }[] = [];
  let current: { group: string | null; items: EncounterVariant[] } | null = null;
  for (const v of variants) {
    const g = v.group ?? null;
    if (!current || current.group !== g) {
      current = { group: g, items: [] };
      groups.push(current);
    }
    current.items.push(v);
  }
  return groups;
}

/** The listed cards in registry order, shared by the picker and Explore. */
export function useEncounterCards(encounterRegistry: EncounterRegistry): BossCard[] {
  return useMemo<BossCard[]>(() => {
    const cards: BossCard[] = [];
    for (const desc of encounterRailDescriptors(encounterRegistry)) {
      const presentation = encounterPresentationModuleForKind(desc.kind)?.presentation ?? {};
      const variants = desc.variants ?? [];
      const section = presentation.section ?? 'Bosses';
      cards.push({
        kind: desc.kind,
        title: presentation.title ?? desc.displayName,
        description: desc.description,
        subtitle: variants.length > 0 ? `${variants.length} contracts` : (presentation.tagline ?? desc.description),
        section,
        searchText: [
          presentation.title,
          desc.displayName,
          desc.description,
          presentation.tagline,
          presentation.setupContext,
          section,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase(),
        isWorkInProgress: desc.isWorkInProgress ?? false,
        tutorialKind: hasTrainingForEncounter(desc.kind) ? desc.kind : null,
        variants,
        presentation,
        credits: desc.credits,
      });
    }
    return cards;
  }, [encounterRegistry]);
}

/** What `boss` can be started as: its contracts, or the one row of a fight without any. */
export function encounterEntries(boss: BossCard): readonly EncounterVariant[] {
  if (boss.variants.length) return boss.variants;
  return [
    {
      id: boss.kind,
      encounterKind: boss.kind,
      name: boss.presentation.entryName ?? 'Standard Fight',
      subtitle: boss.description,
      available: true,
    },
  ];
}

/** Mounted with the open picker, so each opening starts from a fresh query and selection. */
function useEncounterSelection(
  encounterRegistry: EncounterRegistry,
  currentEncounterKind: string | null,
  initialSelection: EncounterPickerProps['initialSelection'],
) {
  const [search, setSearch] = useState('');
  const bosses = useEncounterCards(encounterRegistry);

  // Contract kinds have no descriptor of their own. Resolve them to their parent.
  const [selectedKind, setSelectedKind] = useState(() => {
    const live =
      currentEncounterKind &&
      (encounterRegistry.getDescriptorForKind(currentEncounterKind)?.kind ?? currentEncounterKind);
    return (
      bosses.find((b) => b.kind === initialSelection?.kind)?.kind ??
      bosses.find((b) => b.kind === live)?.kind ??
      bosses[0]?.kind
    );
  });
  const [selectedIndex, setSelectedIndex] = useState(() => {
    const requested = bosses.find((b) => b.kind === initialSelection?.kind);
    return Math.max(0, requested?.variants.findIndex((v) => v.id === initialSelection?.variantId) ?? 0);
  });
  const query = search.trim().toLowerCase();
  const railBosses = useMemo(
    () =>
      bosses.flatMap((boss) => {
        if (boss.searchText.includes(query)) return [boss];
        const variants = boss.variants.filter((v) => `${v.name} ${v.subtitle}`.toLowerCase().includes(query));
        return variants.length ? [{ ...boss, variants }] : [];
      }),
    [bosses, query],
  );
  const selectedBoss = railBosses.find((b) => b.kind === selectedKind) ?? railBosses[0] ?? null;
  const sections = useMemo(() => railSections(railBosses), [railBosses]);
  const entries = useMemo(() => (selectedBoss ? encounterEntries(selectedBoss) : []), [selectedBoss]);
  return {
    search,
    selectedBoss,
    selectedIndex,
    setSelectedIndex,
    sections,
    entries,
    filter(value: string) {
      setSearch(value);
      setSelectedIndex(0);
    },
    select(kind: string) {
      setSelectedKind(kind);
      setSelectedIndex(0);
    },
  };
}

export function EncounterPicker(props: EncounterPickerProps) {
  return props.isOpen ? <OpenEncounterPicker {...props} /> : null;
}

function OpenEncounterPicker({
  onClose,
  onEnter,
  onConfigure,
  onTutorialMode,
  currentEncounterKind = null,
  initialSelection,
  encounterRegistry,
}: EncounterPickerProps) {
  const { search, filter, select, selectedBoss, selectedIndex, setSelectedIndex, sections, entries } =
    useEncounterSelection(encounterRegistry, currentEncounterKind, initialSelection);
  const inputRef = useRef<HTMLInputElement>(null);
  const selectedRailRef = useRef<HTMLButtonElement | null>(null);
  const selectedContractRef = useRef<HTMLDivElement | null>(null);
  const pendingContractScrollRef = useRef<number | null>(selectedIndex > 0 ? selectedIndex : null);
  const cardRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLElement>(null);
  useCenteredModalSnap(cardRef, true);
  const backdropDismiss = useBackdropDismiss(cardRef, onClose);
  useEscapeLayer(ESC_PRIORITY.ENCOUNTER_PICKER, true, onClose);
  useEffect(() => {
    const t = setTimeout(() => inputRef.current?.focus(), 50);
    return () => clearTimeout(t);
  }, []);

  // Keep the selected rail entry visible (default selection may sit below the
  // fold; keyboard/search-driven selection changes too). `nearest` makes this a
  // no-op when the row is already on screen.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-scroll when the selected boss changes.
  useEffect(() => {
    // Optional-call guarded: jsdom does not implement scrollIntoView.
    selectedRailRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [selectedBoss?.kind]);

  // Likewise the contract a quick search chose, which can sit below the fold: once, when its row is
  // the selected one. Not on every selection change, or hovering a half-visible row would scroll
  // the list under the pointer.
  useEffect(() => {
    if (pendingContractScrollRef.current !== selectedIndex) return;
    pendingContractScrollRef.current = null;
    selectedContractRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [selectedIndex]);

  const enterKind = (kind: string) => {
    onEnter(kind);
    onClose();
  };
  const configureVariant = (v: EncounterVariant) => {
    onConfigure(v.encounterKind, v.name, v.subtitle);
    onClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (entries.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % entries.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev - 1 + entries.length) % entries.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const v = entries[selectedIndex];
      if (v?.available) configureVariant(v);
    }
  };

  const hasLobby = encounterRegistry.hasKind(LOBBY_KIND);

  // Only real art: a fight without a thumbnail lists by its name alone.
  const renderThumb = (boss: BossCard) => {
    const { thumb, thumbFit } = boss.presentation;
    if (!thumb) return null;
    return (
      <span className={`picker-boss-pic picker-boss-pic--${thumbFit ?? 'contain'}`}>
        <img crossOrigin="anonymous" src={thumb} alt="" />
      </span>
    );
  };

  const presentation = selectedBoss?.presentation;
  const tutorialKind = selectedBoss?.tutorialKind ?? null;
  const showTrain = !!onTutorialMode && tutorialKind !== null;

  return (
    <div className="picker-overlay" {...sheet.overlay} {...backdropDismiss}>
      <div className="picker-backdrop" />
      <div
        className="picker centered-modal-snap"
        {...sheet.card}
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-label="Encounters"
        onMouseDown={(event) => {
          if ((event.target as HTMLElement).closest('button')) event.preventDefault();
        }}
      >
        <CloseButton className="picker-close" {...sheet.close} onClick={onClose} aria-label="Close" />
        <aside className="picker-rail">
          <div className="picker-rail-head">
            <h2>Encounters</h2>
            <div className="picker-search">
              <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <circle cx="7" cy="7" r="5" stroke="currentColor" strokeWidth="1.5" />
                <path d="M11 11l3 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
              <input
                ref={inputRef}
                type="text"
                aria-label="Search encounters"
                placeholder="Search encounters..."
                value={search}
                onChange={(e) => filter(e.target.value)}
                onKeyDown={handleKeyDown}
              />
            </div>
          </div>

          <label className="picker-mobile-select">
            <span>Encounter</span>
            <select value={selectedBoss?.kind ?? ''} onChange={(event) => select(event.target.value)}>
              {sections.length === 0 && <option value="">No encounters found</option>}
              {sections.map(({ section, cards }) => (
                <optgroup key={section} label={section}>
                  {cards.map((boss) => {
                    const tags = [boss.isWorkInProgress && 'Beta', boss.tutorialKind && 'Lessons'].filter(Boolean);
                    return (
                      <option key={boss.kind} value={boss.kind}>
                        {tags.length ? `${boss.title} (${tags.join(', ')})` : boss.title}
                      </option>
                    );
                  })}
                </optgroup>
              ))}
            </select>
          </label>

          <div className="picker-rail-scroll">
            {sections.map(({ section, cards }) => (
              <Fragment key={section}>
                <div className="picker-rail-section">{section}</div>
                {cards.map((boss) => (
                  <button
                    key={boss.kind}
                    type="button"
                    tabIndex={-1}
                    aria-pressed={boss.kind === selectedBoss?.kind}
                    ref={boss.kind === selectedBoss?.kind ? selectedRailRef : null}
                    className={`picker-boss${boss.kind === selectedBoss?.kind ? ' active' : ''}`}
                    onClick={() => select(boss.kind)}
                  >
                    {renderThumb(boss)}
                    <span className="picker-boss-meta">
                      <span className="picker-boss-heading">
                        <span className="picker-boss-name">{boss.title}</span>
                        <EncounterBadges beta={boss.isWorkInProgress} training={!!boss.tutorialKind} />
                      </span>
                      <span className="picker-boss-sub">{boss.subtitle}</span>
                    </span>
                  </button>
                ))}
              </Fragment>
            ))}
          </div>
        </aside>

        <section className="picker-detail" ref={detailRef}>
          {selectedBoss && presentation ? (
            <div className="picker-detail-scroll">
              <div className="picker-hero">
                {presentation.heroArt && (
                  <div className={`picker-hero-art${presentation.heroArtFull ? ' picker-hero-art--full' : ''}`}>
                    <img crossOrigin="anonymous" src={presentation.heroArt} alt={selectedBoss.title} />
                  </div>
                )}
                <div className="picker-hero-text">
                  <div className="picker-hero-title">
                    <h1>{selectedBoss.title}</h1>
                    {/* For a list of contracts, mark the exact fight below instead of the whole list. */}
                    <EncounterBadges
                      beta={selectedBoss.isWorkInProgress}
                      training={selectedBoss.variants.length === 0 && !!tutorialKind}
                    />
                  </div>
                  <EncounterCredits key={selectedBoss.kind} credits={selectedBoss.credits} frameRef={detailRef} />
                  {presentation.tagline && <span className="picker-hero-tag">{presentation.tagline}</span>}
                  {(presentation.blurb || selectedBoss.isWorkInProgress) && (
                    /* One paragraph, so the note adds no gap to the hero column. */
                    <p>
                      {presentation.blurb}
                      {selectedBoss.isWorkInProgress && (
                        <>
                          {presentation.blurb && ' '}
                          <ReportIssues />
                        </>
                      )}
                    </p>
                  )}
                  {showTrain && (
                    <div className="picker-hero-actions">
                      <button
                        type="button"
                        className="picker-btn picker-btn--train"
                        onClick={() => {
                          if (tutorialKind) onTutorialMode?.(tutorialKind);
                          onClose();
                        }}
                      >
                        Learn
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="picker-contracts">
                {entries.length > 0 ? (
                  groupVariants(entries).map((group) => (
                    <div key={group.group ?? 'ungrouped'} className="picker-contract-group">
                      {group.group && <div className="picker-cg-label">{group.group} contracts</div>}
                      {group.items.map((variant) => {
                        const idx = entries.indexOf(variant);
                        const selected = idx === selectedIndex;
                        const reward = VARIANT_REWARD_ICON[variant.id];
                        return (
                          <div
                            key={variant.id}
                            ref={selected ? selectedContractRef : null}
                            className={`picker-contract${selected ? ' selected' : ''}${
                              variant.available ? '' : ' soon'
                            }`}
                          >
                            <span className="picker-contract-icon">
                              {reward ? <PixelSprite src={reward} alt="" width={32} height={32} /> : <RewardGlyph />}
                            </span>
                            <span className="picker-contract-body">
                              <span className="picker-contract-heading">
                                <span className="picker-contract-name">{variant.name}</span>
                                <EncounterBadges
                                  beta={variant.isWorkInProgress}
                                  training={
                                    selectedBoss.variants.length > 0 &&
                                    variant.available &&
                                    hasTrainingForEncounter(variant.encounterKind)
                                  }
                                />
                              </span>
                              <span className="picker-contract-effect">{variant.subtitle}</span>
                            </span>
                            {!variant.available && <span className="picker-badge">Soon</span>}
                            {variant.available && (
                              <div className="picker-contract-actions">
                                <OsrsButton onClick={() => configureVariant(variant)}>Configure</OsrsButton>
                                <OsrsButton variant="ghost" onClick={() => enterKind(variant.encounterKind)}>
                                  Enter
                                </OsrsButton>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ))
                ) : (
                  <div className="picker-empty">No contracts found.</div>
                )}
              </div>
            </div>
          ) : (
            <div className="picker-empty">No encounters found.</div>
          )}
        </section>
        {hasLobby && (
          <div className="picker-navigation-foot">
            <OsrsButton className="picker-lobby-link" fullWidth onClick={() => enterKind(LOBBY_KIND)}>
              Return to Lobby
            </OsrsButton>
          </div>
        )}
      </div>
    </div>
  );
}
