import { type CSSProperties, type PointerEvent, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { EncounterRegistry } from '../core/encounters/encounterFactory';
import { baseEncounterKind } from '../encounters/catalog';
import { LOBBY_BOSS_NPCS, LOBBY_NPC_ENCOUNTERS } from '../encounters/lobby/metadata';
import { encounterOpeningLabel } from '../encounters/modules';
import { ESC_PRIORITY, useEscapeLayer } from '../hooks/useEscapeLayer';
import { type LobbyExploreView, lobbyExploreAnchors } from '../render/scene/lobby/lobbyExploreCamera';
import type { MechanicsConfig } from '../types/simulation';
import { type BossCard, useEncounterCards } from './EncounterPicker';
import { LauncherIcon } from './launcher/launcherIcons';
import { encounterContext, encounterSummary, ownsKind } from './lobbyEncounters';
import {
  type GallerySection,
  galleryChooser,
  galleryFrame,
  galleryLayout,
  gallerySections,
} from './lobbyExploreLayout';
import { type LobbyStart, type LobbyStarts, lobbyStarts, searchLobbyStarts } from './lobbyStarts';
import { ChevronGlyph, SearchGlyph } from './searchResults';
import { CloseButton } from './ui/CloseButton';
import { DisclosureChevron } from './ui/DisclosureChevron';
import { OsrsButton } from './ui/OsrsButton';
import { useLobbySwipe } from './useLobbySwipe';
import './LobbyExplore.css';

export interface LobbyExploreProps {
  registry: EncounterRegistry;
  width: number;
  height: number;
  mobile: boolean;
  webgl: boolean;
  onViewChange: (view: LobbyExploreView | undefined) => void;
  initialSelection?: { readonly kind: string; readonly variantId?: string } | null;
  /** Exact encounter (including contract changes) while setup is over the gallery. */
  configuringKind?: string;
  getSavedMechanics: (kind: string) => Partial<MechanicsConfig>;
  onEnter: (kind: string, mechanics?: Partial<MechanicsConfig>) => void;
  onConfigure: (kind: string, displayName: string, description: string, mechanics?: Partial<MechanicsConfig>) => void;
  onTutorialMode: (kind: string) => void;
  onClose: () => void;
}

const PHYSICAL = LOBBY_BOSS_NPCS.flatMap(({ actorId }) => {
  const card = LOBBY_NPC_ENCOUNTERS[actorId];
  return card ? [baseEncounterKind(card.encounterKind)] : [];
});

/** A draft belongs to a specific card. Searching and touring never write the player's settings. */
function draft(card: BossCard, props: LobbyExploreProps, requested?: LobbyStart, preferredKind?: string) {
  const starts = lobbyStarts(
    card,
    props.getSavedMechanics(requested?.kind ?? preferredKind ?? card.kind),
    preferredKind,
  );
  const current =
    requested && starts.choices.find((choice) => choice.kind === requested.kind && choice.label === requested.label);
  return { card, ...starts, current: current ?? starts.current };
}

function headerContext(card: BossCard, starts: LobbyStarts, selected: boolean) {
  if (selected) {
    if (!starts.current.available) return 'Coming soon';
    const context = encounterContext(card);
    const opening = encounterOpeningLabel(starts.current.kind, { mechanics: starts.current.mechanics ?? {} });
    return opening && context ? `${context.split(' · ')[0]} · ${opening.split(' · ')[0]}` : context;
  }
  // A caption has room for five phases; a fight with more is summed up in its own words.
  if (starts.type === 'phase' && starts.choices.length <= 5) {
    return starts.choices.map((start) => start.label).join('  ·  ');
  }
  return encounterSummary(card);
}

function launchLabel({ type, current }: LobbyStarts) {
  if (!current.available) return 'Coming soon';
  if (type === 'wave') return `Start ${current.label.toLowerCase()}`;
  if (type === 'phase' && current.label.length <= 10) return `Start at ${current.label}`;
  return 'Start fight';
}

function choiceLabel(type: LobbyStarts['type'], label: string) {
  return type === 'rotation' && label === 'Random' ? 'Random rotation' : label;
}

function Search({
  cards,
  choose,
  close,
  mobile,
}: {
  cards: readonly BossCard[];
  choose: (card: BossCard, start?: LobbyStart) => void;
  close: () => void;
  mobile: boolean;
}) {
  const [query, setQuery] = useState('');
  const results = useMemo(() => searchLobbyStarts(cards, query), [cards, query]);
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    // Don't summon a software keyboard over the roster before a player wants to type.
    if (!mobile) input.current?.focus({ preventScroll: true });
  }, [mobile]);
  return (
    <div className="lobby-explore__search">
      <div className="lobby-explore__field">
        <SearchGlyph />
        <input
          ref={input}
          type="text"
          tabIndex={-1}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search encounters"
          placeholder="Boss, wave or start..."
          autoComplete="off"
          spellCheck={false}
        />
        <CloseButton
          aria-label={query ? 'Clear search' : 'Close search'}
          tabIndex={-1}
          onClick={() => (query ? setQuery('') : close())}
        />
      </div>
      <div key={query} className="lobby-explore__list panel-scroll">
        {results.length === 0 && (
          <p role="status">
            No encounters found.
            {query && <span>Clear the search to see all encounters.</span>}
          </p>
        )}
        {results.map(({ card, start }) => (
          <button
            key={card.kind}
            type="button"
            tabIndex={-1}
            disabled={start?.available === false}
            className="lobby-explore__result"
            onClick={() => choose(card, start)}
          >
            <span>{card.title}</span>
            <span>
              {start?.label ?? card.section}
              {start?.landmark && ` · ${start.landmark}`}
              {start?.available === false && ' · Coming soon'}
            </span>
            <ChevronGlyph />
          </button>
        ))}
      </div>
    </div>
  );
}

/** Start each page at the first row that didn't fit on the previous one.
 * Use the same stops in reverse, including after a partial wheel or touch scroll. */
function wavePages(list: HTMLDivElement, heading: HTMLDivElement | null) {
  const height = list.clientHeight;
  const end = list.scrollHeight - height;
  const firstNumber = heading?.nextElementSibling?.firstElementChild;
  const stops = [0];
  let top = 0;
  for (const button of list.querySelectorAll('button')) {
    if (button.offsetTop + button.offsetHeight <= top + height) continue;
    top = heading && button === firstNumber ? heading.offsetTop : button.offsetTop;
    if (top >= end) break;
    stops.push(top);
  }
  if (end > 0) stops.push(end);
  return stops;
}

/** Keep the shortcuts and exact numbers in a single scroll, with page keys
 * for a player who can't wheel or drag. The readout stays put as they browse. */
function Waves({
  starts,
  chooser,
  choose,
}: {
  starts: LobbyStarts;
  chooser: ReturnType<typeof galleryChooser>;
  choose: (start: LobbyStart) => void;
}) {
  const { columns, ...style } = chooser;
  const { choices, current } = starts;
  const named = choices.filter((start) => start.landmark);
  const shortcuts = named.length > 1;
  const list = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLDivElement>(null);
  const [showCue, setShowCue] = useState(false);
  const [preview, setPreview] = useState<LobbyStart>();
  const [edges, setEdges] = useState({ above: false, below: false });
  const shown = preview ?? current;
  const measure = useCallback((node: HTMLDivElement) => {
    const above = node.scrollTop > 1;
    const below = node.scrollHeight - node.clientHeight - node.scrollTop > 1;
    setEdges((previous) => (previous.above === above && previous.below === below ? previous : { above, below }));
  }, []);
  useLayoutEffect(() => {
    const node = list.current;
    if (!node) return;
    // Keep the natural compact headings if everything fits. Otherwise put
    // headings on the row grid too, so the last page lines up from the bottom.
    node.style.maxHeight = '';
    delete node.dataset.paging;
    const room = node.clientHeight;
    if (node.scrollHeight > room) {
      const row = node.querySelector('button')!.offsetHeight;
      node.dataset.paging = heading.current && room < 2 * row + 2 ? 'single' : 'rows';
      let bottom = 0;
      for (const choice of node.querySelectorAll('button')) {
        const end = choice.offsetTop + choice.offsetHeight;
        if (end > room) break;
        bottom = end;
      }
      if (bottom) node.style.maxHeight = `${bottom}px`;
      setShowCue(!!heading.current && heading.current.offsetTop >= node.clientHeight);
      const selected = node.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
      if (selected) {
        const end = selected.offsetTop + selected.offsetHeight;
        node.scrollTop = wavePages(node, heading.current).find((top) => top + node.clientHeight >= end) ?? 0;
      }
    } else centerStart(node);
    measure(node);
    const observer = new ResizeObserver(() => measure(node));
    observer.observe(node);
    return () => observer.disconnect();
  }, [measure]);
  function page(direction: number) {
    const node = list.current;
    if (!node) return;
    const stops = wavePages(node, heading.current);
    if (direction < 0) stops.reverse();
    const next = stops.find((stop) => (stop - node.scrollTop) * direction > 1);
    if (next !== undefined) node.scrollTop = next;
  }
  function waveButton(start: LobbyStart, shortcut = false) {
    const number = start.label.replace(/^Wave /, '');
    const showName = shortcut || (!shortcuts && start.landmark);
    return (
      <button
        type="button"
        key={start.label}
        tabIndex={-1}
        aria-label={shortcut ? `${start.landmark} · ${start.label}` : start.label}
        aria-pressed={current === start}
        disabled={!start.available}
        data-named={!!start.landmark}
        className="lobby-explore__choice"
        onPointerEnter={(event) => {
          if (event.pointerType === 'mouse') setPreview(start);
        }}
        onPointerLeave={() => setPreview(undefined)}
        onClick={() => choose(start)}
      >
        {showName ? (
          <>
            <span>{number}</span>
            {start.landmark}
          </>
        ) : (
          number
        )}
      </button>
    );
  }
  return (
    <div className="lobby-explore__waves" style={style} data-columns={columns}>
      <div className="lobby-explore__readout">
        {(edges.above || edges.below) && (
          <button
            type="button"
            tabIndex={-1}
            disabled={!edges.above}
            aria-label="Previous waves"
            onClick={() => page(-1)}
          >
            <ChevronGlyph />
          </button>
        )}
        <div>
          <strong>{shown.label}</strong>
          {shown.landmark && (!preview || !shown.detail) ? ` · ${shown.landmark}` : shown.detail && `: ${shown.detail}`}
        </div>
        {(edges.above || edges.below) && (
          <button type="button" tabIndex={-1} disabled={!edges.below} aria-label="Next waves" onClick={() => page(1)}>
            <ChevronGlyph />
          </button>
        )}
      </div>
      <div
        ref={list}
        className="lobby-explore__list panel-scroll"
        data-wave="true"
        onScroll={(event) => {
          measure(event.currentTarget);
          setPreview(undefined);
        }}
      >
        {shortcuts && (
          <>
            <div className="lobby-explore__wave-heading">
              Checkpoints
              {showCue && <span>Scroll for all {choices.length} waves</span>}
            </div>
            <div className="lobby-explore__jumps">{named.map((start) => waveButton(start, true))}</div>
            <div ref={heading} className="lobby-explore__wave-heading">
              Waves 1-{choices.length}
            </div>
          </>
        )}
        <div className="lobby-explore__numbers" data-short={!shortcuts}>
          {choices.map((start) => waveButton(start))}
        </div>
      </div>
    </div>
  );
}

function centerStart(node: HTMLDivElement | null) {
  const pressed = node?.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
  if (node && pressed && pressed.offsetTop + pressed.offsetHeight > node.clientHeight) {
    node.scrollTop = pressed.offsetTop - (node.clientHeight - pressed.offsetHeight) / 2;
  }
}

/** Small named phase sets fit in one row; waves, contracts and longer starts
 * share a local chooser that opens back over the statue, never over Start. */
function Starts({
  starts,
  choose,
  width,
  chooser,
  open,
  toggle,
}: {
  starts: LobbyStarts & { card: BossCard };
  choose: (start: LobbyStart) => void;
  width: number;
  chooser: ReturnType<typeof galleryChooser>;
  open: boolean;
  toggle: () => void;
}) {
  const { current, choices, type } = starts;
  const { columns, ...style } = chooser;
  if (choices.length < 2) return null;
  const wave = type === 'wave';
  const expanded =
    wave ||
    type === 'contract' ||
    choices.reduce((w, start) => w + Math.max(48, start.label.length * 8 + 18), 0) > width;
  const buttons =
    !wave &&
    choices.map((start) => (
      <button
        key={`${start.kind}:${start.label}`}
        tabIndex={-1}
        type="button"
        aria-pressed={current === start}
        disabled={!start.available}
        onClick={() => choose(start)}
        aria-label={choiceLabel(type, start.label)}
        className="lobby-explore__choice"
      >
        {choiceLabel(type, start.label)}
        {!start.available && ' · Soon'}
      </button>
    ));
  if (!expanded) return <div className="lobby-explore__choices">{buttons}</div>;
  return (
    <div className="lobby-explore__picker">
      {open && wave && (
        <Waves key={`${style.width}:${style.maxHeight}`} starts={starts} choose={choose} chooser={chooser} />
      )}
      {open && !wave && (
        <div
          ref={centerStart}
          className="lobby-explore__list panel-scroll"
          style={{ ...style, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
          data-rotation={type === 'rotation' && columns === 2}
        >
          {buttons}
        </div>
      )}
      <button
        type="button"
        tabIndex={-1}
        className="lobby-explore__choice"
        aria-expanded={open}
        aria-label={open ? `Close ${type} picker` : wave ? current.label : undefined}
        onClick={toggle}
      >
        {open ? (
          <>
            {starts.card.title} ·{' '}
            {wave ? 'Waves' : type === 'contract' ? 'Contracts' : type === 'rotation' ? 'Rotations' : 'Starts'}
          </>
        ) : (
          <>
            {type === 'contract' && current.label !== 'No Contract' && <span>Contract:</span>}{' '}
            {choiceLabel(type, current.label)}
            {wave && current.landmark && ` · ${current.landmark}`}
          </>
        )}
        <DisclosureChevron open={open} />
      </button>
    </div>
  );
}

function GalleryRail({
  sections,
  first,
  last,
  selected,
  at,
  move,
  pick,
  mobile,
}: {
  sections: readonly GallerySection[];
  first: number;
  last: number;
  selected: boolean;
  at: number;
  move: (index: number) => void;
  pick: (index: number) => void;
  mobile: boolean;
}) {
  const drag = useRef<{ pointer: number; x: number; y: number; traveled: boolean } | null>(null);
  const tap = useRef<number | 'section' | 'skip' | undefined>(undefined);
  const [preview, setPreview] = useState<{ index: number; title: string; scrubbing: boolean }>();
  const total = sections.reduce((n, group) => n + group.members.length, 0);
  function destination(rail: HTMLElement, x: number, y: number, scrubbing: boolean) {
    const lanes = rail.children;
    for (let i = 0; i < sections.length; i++) {
      const lane = lanes[i].getBoundingClientRect();
      if (x > lane.right && i < sections.length - 1) continue;
      const ticks = lanes[i].lastElementChild!.getBoundingClientRect();
      // A press in the middle of the section is still a label jump.
      if (!scrubbing && (!ticks.width || y < ticks.top + (mobile ? 8 : 4))) return;
      const { left, width } = ticks.width ? ticks : lane;
      if (!width) return;
      const { first, members } = sections[i];
      const position = Math.max(0, Math.min(members.length - 1, Math.floor(((x - left) / width) * members.length)));
      return { index: first + position, title: members[position].title, scrubbing };
    }
  }
  function track(event: PointerEvent<HTMLDivElement>) {
    const press = drag.current;
    if (press && press.pointer !== event.pointerId) return;
    if (!press && event.pointerType === 'touch') return;
    if (press && !event.buttons) {
      release(event, true);
      return;
    }
    const began = press && !press.traveled && Math.abs(press.x - event.clientX) > 6;
    if (began) press.traveled = true;
    const target = destination(event.currentTarget, event.clientX, event.clientY, !!press?.traveled);
    if (began || target?.index !== preview?.index) {
      setPreview(target);
      if (press?.traveled && target) move(target.index);
    }
  }
  function release(event: PointerEvent<HTMLDivElement>, canceled: boolean) {
    const press = drag.current;
    if (!press || press.pointer !== event.pointerId) return;
    // Pointer capture sends the compatibility click to the *initial* button,
    // even if the drag ended on a different section or outside the guide.
    if (canceled || press.traveled || Math.hypot(event.clientX - press.x, event.clientY - press.y) > 6)
      tap.current = 'skip';
    drag.current = null;
    setPreview(undefined);
  }
  return (
    <nav className="lobby-explore__nav" aria-label="Gallery sections">
      <button
        type="button"
        tabIndex={-1}
        className="lobby-explore__step lobby-explore__back"
        aria-label="Previous group"
        disabled={first <= 0}
        onClick={() => move(first - 1)}
      >
        <ChevronGlyph />
      </button>
      <div
        className="lobby-explore__rail"
        data-preview={!!preview}
        data-scrubbing={!!preview?.scrubbing}
        onPointerMove={track}
        onPointerLeave={() => {
          if (!drag.current) setPreview(undefined);
        }}
        onPointerUp={(event) => release(event, false)}
        onPointerCancel={(event) => release(event, true)}
        onLostPointerCapture={(event) => release(event, true)}
      >
        {sections.map((group) => (
          <button
            key={group.name}
            className="lobby-explore__section"
            type="button"
            tabIndex={-1}
            aria-label={group.name}
            aria-pressed={first >= group.first && first < group.first + group.members.length}
            style={{ flexGrow: group.members.length }}
            onPointerDown={(e) => {
              if (!e.isPrimary || e.button !== 0) return;
              drag.current = { pointer: e.pointerId, x: e.clientX, y: e.clientY, traveled: false };
              e.currentTarget.setPointerCapture?.(e.pointerId);
              const target = destination(e.currentTarget.parentElement!, e.clientX, e.clientY, false);
              tap.current = target?.index ?? 'section';
              setPreview(target);
            }}
            onClick={(e) => {
              const down = tap.current;
              tap.current = undefined;
              if (down === 'skip') return;
              // A touch that started on the label mustn't turn into a pick
              // if the finger shifts down onto the scale as it lifts.
              const target = destination(e.currentTarget.parentElement!, e.clientX, e.clientY, false);
              if (target && (down === undefined || down === target.index)) pick(target.index);
              else move(group.first);
            }}
          >
            <span className="lobby-explore__ink">{group.name}</span>
            <span className="lobby-explore__ticks" aria-hidden="true">
              {group.members.map(({ kind }, i) => {
                const position = group.first + i;
                return (
                  <i
                    key={kind}
                    data-preview={position === preview?.index}
                    data-here={selected ? position === at : position >= first && position <= last}
                  />
                );
              })}
            </span>
          </button>
        ))}
      </div>
      <button
        type="button"
        tabIndex={-1}
        className="lobby-explore__step"
        aria-label="Next group"
        disabled={last >= total - 1}
        onClick={() => move(last + 1)}
      >
        <ChevronGlyph />
      </button>
      <div className="lobby-explore__hint" aria-hidden="true" data-preview={!!preview}>
        {preview ? (
          <span className="lobby-explore__ink">{preview.title}</span>
        ) : (
          <>
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor">
              {mobile ? (
                <path d="M1 10h18M5 6l-4 4 4 4m10-8 4 4-4 4" />
              ) : (
                <>
                  <rect x="5" y="2" width="10" height="16" rx="5" />
                  <path d="M10 5v4" strokeWidth="2" />
                </>
              )}
            </svg>
            {mobile ? 'Swipe to explore' : 'Scroll to explore  ·  Click a section to jump'}
          </>
        )}
      </div>
    </nav>
  );
}

function Gallery(props: LobbyExploreProps) {
  const { width, height, mobile, webgl, registry, initialSelection, configuringKind, onViewChange, onClose } = props;
  const listed = useEncounterCards(registry);
  const sections = useMemo(() => gallerySections(listed, PHYSICAL), [listed]);
  const gallery = useMemo(() => sections.flatMap((group) => group.members), [sections]);
  const [selection, setSelection] = useState(() => {
    if (!initialSelection) return;
    const card = gallery.find(
      (item) => ownsKind(item, initialSelection.kind) || item.kind === baseEncounterKind(initialSelection.kind),
    );
    if (!card) return;
    const variant = card.variants.find((entry) => entry.id === initialSelection.variantId);
    return draft(card, props, undefined, variant?.available ? variant.encounterKind : initialSelection.kind);
  });
  const [at, setAt] = useState(() => (selection ? gallery.indexOf(selection.card) : 0));
  const [hover, setHover] = useState<string>();
  const [popup, setPopup] = useState<'search' | 'starts'>();
  // Setup saves as it goes. Read its final kind and settings exactly once on
  // return; a later local choice must not be reset by a parent render.
  const [configured, setConfigured] = useState(configuringKind);
  if (configured !== configuringKind) {
    setConfigured(configuringKind);
    if (configuringKind !== undefined) {
      setHover(undefined);
      setPopup(undefined);
    } else if (selection && configured) {
      setSelection(draft(selection.card, props, undefined, configured));
    }
  }
  const selectedKind = selection?.card.kind;
  const selected = !!selection;
  const { section, first, last, closeUpOnPick } = galleryFrame(sections, at, width, height);
  const closeUp = selected && closeUpOnPick;
  const split = section && last - first + 1 < section.members.length;
  const from = closeUp ? at : first;
  const to = closeUp ? at : last;
  const compact = height < 590;
  const framed = useMemo(
    () => gallery.slice(from, to + 1).map((card) => ({ card, summary: headerContext(card, lobbyStarts(card), false) })),
    [gallery, from, to],
  );
  const kinds = useMemo(() => framed.map(({ card }) => card.kind), [framed]);
  // One arrival per camera destination. A return trip to the same statues
  // gets a fresh array; a callback from an interrupted trip cannot reveal it.
  const [arrived, setArrived] = useState<readonly string[]>();
  const destination = useRef(kinds);
  useLayoutEffect(() => {
    destination.current = kinds;
  }, [kinds]);
  const onFramed = useCallback(() => {
    if (destination.current === kinds) setArrived(kinds);
  }, [kinds]);
  const ready = !webgl || arrived === kinds;
  const view = useMemo<LobbyExploreView>(
    () => ({ section: section?.name, kinds, selectedKind, hoveredKind: hover, compact, onFramed }),
    [section?.name, kinds, selectedKind, hover, compact, onFramed],
  );
  const latest = useRef(onViewChange);
  useLayoutEffect(() => {
    latest.current = onViewChange;
  }, [onViewChange]);
  useLayoutEffect(() => {
    latest.current(view);
  }, [view]);
  useLayoutEffect(() => () => latest.current(undefined), []);
  const anchors = useMemo(() => lobbyExploreAnchors(view, width, height), [view, width, height]);
  const preferredWidth = mobile ? 336 : selection?.card.tutorialKind || selection?.choices.length === 5 ? 362 : 300;
  const layout = galleryLayout(
    width,
    height,
    mobile,
    anchors,
    selection ? at - from : -1,
    preferredWidth,
    !!selection && selection.choices.length > 1,
  );
  const closePopup = () => setPopup(undefined);
  useEscapeLayer(ESC_PRIORITY.ENCOUNTER_PICKER + 1, !!popup, closePopup);
  function move(index: number) {
    if (!gallery[index]) return;
    closePopup();
    setAt(index);
    setHover(undefined);
    setSelection(undefined);
  }
  function choose(card: BossCard, start?: LobbyStart) {
    const index = gallery.findIndex((other) => other.kind === card.kind);
    if (index < 0) return;
    setAt(index);
    setHover(undefined);
    closePopup();
    setSelection(draft(gallery[index], props, start));
  }
  const gestures = useLobbySwipe(configuringKind === undefined && !popup && gallery.length > 1, (delta) =>
    move(delta < 0 ? first - 1 : last + 1),
  );
  // Leave the camera destination and arrival subscription mounted under setup.
  if (configuringKind !== undefined) return null;
  const place = selected ? at + 1 : first === last ? first + 1 : `${first + 1}-${last + 1}`;
  const style = {
    '--gallery-gap': `${layout.gap}px`,
    '--gallery-row': `${layout.row}px`,
    '--gallery-foot': `${layout.foot}px`,
  } as CSSProperties;

  return (
    <div
      className="lobby-explore"
      role="dialog"
      aria-label="Explore encounters"
      style={style}
      data-compact={compact}
      data-tight={layout.tight}
      data-narrow={width < 570}
      data-mobile={mobile}
      data-framed={ready}
      data-choosing={popup === 'starts'}
      data-search-header={popup === 'search' && width < (compact ? 760 : 860)}
      data-chooser-header={popup === 'starts' && layout.chooserHead < layout.head}
      onMouseDown={(event) => {
        if ((event.target as Element).closest('button')) event.preventDefault();
      }}
      {...gestures}
    >
      <header className="lobby-explore__header">
        <button
          className="lobby-explore__key lobby-explore__back"
          type="button"
          tabIndex={-1}
          aria-label="Back to lobby"
          onClick={onClose}
        >
          <ChevronGlyph />
          {width < 570 ? 'Lobby' : 'Back to lobby'}
        </button>
        <div className="lobby-explore__heading">
          {closeUp && section ? (
            <button
              type="button"
              className="lobby-explore__key lobby-explore__all"
              tabIndex={-1}
              aria-label={split ? `Back to ${section.name}` : `Show all ${section.name}`}
              onClick={() => move(at)}
            >
              {split ? 'Back to' : 'All'} {section.name}
            </button>
          ) : (
            <>
              <h2>{section?.name ?? 'Encounters'}</h2>
              {section && (
                <span>
                  {place} of {gallery.length}
                </span>
              )}
            </>
          )}
        </div>
        <button
          className="lobby-explore__key"
          type="button"
          tabIndex={-1}
          aria-label="Search encounters"
          onClick={() => setPopup('search')}
        >
          <SearchGlyph />
          {width >= 640 && 'Search encounters'}
        </button>
      </header>
      <div className="lobby-explore__world" />
      {framed.map(({ card, summary }, i) => {
        const {
          left,
          width: slot,
          modelHeight,
          caption,
          captionX,
          captionLeft,
          captionWidth,
          large,
          labelTop,
          showSummary,
          chevron,
        } = layout.stations[i];
        const picked = selection && card.kind === selectedKind ? selection : undefined;
        const current = picked?.current;
        const variant = card.variants.find((entry) => entry.encounterKind === current?.kind);
        // The native faces contain a hyphen but not an en dash.
        const context = (picked ? headerContext(card, picked, true) : summary)?.replaceAll('–', '-');
        const reach = webgl ? modelHeight : Math.max(0, 44 - caption);
        const panel = layout.panel;
        const stationTop = labelTop - reach;
        return (
          <div className="lobby-explore__station" key={card.kind} style={{ left, top: stationTop, width: slot }}>
            <button
              type="button"
              tabIndex={-1}
              aria-pressed={!!picked}
              aria-label={card.title}
              className="lobby-explore__world lobby-explore__statue"
              data-large={large}
              data-snug={!chevron}
              style={{ height: reach + caption, '--caption-offset': `${2 * captionX}px` } as CSSProperties}
              onPointerEnter={(event) => {
                if (ready && event.pointerType === 'mouse') setHover(card.kind);
              }}
              onPointerLeave={() => setHover(undefined)}
              onClick={ready ? () => (picked ? move(at) : choose(card)) : undefined}
            >
              <span
                className="lobby-explore__caption"
                style={
                  captionWidth === slot && captionLeft === left
                    ? { height: caption }
                    : {
                        position: 'absolute',
                        zIndex: 1,
                        bottom: 0,
                        left: captionLeft - left,
                        width: captionWidth,
                        maxWidth: 'none',
                        height: caption,
                      }
                }
              >
                <span className="lobby-explore__ink lobby-explore__name">
                  <span>{card.title}</span>
                  {!picked && chevron && <ChevronGlyph />}
                </span>
                {showSummary && context && <span className="lobby-explore__ink lobby-explore__summary">{context}</span>}
              </span>
            </button>
            {picked && current && panel && (
              <div
                className="lobby-explore__actions"
                data-row={panel.sideBySide}
                style={{ width: panel.width, left: panel.left - left, top: panel.top - stationTop }}
              >
                <Starts
                  starts={picked}
                  width={panel.column}
                  chooser={galleryChooser(
                    width,
                    { ...panel, width: panel.column },
                    layout.chooserHead,
                    layout.row,
                    picked,
                  )}
                  open={popup === 'starts'}
                  toggle={() => setPopup(popup === 'starts' ? undefined : 'starts')}
                  choose={(start) => {
                    setSelection({ ...picked, current: start });
                    closePopup();
                  }}
                />
                <div className="lobby-explore__launch">
                  <OsrsButton
                    disabled={!current.available}
                    onClick={() =>
                      props.onConfigure(
                        current.kind,
                        variant?.name ?? card.title,
                        variant?.subtitle ?? card.description,
                        current.mechanics,
                      )
                    }
                  >
                    {panel.column >= 296 && !card.tutorialKind && <LauncherIcon glyph="modifiers" />}Configure
                  </OsrsButton>
                  {card.tutorialKind && (
                    <OsrsButton onClick={() => props.onTutorialMode(card.tutorialKind!)}>Lessons</OsrsButton>
                  )}
                  <OsrsButton
                    variant="primary"
                    disabled={!current.available}
                    onClick={() => props.onEnter(current.kind, current.mechanics)}
                  >
                    {launchLabel(picked)}
                    {panel.column >= 296 && !card.tutorialKind && <ChevronGlyph />}
                  </OsrsButton>
                </div>
              </div>
            )}
          </div>
        );
      })}
      {section ? (
        <GalleryRail
          sections={sections}
          first={first}
          last={last}
          at={at}
          selected={selected}
          move={move}
          pick={(index) => choose(gallery[index])}
          mobile={mobile}
        />
      ) : (
        <p className="lobby-explore__empty">No encounters found.</p>
      )}
      {popup && (
        <button
          type="button"
          tabIndex={-1}
          aria-label="Dismiss"
          className="lobby-explore__dismiss"
          onClick={closePopup}
        />
      )}
      {popup === 'search' && <Search cards={gallery} mobile={mobile} choose={choose} close={closePopup} />}
    </div>
  );
}

export function LobbyExplore(props: LobbyExploreProps) {
  const seed = props.initialSelection;
  return props.width > 0 && props.height > 0 ? <Gallery key={`${seed?.kind}:${seed?.variantId}`} {...props} /> : null;
}
