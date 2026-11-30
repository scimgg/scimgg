import { type LauncherGlyph, LauncherIcon } from './launcher/launcherIcons';
import { HoverHintLink } from './ui/HoverHintControl';
import './CommunityLinks.css';

/**
 * The community links: the Discord server and the GitHub repository, as marks in the top chrome's
 * corner, the Settings header and the Mobile Menu; and where to report problems with an encounter
 * still in beta.
 */

export const DISCORD_URL = 'https://discord.gg/ScjNrusYeD';

/** An invite straight to the server's #bug-reports channel. */
export const BUG_REPORTS_URL = 'https://discord.gg/NDnxuScBsb';

export const GITHUB_URL = 'https://github.com/scimgg/scimgg';

/** The issue form picker (`.github/ISSUE_TEMPLATE`). */
export const NEW_ISSUE_URL = `${GITHUB_URL}/issues/new/choose`;

export interface CommunityLinkData {
  readonly id: string;
  readonly href: string;
  /** Its name, the hover card's text. */
  readonly label: string;
  /** What following it does, for assistive technology. */
  readonly description: string;
  /** Its mark, the link's only visible content. */
  readonly glyph: LauncherGlyph;
}

/** In reading order; each host lays them out outward from its own control (Plugins, Search). */
export const COMMUNITY_LINKS: readonly CommunityLinkData[] = [
  {
    id: 'discord',
    href: DISCORD_URL,
    label: 'Discord',
    description: 'Join the Scim.GG Discord',
    glyph: 'discord',
  },
  {
    id: 'github',
    href: GITHUB_URL,
    label: 'GitHub',
    description: 'View the Scim.GG source on GitHub',
    glyph: 'github',
  },
];

/**
 * One community link, opened in a new tab: only its mark shows, and its name is the hover card's.
 * Each host styles it through `className`.
 */
export function CommunityLink({
  link,
  className,
  onClick,
}: {
  readonly link: CommunityLinkData;
  readonly className: string;
  readonly onClick?: () => void;
}) {
  const { href, label, description, glyph } = link;
  return (
    <HoverHintLink
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
      hint={label}
      aria-label={description}
      // Opening a link must not leave the browser's focus ring on it (Keyboard and focus policy).
      onMouseDown={(event) => event.preventDefault()}
      tabIndex={-1}
      onClick={onClick}
    >
      <LauncherIcon glyph={glyph} />
    </HoverHintLink>
  );
}

/** A link inside a line of body copy, opened in a new tab. */
function ReportLink({ href, children }: { readonly href: string; readonly children: string }) {
  return (
    <a className="report-issues-link" href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

/**
 * Where players report problems with an encounter still in beta: a sentence after the picker's
 * blurb, or a note under the setup panel's description.
 */
export function ReportIssues({ form }: { readonly form: 'sentence' | 'note' }) {
  const discord = <ReportLink href={BUG_REPORTS_URL}>#bug-reports</ReportLink>;
  const github = <ReportLink href={NEW_ISSUE_URL}>GitHub issue</ReportLink>;
  return form === 'sentence' ? (
    <>
      Report issues in Discord's {discord} channel, or open a {github}.
    </>
  ) : (
    // The note's words and links wrap as whole pieces, so each link keeps its touch target.
    <p className="encounter-beta-note">
      <span>Report issues in Discord's</span> {discord} <span>channel, or open a</span> {github}
    </p>
  );
}
