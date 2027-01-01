import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react';
import {
  acceptsKeybindingKey,
  isChordBinding,
  type KeybindingDefinition,
  keybindingId,
} from '../../hooks/keybindStore';
import { formatKeyName } from '../../hooks/useGamePanelShortcuts';
import { captureKeybind } from '../../input/keybindCapture';
import { formatHotkey, hotkeyFromEvent, sideButtonKey } from '../../util/hotkey';

interface KeybindingEditorProps {
  readonly binding: KeybindingDefinition;
  readonly value: string;
  readonly editing: boolean;
  readonly readOnly: boolean;
  readonly description: string;
  readonly footerRef: RefObject<HTMLDivElement | null>;
  readonly onEdit: () => void;
  readonly onChange: (value: string) => void;
  readonly onCancel: () => void;
}

export function KeybindingEditor({
  binding,
  value,
  editing,
  readOnly,
  description,
  footerRef,
  onEdit,
  onChange,
  onCancel,
}: KeybindingEditorProps) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const handlers = useRef({ onChange, onCancel });
  handlers.current = { onChange, onCancel };
  const chord = isChordBinding(binding);

  useLayoutEffect(() => {
    if (!editing) return;
    const release = captureKeybind((event) => {
      if (event.target !== buttonRef.current) return false;
      // Unsupported keys leave this field recording. A handled key (returning true) is prevented
      // by captureKeybind, so recording Tab does not move focus.
      if (event.repeat || event.isComposing || !acceptsKeybindingKey(binding, event.key)) return true;
      const hotkey = hotkeyFromEvent(event);
      if (chord && !hotkey) return true;
      handlers.current.onChange(chord && hotkey ? formatHotkey(hotkey) : event.key);
      return true;
    });
    // A side button records from anywhere, as a key does, and on release: until then the field still
    // records, so the press and the release are both kept from the browser's Back and Forward.
    const recordableButton = (event: Event) => {
      const key = event instanceof MouseEvent ? sideButtonKey(event.button) : undefined;
      return key && acceptsKeybindingKey(binding, key) ? key : undefined;
    };
    const onMouseDown = (event: MouseEvent) => {
      if (recordableButton(event)) event.preventDefault();
    };
    const onMouseUp = (event: MouseEvent) => {
      const key = recordableButton(event);
      if (!key) return;
      event.preventDefault();
      handlers.current.onChange(key);
    };
    const cancel = () => handlers.current.onCancel();
    const outside = (event: Event) => {
      if (recordableButton(event)) return;
      if (
        event.target instanceof Node &&
        !buttonRef.current?.contains(event.target) &&
        !footerRef.current?.contains(event.target)
      )
        cancel();
    };
    window.addEventListener('mousedown', onMouseDown, true);
    window.addEventListener('mouseup', onMouseUp, true);
    window.addEventListener('blur', cancel);
    window.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside);
    return () => {
      release();
      window.removeEventListener('mousedown', onMouseDown, true);
      window.removeEventListener('mouseup', onMouseUp, true);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside);
    };
  }, [editing, binding, chord, footerRef]);

  useLayoutEffect(() => {
    if (editing) buttonRef.current?.focus({ preventScroll: true });
  }, [editing]);
  // The button holds focus only while it records the key; afterwards it lets go, so Space and
  // Enter are game keys again rather than a request to record another. A passive cleanup: React
  // puts back focus that is lost while it commits, which would undo a layout-phase blur.
  useEffect(() => {
    if (!editing) return;
    const button = buttonRef.current;
    return () => {
      if (document.activeElement === button) button?.blur();
    };
  }, [editing]);

  const display = value ? (chord ? value.split('+').map(formatKeyName).join(' + ') : formatKeyName(value)) : 'Unbound';

  return (
    <button
      type="button"
      ref={buttonRef}
      className={`keybindings-value${editing ? ' is-recording' : ''}${value ? '' : ' is-unbound'}`}
      data-keybinding-id={keybindingId(binding)}
      disabled={readOnly}
      aria-label={editing ? 'Record shortcut' : `Rebind ${binding.group}: ${binding.label}`}
      aria-describedby={description}
      onClick={onEdit}
    >
      <kbd>{display}</kbd>
    </button>
  );
}
