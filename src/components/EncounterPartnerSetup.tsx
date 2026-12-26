import { useCallback, useEffect, useState } from 'react';
import { type PartnerRole, type PartnerSupport, partnerRole } from '../core/partners/partner';
import { partnerLabel } from '../encounters/partnerRoster';
import type { PartnerChoice } from '../hooks/partnerChoices';
import type { AnimationSystem } from '../render/core/animation';
import { cachedPartnerPortraits, partnerPortraits } from '../render/preview/partnerPortraits';
import type { PlayerEquipment, PlayerModelLoader } from '../rs/model/PlayerModelLoader';
import { getItemSpriteUrl } from '../services/ItemSpriteService';
import { PixelSprite } from './PixelSprite';
import { DisclosureChevron } from './ui/DisclosureChevron';
import { OsrsButton } from './ui/OsrsButton';
import { OsrsCheckbox } from './ui/OsrsCheckbox';

interface EncounterPartnerSetupProps {
  support: PartnerSupport;
  playerModelLoader?: PlayerModelLoader | null;
  animationSystem?: AnimationSystem | null;
  partners: readonly PartnerChoice[];
  onPartnersChange: (partners: readonly PartnerChoice[]) => void;
  /** Who a restart would replace, or have behave differently; empty in a solo fight. Absent when nothing waits for one. */
  replacedLabels?: readonly string[];
}

function PartnerPortrait({ role, src, small }: { role: PartnerRole; src?: HTMLCanvasElement; small?: boolean }) {
  const { head, weapon, body, shield } = role.loadout.equipment;
  const items = small ? [head ?? weapon ?? body] : [weapon, head, shield, body];
  const paint = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      if (!src || !canvas) return;
      const context = canvas.getContext('2d');
      context?.clearRect(0, 0, canvas.width, canvas.height);
      context?.drawImage(src, 0, 0);
    },
    [src],
  );
  return (
    <span className="partner-portrait" aria-hidden="true">
      {src ? (
        <canvas ref={paint} width={src.width} height={src.height} />
      ) : (
        <span className="partner-kit">
          {items.map((id, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: each position is a fixed equipment slot.
            <span key={index}>
              {id != null && id > 0 && (
                <PixelSprite src={getItemSpriteUrl(id)} alt="" style={{ maxWidth: 36, maxHeight: 32 }} />
              )}
            </span>
          ))}
        </span>
      )}
    </span>
  );
}

function PartnerOptions({
  role,
  partner,
  onChange,
}: {
  role: PartnerRole;
  partner: PartnerChoice;
  onChange: (choice: PartnerChoice) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const rows = Object.entries(role.options ?? {}).map(([id, option]) => ({
    id,
    ...option,
    checked: partner.options?.[id] ?? option.default,
  }));
  if (!rows.length) return null;
  const options = rows.map(({ id, label, checked, about }) => (
    <div key={id}>
      <OsrsCheckbox
        label={label}
        checked={checked}
        onChange={(next) => onChange({ ...partner, options: { ...partner.options, [id]: next } })}
      />
      {about && <p className="partner-hint">{about}</p>}
    </div>
  ));
  if (rows.length <= 2) return <div className="partner-options">{options}</div>;
  return (
    <>
      <div className="partner-options">
        <button type="button" tabIndex={-1} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <DisclosureChevron open={expanded} />
          Duties
          <span>
            {rows.filter(({ checked }) => checked).length} of {rows.length} on
          </span>
        </button>
      </div>
      {expanded && <div className="partner-duties">{options}</div>}
    </>
  );
}

export function EncounterPartnerSetup({
  support,
  playerModelLoader,
  animationSystem,
  partners,
  onPartnersChange,
  replacedLabels,
}: EncounterPartnerSetupProps) {
  const [picking, setPicking] = useState<number | 'add' | null>(null);
  // Undo, Reset or another tab can take away the slot or the room the picker is open for. Cleared rather
  // than hidden, so it does not come back with them.
  const pickable =
    picking === 'add' ? partners.length < support.maxPartners : partners.some(({ slot }) => slot === picking);
  if (picking !== null && !pickable) setPicking(null);
  const [portraits, setPortraits] = useState<ReadonlyMap<PlayerEquipment, HTMLCanvasElement>>(() =>
    cachedPartnerPortraits(support.roles.map((role) => role.loadout.equipment)),
  );
  useEffect(() => {
    if (!playerModelLoader || !animationSystem) return;
    const draw = () =>
      setPortraits(
        partnerPortraits(
          support.roles.map((role) => role.loadout.equipment),
          playerModelLoader,
          animationSystem,
        ),
      );
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(draw, { timeout: 1500 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(draw, 0);
    return () => window.clearTimeout(id);
  }, [playerModelLoader, animationSystem, support.roles]);
  const multiple = support.maxPartners > 1;
  const title = multiple ? 'Simulated partners' : 'Simulated partner';
  const solo = partners.length === 0;
  const choosing = picking === 'add' || (!multiple && !solo && picking === partners[0].slot);
  const now = replacedLabels?.join(', ') || 'Solo';
  const nextRun =
    replacedLabels && (partners.map((partner) => partnerLabel(support, partners, partner)).join(', ') || 'Solo');
  const notice = replacedLabels && (
    <span className="partner-restart">
      {now === nextRun ? (
        'Changes apply on restart.'
      ) : (
        <>
          <span>Now: {now}</span> <span>On restart: {nextRun}</span>
        </>
      )}
    </span>
  );

  const save = (choice: PartnerChoice) => {
    const next = partners.filter(({ slot }) => slot !== choice.slot);
    onPartnersChange([...next, choice].sort((a, b) => a.slot - b.slot));
  };
  const remove = (slot: number) => {
    onPartnersChange(partners.filter((partner) => partner.slot !== slot));
    setPicking(null);
  };

  function picker(chosen?: PartnerChoice) {
    // Reuse the first gap without renumbering anyone. The save owner returns choices in slot order.
    const gap = partners.findIndex(({ slot }, index) => slot !== index + 1);
    const slot = chosen?.slot ?? (gap < 0 ? partners.length : gap) + 1;
    return (
      <fieldset className="partner-picker" aria-label="Choose a role">
        {support.roles.map((role) => (
          <button
            key={role.id}
            type="button"
            tabIndex={-1}
            aria-label={role.label}
            aria-pressed={role.id === chosen?.roleId}
            onClick={() => {
              // The save owner keeps just the options shared with the new role.
              if (role.id !== chosen?.roleId) save({ slot, roleId: role.id, options: chosen?.options });
              setPicking(null);
            }}
          >
            <PartnerPortrait role={role} src={portraits.get(role.loadout.equipment)} />
            <span className="partner-identity">
              <span className="partner-name">{role.label}</span>
              {role.about && <span>{role.about}</span>}
            </span>
            {role.id === chosen?.roleId ? (
              <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                <path d="m2 6 3 3 5-6" fill="none" stroke="currentColor" strokeWidth="1.5" />
              </svg>
            ) : (
              <DisclosureChevron />
            )}
          </button>
        ))}
      </fieldset>
    );
  }

  return (
    <section
      className="rail-section configurer-partner"
      aria-label={title}
      onMouseDown={(event) => {
        if ((event.target as Element).closest('button')) event.preventDefault();
      }}
    >
      {solo && !choosing ? (
        <>
          <button
            type="button"
            className="partner-solo"
            tabIndex={-1}
            aria-label="Add simulated partner"
            onClick={() => setPicking('add')}
          >
            <span className="partner-preview">
              {support.roles.slice(0, 2).map((role) => (
                <PartnerPortrait key={role.id} role={role} small src={portraits.get(role.loadout.equipment)} />
              ))}
            </span>
            <span className="partner-name">Solo</span>
            <span>Add simulated partner</span>
            <DisclosureChevron />
          </button>
          {notice}
        </>
      ) : (
        <div className="configurer-section-head">
          <h3 className="section-label">
            {choosing ? 'Choose a partner role' : title}
            {multiple && !solo && !choosing && (
              <span className="partner-count">
                {partners.length} of {support.maxPartners}
              </span>
            )}
          </h3>
          {choosing ? (
            <OsrsButton variant="ghost" onClick={() => setPicking(null)}>
              Cancel
            </OsrsButton>
          ) : partners.length < support.maxPartners ? (
            <OsrsButton onClick={() => setPicking('add')}>Add partner</OsrsButton>
          ) : null}
          {notice}
        </div>
      )}
      {picking === 'add' && picker()}
      {partners.map((partner) => {
        const { slot, roleId } = partner;
        const role = partnerRole(support, roleId);
        const open = picking === slot;
        return (
          <fieldset
            key={slot}
            className={open ? 'partner-edit' : 'partner-slot'}
            aria-label={`Partner ${slot}: ${role.label}`}
          >
            {open ? (
              <>
                {multiple && (
                  <div className="configurer-section-head">
                    <span className="partner-name">Partner {slot}</span>
                    <OsrsButton variant="ghost" onClick={() => setPicking(null)}>
                      Cancel
                    </OsrsButton>
                  </div>
                )}
                {picker(partner)}
              </>
            ) : (
              <>
                <PartnerPortrait role={role} src={portraits.get(role.loadout.equipment)} />
                <div className="partner-identity">
                  <div className="partner-current">
                    <span className="partner-name">
                      {multiple && `${slot}. `}
                      {role.label}
                    </span>
                    <div className="partner-actions">
                      <OsrsButton variant="ghost" onClick={() => setPicking(slot)}>
                        Change
                      </OsrsButton>
                      <OsrsButton variant="ghost" onClick={() => remove(slot)}>
                        Remove
                      </OsrsButton>
                    </div>
                  </div>
                  {role.about && <span>{role.about}</span>}
                </div>
                <PartnerOptions key={roleId} role={role} partner={partner} onChange={save} />
              </>
            )}
          </fieldset>
        );
      })}
    </section>
  );
}
