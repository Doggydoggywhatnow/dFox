/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Address rules for the dFox home screen: which typed addresses are websites,
 * and which hosts belong to a saved site. Interface logic only; nothing here
 * changes how pages are loaded.
 */

export const MAX_SITES = 10;
export const MAX_EXTRA_DOMAINS = 10;

const COUNTRY_SECOND_LEVEL = new Set([
  "ac", "co", "com", "edu", "go", "gob", "gouv", "gov", "govt", "ltd", "mil",
  "ne", "net", "nhs", "nic", "nom", "or", "org", "plc", "sch",
]);

const SHARED_HOSTING = new Set([
  "github.io", "gitlab.io", "netlify.app", "vercel.app", "pages.dev", "web.app",
  "firebaseapp.com", "appspot.com", "herokuapp.com", "azurewebsites.net",
  "blogspot.com", "wordpress.com", "substack.com", "tumblr.com",
  "neocities.org", "wixsite.com", "squarespace.com", "carrd.co", "glitch.me",
  "onrender.com",
]);

const LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

export function isValidHost(host) {
  if (!host || host.length > 253) {
    return false;
  }
  const labels = host.split(".");
  if (labels.length < 2 || labels.some(l => !LABEL.test(l))) {
    return false;
  }
  const tld = labels.at(-1);
  return tld.startsWith("xn--") || /^[a-z]+$/.test(tld);
}

/** What someone typed ("metrotransit.org") as an https address, or null. */
export function normalize(input) {
  let text = (input ?? "").trim();
  if (!text || /\s/.test(text)) {
    return null;
  }
  const lower = text.toLowerCase();
  if (lower.startsWith("http://")) {
    text = "https://" + text.slice(7);
  } else if (!lower.startsWith("https://")) {
    if (text.includes("://") || /^[a-z]+:/i.test(text.split("/")[0].replace(/:\d+$/, ""))) {
      return null;
    }
    text = "https://" + text;
  }
  let url;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.username || url.password || !isValidHost(url.hostname)) {
    return null;
  }
  return url.href;
}

/** A typed extra domain ("login.example.com", "*.example.com", a full address) as a host. */
export function normalizeDomain(input) {
  const text = (input ?? "").trim().replace(/^\*\./, "").replace(/^\./, "");
  const url = normalize(text);
  return url ? new URL(url).hostname : null;
}

export function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase().replace(/\.$/, "") || null;
  } catch {
    return null;
  }
}

export function isWebAddress(url) {
  return /^https?:\/\//i.test(url ?? "");
}

/**
 * The part of a host that names the site: "www.metrotransit.org" and
 * "app.metrotransit.org" both give "metrotransit.org".
 */
export function siteDomain(host) {
  const labels = host.toLowerCase().replace(/\.$/, "").split(".");
  if (labels.length <= 2) {
    return labels.join(".");
  }
  const lastTwo = labels.slice(-2).join(".");
  const takeThree =
    SHARED_HOSTING.has(lastTwo) ||
    (labels.at(-1).length == 2 && COUNTRY_SECOND_LEVEL.has(labels.at(-2)));
  return takeThree ? labels.slice(-3).join(".") : lastTwo;
}

export function hostMatches(host, domains) {
  return domains.some(d => host == d || host.endsWith("." + d));
}

/** Domains every saved site allows: its own site domain plus its extra domains. */
export function siteDomains(sites) {
  const domains = new Set();
  for (const site of sites) {
    const host = hostOf(site.url);
    if (host) {
      domains.add(siteDomain(host));
    }
    for (const extra of site.extraDomains ?? []) {
      domains.add(extra);
    }
  }
  return [...domains];
}

/** The saved site a page belongs to, if any. */
export function siteFor(url, sites) {
  const host = hostOf(url);
  if (!host) {
    return null;
  }
  return sites.find(s => hostMatches(host, siteDomains([s]))) ?? null;
}

/** "www.theguardian.com" gives "theguardian.com". */
export function displayHost(url) {
  return (hostOf(url) ?? url).replace(/^www\./, "");
}

/** "https://www.metrotransit.org/" gives "Metrotransit". */
export function fallbackName(url) {
  const host = hostOf(url);
  if (!host) {
    return url;
  }
  const label = siteDomain(host).split(".")[0];
  return label.charAt(0).toUpperCase() + label.slice(1);
}
