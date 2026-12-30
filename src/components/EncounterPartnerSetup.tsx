import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { type PartnerRole, type PartnerSupport, partnerRole } from '../core/partners/partner';
import { partnerLabel } from '../encounters/partnerRoster';
import type { PartnerChoice } from '../hooks/partnerChoices';
import { ESC_PRIORITY, useEscapeLayer } from '../hooks/useEscapeLayer';
import type { AnimationSystem } from '../render/core/animation';
import { cachedPartnerPortraits, partnerPortraits } from '../render/preview/partnerPortraits';
import type { PlayerModelLoader } from '../rs/model/PlayerModelLoader';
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
  partyControls?: ReactNode;
  /** Who a restart would replace, or have behave differently; empty in a solo fight. Absent when nothing waits for one. */
  replacedLabels?: readonly string[];
}

type Editor = null | { view: 'add' } | { view: 'partner' | 'change'; slot: number };

function PartnerPortrait({ role, src, compact }: { role: PartnerRole; src?: HTMLCanvasElement; compact: boolean }) {
  const { head, weapon, body, shield } = role.loadout.equipment;
  const items = compact ? [weapon ?? head ?? body] : [weapon, head, shield, body];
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
  partyControls,
  replacedLabels,
}: EncounterPartnerSetupProps) {
  const [editor, setEditor] = useState<Editor>(null);
  const [portraits, setPortraits] = useState(() =>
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
  const onlyRole = support.roles.length === 1 ? support.roles[0] : undefined;
  const title = multiple ? 'Simulated partners' : 'Simulated partner';
  const solo = partners.length === 0;
  // Tie the editor to a slot, not its position in the row. Reset, Undo or another
  // tab can take away the slot or the room the picker is open for.
  const adding = editor?.view === 'add';
  const selected = editor && !adding ? partners.find(({ slot }) => slot === editor.slot) : undefined;
  if (editor && (adding ? partners.length >= support.maxPartners : !selected)) setEditor(null);
  const changing = editor?.view === 'change' ? selected : undefined;
  const choosing = adding || !!changing;
  const current = multiple ? selected : partners[0];
  const currentRole = current && partnerRole(support, current.roleId);
  const back = () => setEditor(changing && multiple ? { slot: changing.slot, view: 'partner' } : null);
  // The loadout and modifier subviews cover this rail and get the first dismissal.
  useEscapeLayer(ESC_PRIORITY.ENCOUNTER_PICKER - 2, !!editor, back);
  const now = replacedLabels?.join(', ') || 'Solo';
  const nextRun =
    replacedLabels && (partners.map((partner) => partnerLabel(support, partners, partner)).join(', ') || 'Solo');
  const notice = replacedLabels && (
    <span className="configurer-restart">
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
    setEditor(null);
  };

  // Reuse the first gap without renumbering anyone. The save owner returns choices in slot order.
  const gap = partners.findIndex(({ slot }, index) => slot !== index + 1);
  const nextSlot = (gap < 0 ? partners.length : gap) + 1;
  const addPartner = () => {
    if (onlyRole) {
      save({ slot: nextSlot, roleId: onlyRole.id });
      setEditor(null);
    } else setEditor({ view: 'add' });
  };

  function portrait(role: PartnerRole, index = 0, count = 1) {
    const views = portraits.get(role.loadout.equipment);
    // Evenly distribute the occupied slots between the two inward-facing views.
    const angle = views && count > 1 ? Math.round((index * (views.length - 1)) / (count - 1)) : 0;
    return <PartnerPortrait key={`portrait:${role.id}`} role={role} src={views?.[angle]} compact={count > 1} />;
  }

  function slotButtons() {
    return partners.map(({ slot, roleId }, index) => {
      const role = partnerRole(support, roleId);
      return (
        <button
          key={slot}
          type="button"
          tabIndex={-1}
          aria-label={`Partner ${slot}: ${role.label}`}
          aria-pressed={selected && selected.slot === slot}
          onClick={() => setEditor({ slot, view: 'partner' })}
        >
          {selected ? (
            slot
          ) : (
            <>
              {portrait(role, index, partners.length)}
              <span className="partner-caption">
                <span>{slot}.</span> {role.label}
                {partners.length === 1 && <span className="partner-edit-label">Edit partner</span>}
                <DisclosureChevron />
              </span>
            </>
          )}
        </button>
      );
    });
  }

  function picker() {
    const slot = changing?.slot ?? nextSlot;
    return (
      <fieldset className="partner-picker" aria-label="Choose a role">
        {support.roles.map((role) => (
          <button
            key={role.id}
            type="button"
            tabIndex={-1}
            aria-label={role.label}
            aria-pressed={role.id === changing?.roleId}
            onClick={() => {
              // The save owner keeps just the options shared with the new role.
              if (role.id !== changing?.roleId) save({ slot, roleId: role.id, options: changing?.options });
              back();
            }}
          >
            {portrait(role)}
            <span className="partner-identity">
              <span className="partner-name">{role.label}</span>
              {role.about && <span>{role.about}</span>}
            </span>
            {role.id === changing?.roleId ? (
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
      {solo && !adding ? (
        <button
          type="button"
          className="partner-solo"
          tabIndex={-1}
          aria-label="Add simulated partner"
          onClick={addPartner}
        >
          <span className="partner-preview">
            {support.roles.slice(0, 2).map((role, index, roles) => portrait(role, index, roles.length))}
          </span>
          <span className="partner-name">Solo</span>
          <span>Add simulated partner</span>
          {!onlyRole && <DisclosureChevron />}
        </button>
      ) : (
        <div className="configurer-section-head">
          {selected && multiple && !choosing ? (
            <div className="partner-nav">
              <button type="button" tabIndex={-1} onClick={back}>
                <DisclosureChevron /> Lineup
              </button>
              {partners.length > 1 && <span className="partner-numbers">{slotButtons()}</span>}
            </div>
          ) : (
            <h3 className="section-label">
              {changing && multiple
                ? `Choose a role for partner ${changing.slot}`
                : choosing
                  ? 'Choose a partner role'
                  : title}
              {multiple && !choosing && (
                <span className="configurer-count">
                  {partners.length} of {support.maxPartners}
                </span>
              )}
            </h3>
          )}
          {choosing ? (
            <OsrsButton variant="ghost" onClick={back}>
              Cancel
            </OsrsButton>
          ) : partners.length < support.maxPartners ? (
            <OsrsButton onClick={addPartner}>Add partner</OsrsButton>
          ) : null}
          {!solo && partyControls}
        </div>
      )}
      {choosing ? (
        picker()
      ) : current && currentRole ? (
        <fieldset
          key={current.slot}
          className="partner-slot"
          aria-label={`Partner ${current.slot}: ${currentRole.label}`}
        >
          {portrait(currentRole)}
          <div className="partner-identity">
            <div className="partner-current">
              <span className="partner-name">
                {multiple && `${current.slot}. `}
                {currentRole.label}
              </span>
              <div className="partner-actions">
                {!onlyRole && (
                  <OsrsButton variant="ghost" onClick={() => setEditor({ slot: current.slot, view: 'change' })}>
                    Change
                  </OsrsButton>
                )}
                <OsrsButton variant="ghost" onClick={() => remove(current.slot)}>
                  Remove
                </OsrsButton>
              </div>
            </div>
            {currentRole.about && <span>{currentRole.about}</span>}
          </div>
          <PartnerOptions key={current.roleId} role={currentRole} partner={current} onChange={save} />
        </fieldset>
      ) : !solo ? (
        <div className="partner-lineup">{slotButtons()}</div>
      ) : null}
      {notice}
    </section>
  );
}
