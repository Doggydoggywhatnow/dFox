/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

const RULES_KEY = "dfox:rules";

function hostMatches(host, domains) {
  return domains.some(d => host == d || host.endsWith("." + d));
}

/**
 * Stops link taps that would leave your saved sites (or, for a link opened from
 * another app, that link's site). Navigations a page starts by itself are left alone.
 */
export class DFoxChild extends JSWindowActorChild {
  handleEvent(event) {
    if (event.defaultPrevented || !event.isTrusted) {
      return;
    }
    if (event.type == "click" && event.button != 0) {
      return;
    }
    if (event.type == "auxclick" && event.button != 1) {
      return;
    }
    const link = event
      .composedPath()
      .find(node => node.localName == "a" || node.localName == "area");
    const href = link?.href;
    if (!href || !/^https?:\/\//i.test(href) || link.hasAttribute("download")) {
      return;
    }

    const opensNewPage =
      event.type == "auxclick" ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      ["_blank", "_top", "_parent"].includes(link.target?.toLowerCase());
    if (this.browsingContext != this.browsingContext.top && !opensNewPage) {
      return;
    }

    let host;
    try {
      host = new URL(href).hostname.toLowerCase();
    } catch {
      return;
    }
    const rules = Services.cpmm.sharedData.get(RULES_KEY);
    if (!rules) {
      return;
    }
    const tabDomains = rules.tabs?.[this.browsingContext.top.browserId] ?? [];
    if (hostMatches(host, rules.domains) || hostMatches(host, tabDomains)) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    this.sendAsyncMessage("DFox:Blocked", { host });
  }
}
