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
  const columns = 3;
  const local = section ? Math.max(0, at - section.first) : 0;
  // The camera centers only the statues it knows. Mixing projected and fallback
  // positions could put another encounter's button directly over a real statue.
  const modeled = section?.modeled ?? 0;
  const start = local < modeled ? 0 : modeled;
  const end = local < modeled ? modeled : (section?.members.length ?? 0);
  const offset = start + Math.floor((local - start) / columns) * columns;
  const first = (section?.first ?? 0) + offset;
  const cards = section?.members.slice(offset, Math.min(end, offset + columns)) ?? [];
  const closeUpOnPick = cards.length > 1 && width < 570 && (width < height || width < 480);
  return { section, first, cards, last: first + cards.length - 1, closeUpOnPick };
}

/** Each station owns the space halfway to its neighbors. Clamp its caption within
 * that column so even an off-center camera or a very wide idle leaves a clear hit area. */
export function galleryLayout(
  width: number,
  height: number,
  mobile: boolean,
  anchors: readonly { x: number; y: number; captionY?: number }[],
  selectedIndex: number,
  preferredPanelWidth = 300,
) {
  const compact = height < 590;
  const tight = height < 410;
  const short = height < 490;
  const row = mobile ? 44 : tight ? 30 : 36;
  const gap = tight ? 4 : compact ? 6 : 10;
  const foot = tight ? 54 : compact ? 64 : height < 700 ? 102 : 128;
  const head = compact ? 56 : 78;
  const ceiling = height - foot;
  const controls = 2 * (row + gap) + (compact ? 0 : 6);
  const gutter = width < 570 && anchors.length > 1 ? 4 : 8;
  // Keep room for a whole name (or its longest word on a phone) even
  // when the camera draws two of the projected positions close together.
  const minimum = Math.min(width < 480 ? 78 : 120, Math.floor((width - gutter) / anchors.length) - gutter);
  let edge = gutter;
  const columns = anchors.map(({ x }, i) => {
    const next = anchors[i + 1];
    const lo = edge;
    const limit = width - gutter - (anchors.length - i - 1) * (minimum + gutter);
    const hi = next ? Math.min(limit, Math.max(lo + minimum, Math.floor((next.x + x - gutter) / 2))) : limit;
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
  const chevron = narrowest >= 168;
  const wrap = narrowest < 120;
  const room = ceiling - (selectedIndex < 0 ? 0 : controls);
  const title = large ? 32 : wrap ? 40 : 24;
  const full = large ? 54 : 42;
  const stations = anchors.map(({ x, y, captionY = y }, i) => {
    const { left, width: slot } = columns[i];
    // Flex gives back this offset before wrapping the actual caption. A short
    // name needn't leave room for the longest possible one in the group.
    const captionX = Math.round(x - left - slot / 2);
    const underFigure = Math.ceil(captionY) + (compact ? 5 : 12);
    const showSummary = summary && underFigure + full <= room;
    const caption = showSummary ? full : title;
    const labelTop = Math.min(underFigure, room - caption);
    const top = Math.max(head, Math.round(y - height * 0.4));
    const modelHeight = Math.max(0, labelTop - top);
    return { left, width: slot, top, large, caption, captionX, modelHeight, labelTop, showSummary, chevron };
  });
  // Stay local when the controls fit, otherwise let them extend below the
  // other names. The figures and their buttons never move to make room.
  const selected = stations[selectedIndex];
  const layout = { stations, compact, tight, row, gap, foot, head };
  if (!selected) return { ...layout, panel: undefined };
  const shared = narrowest < 294;
  const panelWidth = Math.min(preferredPanelWidth, shared ? width - 16 : selected.width);
  const center = selected.left + selected.width / 2 + (shared ? selected.captionX : 0);
  const left = Math.max(8, Math.min(width - 8 - panelWidth, Math.round(center - panelWidth / 2)));
  const bottom = shared
    ? Math.max(...stations.map((slot) => slot.labelTop + slot.caption))
    : selected.labelTop + selected.caption;
  return { ...layout, panel: { left, top: bottom + gap, width: panelWidth, shared } };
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
