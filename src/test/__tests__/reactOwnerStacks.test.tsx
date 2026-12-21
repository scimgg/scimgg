// @vitest-environment happy-dom
import { render } from '@testing-library/react';
import * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { disableReactOwnerStacks } from '../reactOwnerStacks';

afterEach(() => vi.restoreAllMocks());

describe('React owner stacks in tests (src/test/setup.ts)', () => {
  it('are not captured', () => {
    // Each element keeps the stack it was created from; once the capture is off, they all share
    // React's one "unknown owner" stack instead of a fresh Error each.
    const debugStack = (element: React.ReactElement) => (element as unknown as { _debugStack?: unknown })._debugStack;
    const first = debugStack(<div />);
    const second = debugStack(<span />);
    expect(
      first !== undefined && first === second,
      `React ${React.version} captures an owner stack per element in tests again. src/test/setup.ts calls ` +
        'disableReactOwnerStacks (src/test/reactOwnerStacks.ts), which pins React internal ' +
        '__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE.recentlyCreatedOwnerStacks, written ' +
        'against React 19.3.1. See how jsxDEV in node_modules/react/cjs/react-jsx-dev-runtime.development.js now ' +
        "decides to build `new Error('react-stack-top-frame')`, and update disableReactOwnerStacks to match; " +
        'or delete it, its call in setup.ts and this test (app-rendering suites then run about 15-25% slower).',
    ).toBe(true);
  });

  it('skips the pin, changing nothing, for a React without that internal', () => {
    const counter = 'recentlyCreatedOwnerStacks';
    const internals = '__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE';
    expect(disableReactOwnerStacks(undefined)).toBe(false);
    expect(disableReactOwnerStacks({})).toBe(false);
    expect(disableReactOwnerStacks({ [internals]: null })).toBe(false);
    const renamed = { [internals]: { ownerStacksThisSecond: 0 } };
    expect(disableReactOwnerStacks(renamed)).toBe(false);
    expect(renamed[internals]).toEqual({ ownerStacksThisSecond: 0 });
    const retyped = { [internals]: { [counter]: '0' } };
    expect(disableReactOwnerStacks(retyped)).toBe(false);
    expect(retyped[internals]).toEqual({ [counter]: '0' });
    const frozen = { [internals]: Object.freeze({ [counter]: 0 }) };
    expect(disableReactOwnerStacks(frozen)).toBe(false);
    expect(frozen[internals][counter]).toBe(0);
    // The shape it was written for: pinned, the reset ignored, and pinning again is harmless.
    const current = { [internals]: { [counter]: 0 } };
    expect(disableReactOwnerStacks(current)).toBe(true);
    current[internals][counter] = 0;
    expect(current[internals][counter]).toBe(Number.POSITIVE_INFINITY);
    expect(disableReactOwnerStacks(current)).toBe(true);
  });

  it('still logs React warnings, naming the component they come from', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    function UnkeyedList() {
      return (
        <ul>
          {[1, 2].map((n) => (
            // biome-ignore lint/correctness/useJsxKeyInIterable: the missing key is the warning under test.
            <li>{n}</li>
          ))}
        </ul>
      );
    }
    render(<UnkeyedList />);
    const logged = error.mock.calls.map((args) => args.map(String).join(' '));
    const warning = logged.find((message) => message.includes('unique "key"'));
    expect(warning, logged.join('\n---\n')).toBeDefined();
    expect(warning).toContain('Check the render method of `UnkeyedList`');
  });

  it("still gives an error boundary the failed render's component stack", () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let componentStack: string | null | undefined;
    class Boundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
      state = { failed: false };
      static getDerivedStateFromError() {
        return { failed: true };
      }
      componentDidCatch(_error: unknown, info: React.ErrorInfo) {
        componentStack = info.componentStack;
      }
      render() {
        return this.state.failed ? null : this.props.children;
      }
    }
    function Broken(): React.ReactNode {
      throw new Error('broken');
    }
    function Parent() {
      return <Broken />;
    }
    render(
      <Boundary>
        <Parent />
      </Boundary>,
    );
    expect(componentStack).toMatch(/at Broken[\s\S]*at Parent[\s\S]*at Boundary/);
  });
});
