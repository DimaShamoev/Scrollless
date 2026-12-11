export type RuleType = 'block' | 'blur' | 'cover';

export interface Rule {
  /** Settings key; rules with the same id share one switch. */
  id: string;
  /** Label shown in the popup. */
  name: string;
  /** Hostnames; subdomains are included automatically. */
  domains: string[];
  /**
   * 'block' = leave the page; 'blur' = blur post media and thumbnails (when the blur switch is on);
   * 'cover' = put an overlay on short-video carousels inside a feed (Shorts shelves, reel strips).
   */
  type: RuleType;
  /** '/' is the root only, '/x/*' is /x and below, '*' elsewhere matches one path segment. */
  paths: string[];
  /** Off until the user enables it. */
  optional?: boolean;
  /** Blur only: the media and thumbnails to blur. */
  selectors?: string[];
  /** Blur only: blurred items can still be clicked open (otherwise clicks on them are stopped). */
  clickable?: boolean;
  /** Blur only: for sites without known selectors: blur large images, cover videos and video embeds. */
  media?: boolean;
  /** Cover only: links to short videos; the smallest block holding 3 or more different ones is covered. */
  items?: string;
  /** Block only: block once this selector matches (such pages aren't blocked before they load). */
  when?: string;
}

export interface Settings {
  enabled: boolean;
  scrollBlock: boolean;
  /** Rule id -> on/off, only for switches the user has touched. */
  sites: Record<string, boolean>;
  allowlist: string[];
  pausedUntil: number;
  /** Blur thumbnails and post media on the supported sites. */
  blur: boolean;
  /** The user's own sites, where posts are blurred and videos covered: "example.com" or "example.com/some/path". */
  customBlocks: string[];
  /** Sites that are always blocked, whatever the pause, master switch or allowlist say. */
  blockedSites: string[];
}

export type ScriptName = 'content' | 'scroll-lock';

export type Message =
  | { type: 'return-url'; blockedUrl: string }
  | { type: 'url-changed' }
  | { type: 'ping'; script: ScriptName };

export interface ReturnUrlReply {
  url: string | null;
}
