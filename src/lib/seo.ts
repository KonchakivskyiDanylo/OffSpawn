import { useEffect } from 'react';
import type { GameMeta } from '@/games/registry';
import { SITE_URL } from './site';

/**
 * What a search engine sees of each page: its title, description and
 * canonical address.
 *
 * Read in two places so they cannot drift apart: `usePageMeta`, as the app
 * moves between pages, and `scripts/prerender.ts`, which writes a real HTML
 * page per game after the build so a crawler gets the words without running
 * the app. Until 1 Oct 2026 every address was a `#/…` hash, which a search
 * engine reads as the home page, and the whole site was one indexed page.
 */
export { SITE_URL };
export const SITE_NAME = 'OffSpawn';

export interface PageMeta {
  title: string;
  description: string;
  /** The canonical path, or null for a page that should not claim one. */
  path: string | null;
  /**
   * The 1200×630 card a shared link shows (`scripts/og-images.ts` draws them
   * into `public/og/`). Without one, the logo as a small square.
   */
  image?: string;
}

export const HOME_META: PageMeta = {
  // "Krillion-style" describes Deep Cut; the site is not Krillion and does not take its name.
  title: 'OffSpawn: competitive Fortnite puzzles and a Krillion-style daily',
  description:
    'Free puzzle games: guess competitive Fortnite pros from their results, teammates and earnings, or play a Krillion-style daily where the rarest answers score most. No sign-up.',
  path: '/',
  image: '/og/home.png',
};

/** Your stats: each browser's own, so nothing for a search engine to list (left out of the sitemap). */
export const STATS_META: PageMeta = {
  title: `Your stats | ${SITE_NAME}`,
  description: 'Your OffSpawn streak, rounds played, win rate and best scores, kept in your browser.',
  path: '/stats',
};

/** The account page: nothing on it for a search engine, so no address of its own to list. */
export const ACCOUNT_META: PageMeta = {
  title: `Your account | ${SITE_NAME}`,
  description: 'Create an OffSpawn account to appear on the Deep Cut leaderboard. Just a nickname and a password.',
  path: null,
};

export const PRIVACY_META: PageMeta = {
  title: `Privacy | ${SITE_NAME}`,
  description:
    'What OffSpawn keeps: no tracking, your results stay in your browser, finished rounds are counted anonymously, and an account is a nickname and a password.',
  path: '/privacy',
};

export const CREDITS_META: PageMeta = {
  title: `Credits & licence | ${SITE_NAME}`,
  description:
    'Where OffSpawn’s competitive Fortnite data comes from — Liquipedia — and the licence it is shared under.',
  path: '/credits',
};

export const NOT_FOUND_META: PageMeta = {
  title: `Page not found | ${SITE_NAME}`,
  description: HOME_META.description,
  path: null,
};

/** A game's page: its own search title and description, under its slug. */
export function gameMeta(game: GameMeta): PageMeta {
  return {
    title: `${game.seo?.title ?? `${game.title}: ${game.tagline.replace(/\.$/, '')}`} | ${SITE_NAME}`,
    description: game.seo?.description ?? game.tagline,
    path: `/game/${game.slug}`,
    image: `/og/${game.slug}.png`,
  };
}

/** The tags `usePageMeta` and the prerender both write, in one place. */
export function metaTags(meta: PageMeta): { attr: 'name' | 'property'; key: string; content: string }[] {
  // A page with no card of its own (Your stats, Privacy…) shows the home card,
  // not a logo: link previews take PNG or JPEG, never the SVG mark.
  meta = { ...meta, image: meta.image ?? '/og/home.png' };
  return [
    { attr: 'name', key: 'description', content: meta.description },
    { attr: 'property', key: 'og:site_name', content: SITE_NAME },
    { attr: 'property', key: 'og:type', content: 'website' },
    { attr: 'property', key: 'og:title', content: meta.title },
    { attr: 'property', key: 'og:description', content: meta.description },
    { attr: 'property', key: 'og:image', content: SITE_URL + (meta.image ?? '/logo.jpg') },
    ...(meta.image
      ? [
          { attr: 'property' as const, key: 'og:image:width', content: '1200' },
          { attr: 'property' as const, key: 'og:image:height', content: '630' },
        ]
      : []),
    ...(meta.path === null ? [] : [{ attr: 'property' as const, key: 'og:url', content: SITE_URL + meta.path }]),
    { attr: 'name', key: 'twitter:card', content: meta.image ? 'summary_large_image' : 'summary' },
  ];
}

/** Sets the page's title, description, canonical link and share tags while it is open. */
export function usePageMeta(meta: PageMeta): void {
  const { title, description, path, image } = meta;
  useEffect(() => {
    document.title = title;
    const tags = metaTags({ title, description, path, image });
    for (const { attr, key, content } of tags) {
      let tag = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
      if (!tag) {
        tag = document.createElement('meta');
        tag.setAttribute(attr, key);
        document.head.append(tag);
      }
      tag.content = content;
    }
    if (path === null) document.head.querySelector('meta[property="og:url"]')?.remove();
    if (!image) {
      for (const key of ['og:image:width', 'og:image:height']) document.head.querySelector(`meta[property="${key}"]`)?.remove();
    }

    let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (path === null) {
      canonical?.remove();
    } else {
      if (!canonical) {
        canonical = document.createElement('link');
        canonical.rel = 'canonical';
        document.head.append(canonical);
      }
      canonical.href = SITE_URL + path;
    }
  }, [title, description, path, image]);
}
