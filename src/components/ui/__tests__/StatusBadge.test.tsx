// @vitest-environment happy-dom

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { EncounterBadges } from '../StatusBadge';

afterEach(cleanup);

it('names lesson availability once without adding another control to the encounter row', () => {
  render(
    <button type="button">
      General Graardor
      <EncounterBadges beta training />
    </button>,
  );
  const row = screen.getByRole('button', { name: 'General Graardor Beta Lessons available' });
  const marker = screen.getByRole('img', { name: 'Lessons available' });
  expect(marker).toHaveTextContent(/^Lessons$/);
  expect(marker.querySelector('svg[data-glyph="training"]')).toHaveAttribute('aria-hidden', 'true');
  expect(row.querySelector('button, a, [tabindex]')).toBeNull();
});
