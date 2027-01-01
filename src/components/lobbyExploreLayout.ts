import { exploreControlsShareRow } from '../render/scene/lobby/lobbyExploreCamera';
import type { BossCard } from './EncounterPicker';
import type { LobbyStarts } from './lobbyStarts';

/** The rail follows the world, including listed encounters without a model. A section
 * starts at its first statue, not at its position in the encounter registry. */
export function gallerySections(cards: readonly BossCard[], physical: readonly string[]) {
  const byKind = new Map(cards.map((card) => [card.kind, card]));
  const statues = new Set(physical);
  const groups = new Map<string, BossCard[]>();
  for (const kind of new Set([...statues, ...byKind.keys()])) {
    const card = byKind.get(kind);
    if (!card) continue;
    const section = groups.get(card.section);
    if (section) section.push(card);
    else groups.set(card.section, [card]);
  }
  let first = 0;
  return Array.from(groups, ([name, members]) => {
    const modeled = members.filter(({ kind }) => statues.has(kind)).length;
    const section = { name, members, first, modeled };
    first += members.length;
    return section;
  });
}

export type GallerySection = ReturnType<typeof gallerySections>[number];

/** Navigation follows the same groups on every screen. Only an explicit pick
 * can take a phone from its group to a close-up. */
export function galleryFrame(sections: readonly GallerySection[], at: number, width: number, height: number) {
  const section = sections.find((group) => at < group.first + group.members.length);
  const local = section ? Math.max(0, at - section.first) : 0;
  // The camera centers only the statues it knows. Mixing projected and fallback
  // positions could put another encounter's button directly over a real statue.
  const modeled = section?.modeled ?? 0;
  const start = local < modeled ? 0 : modeled;
  const end = local < modeled ? modeled : (section?.members.length ?? 0);
  // Keep a quartet together. Share any longer section evenly across views, the later ones taking what is left over:
  // in Raids that keeps the three Theatre bosses together after Olm and the Warden.
  const count = end - start;
  if (!count) return { section, first: 0, last: -1, cards: [], closeUpOnPick: false };
  const views = Math.ceil(count / 4);
  const view = Math.ceil(((local - start + 1) * views) / count) - 1;
  const offset = start + Math.floor((view * count) / views);
  const first = (section?.first ?? 0) + offset;
  const cards = section?.members.slice(offset, start + Math.floor(((view + 1) * count) / views)) ?? [];
  const closeUpOnPick = cards.length > 1 && width < 570 && (width < height || width < 480);
  return { section, first, cards, last: first + cards.length - 1, closeUpOnPick };
}

/** Each figure owns the space halfway to its neighbors. The names may need more
 * space than that, but they must never move the hit boundaries across a figure. */
export function galleryLayout(
  width: number,
  height: number,
  mobile: boolean,
  anchors: readonly { x: number; y: number; captionY?: number }[],
  selectedIndex: number,
  preferredPanelWidth = 300,
  hasStarts = true,
) {
  const compact = height < 590;
  const tight = height < 410;
  const short = height < 490;
  const row = mobile ? 44 : tight ? 30 : 36;
  const gap = tight ? 4 : compact ? 6 : 10;
  const foot = tight ? 54 : compact ? 64 : height < 700 ? 102 : 128;
  const head = compact ? 56 : 78;
  const ceiling = height - foot;
  const oneRow = exploreControlsShareRow(width, height);
  const controls = (oneRow ? 1 : 2) * (row + gap) + (compact ? 0 : 6);
  const gutter = width < 332 && anchors.length === 4 ? 3 : width < 570 && anchors.length > 1 ? 4 : 8;
  let edge = gutter;
  const columns = anchors.map(({ x }, i) => {
    const next = anchors[i + 1];
    const lo = edge;
    const hi = next ? Math.floor((next.x + x - gutter) / 2) : width - gutter;
    edge = hi + gutter;
    const centered = 2 * Math.floor(Math.min(x - lo, hi - x));
    const slot = Math.max(0, Math.min(hi - lo, Math.max(294, centered), Math.max(380, Math.floor(height * 0.52))));
    const left = Math.max(lo, Math.min(Math.round(x - slot / 2), hi - slot));
    return { left, width: slot };
  });
  // Use one type size across a group.
  const narrowest = Math.min(...columns.map((column) => column.width));
  const large = !compact && narrowest >= 260;
  const summary = !short && narrowest >= 224;
  // With just two statues both columns can be wide even when the feet are close together.
  const chevron = narrowest >= 168 && (anchors.length !== 2 || anchors[1].x - anchors[0].x >= 140);
  const wrap = narrowest < 120;
  // In a compressed row even the longest single word needs 76px. Keep each name
  // near its own figure, leaving at least that much room for every name after it.
  const word = 76;
  const spread = narrowest < word;
  const spare = width - anchors.length * (word + gutter);
  const centered = Math.floor((spare + gutter) / 2);
  // Let names reach the far gutter if centering the strip would put a figure over the next name.
  const stripLeft = spread && anchors.some(({ x }, i) => x >= centered + i * (word + gutter) + word) ? spare : centered;
  let nextCaption = gutter;
  const baseline =
    spread || anchors.length === 4 ? Math.max(...anchors.map((anchor) => anchor.captionY ?? anchor.y)) : 0;
  const room = ceiling - (selectedIndex < 0 ? 0 : controls);
  const title = large ? 32 : wrap ? 40 : 24;
  const full = large ? 54 : 42;
  const stations = anchors.map(({ x, y, captionY = y }, i) => {
    const { left, width: slot } = columns[i];
    // Flex gives back this offset before wrapping the actual caption. A short
    // name needn't leave room for the longest possible one in the group.
    const captionX = Math.round(x - left - slot / 2);
    const captionLeft = spread
      ? Math.max(nextCaption, Math.min(Math.round(x - word / 2), stripLeft + i * (word + gutter)))
      : left;
    nextCaption = captionLeft + word + gutter;
    const captionWidth = spread ? word : slot;
    const underFigure = Math.ceil(Math.max(baseline, captionY)) + (compact ? 5 : 12);
    const showSummary = summary && underFigure + full <= room;
    const caption = showSummary ? full : title;
    const labelTop = Math.min(underFigure, room - caption);
    const top = Math.max(head, Math.round(y - height * 0.4));
    const modelHeight = Math.max(0, labelTop - top);
    return {
      left,
      width: slot,
      top,
      large,
      caption,
      captionX,
      captionLeft,
      captionWidth,
      modelHeight,
      labelTop,
      showSummary,
      chevron,
    };
  });
  // Stay local when the controls fit, otherwise let them extend below the
  // other names. The figures and their buttons never move to make room.
  const selected = stations[selectedIndex];
  // Under a phone browser's bars an open chooser takes the header's place too, or a wave row would not fit in it.
  const chooserHead = height < 334 ? 2 : head;
  const layout = { stations, compact, tight, row, gap, foot, head, chooserHead };
  if (!selected) return { ...layout, panel: undefined };
  const sideBySide = oneRow && hasStarts;
  const shared = sideBySide || narrowest < 294;
  const preferred = sideBySide ? 2 * preferredPanelWidth + gap : preferredPanelWidth;
  const panelWidth = Math.min(preferred, shared ? width - 16 : selected.width);
  // What the start picker and the launch buttons each have.
  const column = sideBySide ? (panelWidth - gap) / 2 : panelWidth;
  const center = selected.left + selected.width / 2 + (shared ? selected.captionX : 0);
  const left = Math.max(8, Math.min(width - 8 - panelWidth, Math.round(center - panelWidth / 2)));
  const bottom = shared
    ? Math.max(...stations.map((slot) => slot.labelTop + slot.caption))
    : selected.labelTop + selected.caption;
  // On a short touch screen leave the chooser two complete rows above its key, if the rail allows.
  const chooserTop = mobile && tight ? Math.min(room + gap, head + 4 + 164) : 0;
  return { ...layout, panel: { left, top: Math.max(bottom + gap, chooserTop), width: panelWidth, column, sideBySide } };
}

/** Keep the chooser over its key, widening into the scene only where the
 * available height would hide choices. Positions are local to the key. */
export function galleryChooser(
  sceneWidth: number,
  panel: { left: number; width: number; top: number },
  head: number,
  row: number,
  starts: LobbyStarts,
) {
  const room = panel.top - head - 4;
  const available = sceneWidth - 16;
  let width = panel.width;
  let columns = 1;
  const count = starts.choices.length;
  if (starts.type === 'wave') {
    const jumps = starts.choices.filter((choice) => choice.landmark).length;
    if (jumps > 1) {
      // Ten touch targets plus gaps, padding and the scrollbar need 490px.
      if (room < (row === 44 ? 680 : 470)) width = Math.min(available, 620);
      columns = width >= 600 ? 5 : width >= 490 ? 3 : 2;
    } else {
      // Give the Colosseum's named final wave the end of a second row.
      if (room < (row === 44 ? 190 : 142)) width = Math.min(available, 416);
      columns = width >= 404 ? 8 : 5;
    }
  } else if (room < count * (row + 4) + 6) {
    columns = room < 3 * (row + 4) + 6 && available >= 466 ? 3 : 2;
    width = Math.min(available, Math.max(panel.width, columns === 3 ? 474 : 320));
  }
  const center = panel.left + panel.width / 2;
  const left = Math.max(8, Math.min(sceneWidth - width - 8, Math.round(center - width / 2))) - panel.left;
  return { left, width, maxHeight: room, columns };
}
