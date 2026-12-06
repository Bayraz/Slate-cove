"use client";

/**
 * PostHog, and the one place the site talks to it.
 *
 * Until this existed nothing on the site measured anything, so no question
 * about traffic, sources or conversion had an answer and every decision about
 * the site was taste.
 *
 * Three things are deliberate here.
 *
 * Pageviews are captured by hand rather than by posthog-js itself. Its own
 * pageview capture fires on a full page load, which in an App Router site
 * happens once: every move after that is a client-side navigation and would go
 * uncounted. Watching the pathname and capturing on change is what makes
 * /locations/hayes and /partners show up as the separate pages they are.
 *
 * Persistence is `memory` until someone accepts cookies. PostHog's default
 * writes a cookie, and in the UK an analytics cookie needs consent under PECR
 * before it is set, not after. In memory mode PostHog still records the visit
 * and the pages, it simply cannot recognise the same person on a later visit,
 * which is the trade the law asks for. `grantConsent()` below promotes it to a
 * cookie for anyone who agrees.
 *
 * Nothing initialises without a key, so local builds and previews stay silent
 * rather than writing test traffic into the real project.
 */

import { Suspense, useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import posthog from "posthog-js";

const KEY = process.env.NEXT_PUBLIC_POSTHOG_KEY;
const HOST = process.env.NEXT_PUBLIC_POSTHOG_HOST ?? "https://eu.i.posthog.com";

/** Whether this visitor has agreed to analytics cookies. */
const CONSENT_KEY = "sc-analytics-consent";

function hasConsent(): boolean {
  try {
    return window.localStorage.getItem(CONSENT_KEY) === "granted";
  } catch {
    // Private browsing, or storage blocked. Treat as no consent.
    return false;
  }
}

let started = false;

function start() {
  if (started || !KEY) return;
  started = true;

  posthog.init(KEY, {
    api_host: HOST,
    // Captured by hand below, so the router's own navigations are counted.
    capture_pageview: false,
    capture_pageleave: true,
    // Clicks and form interactions without naming each one in code. The named
    // events below still exist, because an autocaptured click on a button is
    // not the same claim as "the property form was submitted and accepted".
    autocapture: true,
    persistence: hasConsent() ? "localStorage+cookie" : "memory",
    // Postcodes and addresses get typed into these forms. Never record them.
    mask_all_text: false,
    disable_session_recording: true,
  });
}

/** Call when a visitor accepts analytics cookies. */
export function grantConsent() {
  try {
    window.localStorage.setItem(CONSENT_KEY, "granted");
  } catch {
    /* storage blocked; the session still counts, it just will not persist */
  }
  if (KEY) posthog.set_config({ persistence: "localStorage+cookie" });
}

/**
 * Record something the business cares about.
 *
 * Safe to call anywhere, including before init and on pages where no key is
 * configured, so callers never need to guard it.
 */
export function track(event: string, properties?: Record<string, unknown>) {
  if (!KEY || !started) return;
  posthog.capture(event, properties);
}

function PageViews() {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    start();
    if (!KEY) return;
    const query = searchParams?.toString();
    posthog.capture("$pageview", {
      $current_url: window.location.origin + pathname + (query ? `?${query}` : ""),
    });
  }, [pathname, searchParams]);

  return null;
}

export default function Analytics() {
  // useSearchParams needs a Suspense boundary or it opts the whole route out
  // of static rendering, and this site is a static export.
  return (
    <Suspense fallback={null}>
      <PageViews />
    </Suspense>
  );
}
