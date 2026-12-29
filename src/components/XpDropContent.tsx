import type { XpSkill } from '../core/events/types';
import { PixelSprite } from './PixelSprite';
import { PanelContentScaleProvider, usePanelContentScale } from './panelContentScale';
import type { XpDropEntry } from './xpDrops';

const SKILL_ICON_URL: Record<XpSkill, string> = {
  attack: '/assets/ui/skill-attack.png',
  strength: '/assets/ui/skill-strength.png',
  defence: '/assets/ui/skill-defence.png',
  ranged: '/assets/ui/skill-ranged.png',
  magic: '/assets/ui/skill-magic.png',
  hitpoints: '/assets/ui/skill-hitpoints.png',
};

const XP_FORMAT = new Intl.NumberFormat('en-US');

/**
 * One drop's skill icons and text, `scale` times their native size. The zoom is here and not on the
 * `.xp-drop` row, whose transform is in the layer's own pixels. It is a layout zoom, so the text is
 * drawn at its real size, and the sprites are told of it to do the same.
 */
export function XpDropContent({
  drop,
  scale,
  showIcons,
  showPredictedHit,
}: {
  drop: XpDropEntry;
  scale: number;
  showIcons: boolean;
  showPredictedHit: boolean;
}) {
  const outerScale = usePanelContentScale();
  const total = drop.skills.reduce((sum, skill) => sum + skill.amount, 0);
  return (
    <PanelContentScaleProvider value={outerScale * scale}>
      <div className="xp-drop__content" style={{ zoom: scale }}>
        {/* Natural sprite dimensions preserve the original 1× layout. */}
        {showIcons &&
          drop.skills.map(({ skill }) => (
            <PixelSprite key={skill} className="xp-drop__icon" src={SKILL_ICON_URL[skill]} alt={skill} />
          ))}
        <span className="xp-drop__text">
          {showPredictedHit && drop.predictedHit > 0
            ? `${XP_FORMAT.format(total)} (${drop.predictedHit})`
            : XP_FORMAT.format(total)}
        </span>
      </div>
    </PanelContentScaleProvider>
  );
}
