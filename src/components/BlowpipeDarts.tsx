import { BLOWPIPE_DART_IDS } from '../data/blowpipeDarts';
import { findEquipmentCatalogItem } from '../data/equipmentCatalog';
import { getItemSpriteUrl } from '../services/ItemSpriteService';
import { PixelSprite } from './PixelSprite';
import './BlowpipeDarts.css';

export function dartName(id: number): string {
  return findEquipmentCatalogItem(id)?.name ?? 'Dart';
}

export function dartStackName(id: number): string {
  return `${dartName(id).toLowerCase()}s`;
}

/** The slot owns the hit target; the inset is part of its item image, not a second button. */
export function BlowpipeDartBadge({ id }: { id: number }) {
  return (
    <span className="blowpipe-dart-badge" aria-hidden="true">
      <PixelSprite src={getItemSpriteUrl(id)} width={18} alt="" />
    </span>
  );
}

export interface BlowpipeDartEditor {
  readonly loadedId: number;
  readonly shared: boolean;
  readonly onChoose: (dartId: number) => void;
}

export function BlowpipeDartChoices({ editor, onDismiss }: { editor: BlowpipeDartEditor; onDismiss: () => void }) {
  return (
    <div className="blowpipe-dart-choices">
      <div role="listbox" aria-label="Blowpipe darts" className="blowpipe-dart-options">
        {BLOWPIPE_DART_IDS.map((id) => {
          const name = dartName(id);
          return (
            <button
              key={id}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={id === editor.loadedId}
              aria-label={name}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                editor.onChoose(id);
                onDismiss();
              }}
            >
              <PixelSprite src={getItemSpriteUrl(id)} width={36} height={32} alt="" />
              <span className="slot-picker__name">{name.replace(/ dart$/, '')}</span>
              {id === editor.loadedId && (
                <svg className="blowpipe-dart-check" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                  <path d="m2 6 3 3 5-6" fill="none" stroke="currentColor" strokeWidth="1.5" />
                </svg>
              )}
            </button>
          );
        })}
      </div>
      {editor.shared && <p>Shared by all blowpipes in this loadout.</p>}
    </div>
  );
}
