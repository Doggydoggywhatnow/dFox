/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import {
  MAX_EXTRA_DOMAINS,
  MAX_SITES,
  displayHost,
  fallbackName,
  hostMatches,
  hostOf,
  isWebAddress,
  normalize,
  normalizeDomain,
  siteDomain,
  siteDomains,
  siteFor,
} from "resource:///modules/DFoxRules.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  PlacesUtils: "resource://gre/modules/PlacesUtils.sys.mjs",
});

const SITES_PREF = "dfox.sites";
const RULES_KEY = "dfox:rules";
const STYLESHEET = "chrome://browser/content/waterfox/dfox/dfox.css";
const HTML_NS = "http://www.w3.org/1999/xhtml";

// Pages that may sit behind the home screen without opening the viewer.
const BACKGROUND_PAGES = new Set([
  "about:blank",
  "about:home",
  "about:newtab",
  "about:privatebrowsing",
  "about:sessionrestore",
  "about:welcome",
]);

// Shortcuts that lead to the address bar, search, tabs, bookmarks, history or
// other parts of the regular browser interface.
const DISABLED_KEYS = [
  "key_newNavigatorTab",
  "focusURLBar",
  "focusURLBar2",
  "key_search",
  "key_search2",
  "key_openAddons",
  "openFileKb",
  "goHome",
  "showAllHistoryKb",
  "key_aboutProcesses",
  "key_viewSource",
  "key_viewSourceSafari",
  "key_viewInfo",
  "addBookmarkAsKb",
  "bookmarkAllTabsKb",
  "manBookmarkKb",
  "viewBookmarksSidebarKb",
  "viewBookmarksToolbarKb",
  "viewGenaiChatSidebarKb",
  "viewOpenTabsSidebarKb",
  "toggleSidebarKb",
  "key_gotoHistory",
  "key_showAllTabs",
  "key_addTabSplitView",
  "key_separateTabSplitView",
  "key_duplicateTab",
  "key_selectTab1",
  "key_selectTab2",
  "key_selectTab3",
  "key_selectTab4",
  "key_selectTab5",
  "key_selectTab6",
  "key_selectTab7",
  "key_selectTab8",
  "key_selectLastTab",
];

const LETTER_COLORS = [
  "#2d5f8f", "#8f2d56", "#2d8f6b", "#8f6a2d",
  "#5b2d8f", "#2d7f8f", "#8f3a2d", "#4a5a6a",
];

function hashCode(text) {
  let hash = 0;
  for (const char of text) {
    hash = (hash * 31 + char.codePointAt(0)) | 0;
  }
  return Math.abs(hash);
}

/**
 * dFox: Waterfox as a small viewer for up to ten chosen websites. This module
 * only replaces the browser window's interface; page loading, networking,
 * privacy and security behaviour are Waterfox's own and are left unchanged.
 */
export const DFox = {
  _initialized: false,
  _sites: [],
  _windows: new Map(),
  _tabDomains: new Map(),
  _recentlyBlocked: new Map(),

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    this._sites = this._load();
    Services.prefs.addObserver(SITES_PREF, this);

    ChromeUtils.registerWindowActor("DFox", {
      parent: { esModuleURI: "resource:///modules/DFoxParent.sys.mjs" },
      child: {
        esModuleURI: "resource:///modules/DFoxChild.sys.mjs",
        events: {
          click: { capture: true, mozSystemGroup: true },
          auxclick: { capture: true, mozSystemGroup: true },
        },
      },
      allFrames: true,
      messageManagerGroups: ["browsers"],
    });

    this._publish();
    Services.obs.addObserver(this, "browser-window-before-show");
    Services.obs.addObserver(this, "browser-delayed-startup-finished");
    for (const win of Services.wm.getEnumerator("navigator:browser")) {
      if (win.gBrowser) {
        this.onWindowOpened(win);
        this._windows.get(win)?.onDelayedStartup();
      }
    }
  },

  observe(subject, topic) {
    switch (topic) {
      case "browser-window-before-show":
        this.onWindowOpened(subject);
        break;
      case "browser-delayed-startup-finished":
        this._windows.get(subject)?.onDelayedStartup();
        break;
      case "nsPref:changed":
        this._sites = this._load();
        this._publish();
        for (const view of this._windows.values()) {
          view.refresh();
        }
        break;
    }
  },

  onWindowOpened(win) {
    if (this._windows.has(win) || !win.gBrowser) {
      return;
    }
    const view = new DFoxWindow(win);
    this._windows.set(win, view);
    win.addEventListener(
      "unload",
      () => {
        view.uninit();
        this._windows.delete(win);
      },
      { once: true }
    );
  },

  onBlocked(win, browser, host) {
    const view = this._windows.get(win);
    view?.onBlocked(browser, host);
  },

  get sites() {
    return this._sites;
  },

  _load() {
    try {
      const list = JSON.parse(Services.prefs.getStringPref(SITES_PREF, "[]"));
      return list
        .filter(s => s && typeof s.id == "string" && normalize(s.url))
        .slice(0, MAX_SITES)
        .map(s => ({
          id: s.id,
          name: String(s.name || fallbackName(s.url)),
          url: s.url,
          extraDomains: Array.isArray(s.extraDomains)
            ? s.extraDomains.filter(d => typeof d == "string").slice(0, MAX_EXTRA_DOMAINS)
            : [],
        }));
    } catch {
      return [];
    }
  },

  _save(list) {
    Services.prefs.setStringPref(SITES_PREF, JSON.stringify(list));
    Services.prefs.savePrefFile(null);
  },

  _sameSite(a, b) {
    return a.replace(/\/$/, "") == b.replace(/\/$/, "");
  },

  /** Returns null on success, or a message to show. */
  addSite(address, name) {
    const url = normalize(address);
    if (!url) {
      return "That doesn't look like a website address.";
    }
    if (this._sites.length >= MAX_SITES) {
      return `You already have ${MAX_SITES} sites. Remove one first.`;
    }
    if (this._sites.some(s => this._sameSite(s.url, url))) {
      return "That site is already saved.";
    }
    this._save([
      ...this._sites,
      {
        id: Services.uuid.generateUUID().toString().slice(1, -1),
        name: name.trim() || fallbackName(url),
        url,
        extraDomains: [],
      },
    ]);
    return null;
  },

  updateSite(id, name, address) {
    const url = normalize(address);
    if (!url) {
      return "That doesn't look like a website address.";
    }
    if (this._sites.some(s => s.id != id && this._sameSite(s.url, url))) {
      return "That site is already saved.";
    }
    this._save(
      this._sites.map(s =>
        s.id == id ? { ...s, name: name.trim() || s.name, url } : s
      )
    );
    return null;
  },

  removeSite(id) {
    this._recentlyBlocked.delete(id);
    this._save(this._sites.filter(s => s.id != id));
  },

  moveSite(id, delta) {
    const list = [...this._sites];
    const from = list.findIndex(s => s.id == id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= list.length) {
      return;
    }
    list.splice(to, 0, list.splice(from, 1)[0]);
    this._save(list);
  },

  addExtraDomain(id, input) {
    const site = this._sites.find(s => s.id == id);
    const host = normalizeDomain(input);
    if (!site || !host) {
      return "That doesn't look like a domain.";
    }
    if (site.extraDomains.includes(host) || hostMatches(host, siteDomains([{ url: site.url }]))) {
      return "That's already allowed.";
    }
    if (site.extraDomains.length >= MAX_EXTRA_DOMAINS) {
      return `A site can have at most ${MAX_EXTRA_DOMAINS} extra domains.`;
    }
    const blocked = this._recentlyBlocked.get(id);
    if (blocked) {
      this._recentlyBlocked.set(id, blocked.filter(h => h != host));
    }
    this._save(
      this._sites.map(s =>
        s.id == id ? { ...s, extraDomains: [...s.extraDomains, host] } : s
      )
    );
    return null;
  },

  removeExtraDomain(id, host) {
    this._save(
      this._sites.map(s =>
        s.id == id
          ? { ...s, extraDomains: s.extraDomains.filter(d => d != host) }
          : s
      )
    );
  },

  recentlyBlocked(id) {
    return this._recentlyBlocked.get(id) ?? [];
  },

  noteBlocked(siteId, host) {
    const list = this.recentlyBlocked(siteId).filter(h => h != host);
    this._recentlyBlocked.set(siteId, [host, ...list].slice(0, 5));
  },

  tabDomains(browserId) {
    return this._tabDomains.get(browserId) ?? [];
  },

  setTabDomains(browserId, domains) {
    if (domains.length) {
      this._tabDomains.set(browserId, [...new Set(domains)]);
    } else {
      this._tabDomains.delete(browserId);
    }
    this._publish();
  },

  addTabDomain(browserId, domain) {
    const current = this.tabDomains(browserId);
    if (!current.includes(domain)) {
      this.setTabDomains(browserId, [...current, domain]);
    }
  },

  allows(browserId, host) {
    return (
      hostMatches(host, siteDomains(this._sites)) ||
      hostMatches(host, this.tabDomains(browserId))
    );
  },

  _publish() {
    const tabs = {};
    for (const [id, domains] of this._tabDomains) {
      tabs[id] = domains;
    }
    Services.ppmm.sharedData.set(RULES_KEY, {
      domains: siteDomains(this._sites),
      tabs,
    });
    Services.ppmm.sharedData.flush();
  },
};

class DFoxWindow {
  constructor(win) {
    this.win = win;
    this.doc = win.document;
    this.gBrowser = win.gBrowser;
    this.isPopup = !win.toolbar.visible;
    this.homeVisible = false;
    this.anchors = new WeakMap();
    this.openedByPage = new WeakSet();

    win.windowUtils.loadSheetUsingURIString(
      STYLESHEET,
      win.windowUtils.AUTHOR_SHEET
    );
    this.doc.documentElement.setAttribute("dfox", this.isPopup ? "popup" : "main");
    for (const id of DISABLED_KEYS) {
      this.doc.getElementById(id)?.setAttribute("disabled", "true");
    }

    this._buildBar();
    if (!this.isPopup) {
      this._buildHome();
    }

    this.gBrowser.addTabsProgressListener(this);
    for (const type of ["TabOpen", "TabClose", "TabSelect"]) {
      this.gBrowser.tabContainer.addEventListener(type, this);
    }

    if (!this.isPopup && !this._openedWithLink()) {
      this.showHome(true);
    }
    this.updateBar();
  }

  uninit() {
    this.gBrowser.removeTabsProgressListener(this);
    for (const type of ["TabOpen", "TabClose", "TabSelect"]) {
      this.gBrowser.tabContainer.removeEventListener(type, this);
    }
    for (const tab of this.gBrowser.tabs) {
      DFox.setTabDomains(tab.linkedBrowser.browserId, []);
    }
  }

  onDelayedStartup() {
    // With the address bar hidden, anchor permission and other prompts to the
    // dFox bar instead of the window's corner.
    const notifications = this.win.PopupNotifications;
    if (!notifications) {
      return;
    }
    const original = notifications._getVisibleAnchorElement;
    notifications._getVisibleAnchorElement = anchor => {
      const result = original ? original.call(notifications, anchor) : anchor;
      return result?.checkVisibility() ? result : this.titleBox;
    };
  }

  _openedWithLink() {
    let arg = this.win.arguments?.[0];
    try {
      if (arg instanceof Ci.nsIArray) {
        arg = arg.queryElementAt(0, Ci.nsISupportsString).data;
      } else if (arg instanceof Ci.nsISupportsString) {
        arg = arg.data;
      }
    } catch {
      return false;
    }
    return typeof arg == "string" && isWebAddress(arg);
  }

  el(tag, attrs = {}, children = []) {
    const node = this.doc.createElementNS(HTML_NS, tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (key == "text") {
        node.textContent = value;
      } else if (key.startsWith("on")) {
        node.addEventListener(key.slice(2), value);
      } else if (value !== false && value != null) {
        node.setAttribute(key, value === true ? "" : value);
      }
    }
    node.append(...children);
    return node;
  }

  /* Top bar shown above a page: home or close, the site, back, reload. */

  _buildBar() {
    this.homeButton = this.el("button", {
      class: "dfox-icon-button",
      onclick: () => this.goHome(),
    });
    this.logo = this.el("span", { class: "dfox-bar-logo" });
    this.title = this.el("span", { class: "dfox-bar-title" });
    this.subtitle = this.el("span", { class: "dfox-bar-subtitle" });
    this.titleBox = this.el("span", { class: "dfox-bar-titles" }, [
      this.title,
      this.subtitle,
    ]);
    this.closePageButton = this.el("button", {
      class: "dfox-text-button",
      title: "Close this page and go back to the previous one",
      text: "Close page",
      onclick: () => this.gBrowser.removeTab(this.gBrowser.selectedTab),
    });
    this.backButton = this.el("button", {
      class: "dfox-icon-button",
      title: "Previous page",
      "aria-label": "Previous page",
      text: "←",
      onclick: () => this.gBrowser.goBack(),
    });
    this.reloadButton = this.el("button", {
      class: "dfox-icon-button",
      title: "Reload",
      "aria-label": "Reload",
      text: "↻",
      onclick: () => this.gBrowser.reload(),
    });
    this.notice = this.el("div", { class: "dfox-notice", role: "status", hidden: true });
    this.bar = this.el("div", { id: "dfox-bar" }, [
      this.homeButton,
      this.logo,
      this.titleBox,
      this.closePageButton,
      this.backButton,
      this.reloadButton,
      this.notice,
    ]);
    this.doc.getElementById("browser").before(this.bar);
  }

  updateBar() {
    const browser = this.gBrowser.selectedBrowser;
    const url = browser.currentURI?.spec ?? "about:blank";
    const site = siteFor(url, DFox.sites);
    const anchor = this.anchors.get(browser);
    const linkMode = this.isPopup || !site;

    this.homeButton.textContent = linkMode ? "✕" : "⌂";
    const homeLabel = this.isPopup
      ? "Close window"
      : linkMode
        ? "Close and go to your sites"
        : "Back to your sites";
    this.homeButton.title = homeLabel;
    this.homeButton.setAttribute("aria-label", homeLabel);

    let title;
    if (site) {
      title = site.name;
    } else if (isWebAddress(url)) {
      title = anchor ? anchor.name : displayHost(url);
    } else {
      title = browser.contentTitle || this.gBrowser.selectedTab.label || "dFox";
    }
    this.title.textContent = title;

    const host = hostOf(url);
    const onOwnSite =
      !host ||
      !isWebAddress(url) ||
      (site && hostMatches(host, siteDomains([site]))) ||
      (anchor && hostMatches(host, [anchor.domain]));
    this.subtitle.textContent = onOwnSite ? "" : displayHost(url);
    this.subtitle.hidden = onOwnSite;

    this._fillLogo(this.logo, site ?? { name: title, url }, 24);
    this.backButton.disabled = !this.gBrowser.canGoBack;
    this.closePageButton.hidden =
      !this.openedByPage.has(this.gBrowser.selectedTab) || this.gBrowser.tabs.length < 2;
  }

  _fillLogo(box, site, size) {
    box.textContent = "";
    box.style.backgroundColor = LETTER_COLORS[hashCode(site.url) % LETTER_COLORS.length];
    box.textContent = (site.name.match(/[\p{L}\p{N}]/u)?.[0] ?? "?").toUpperCase();
    box.classList.remove("dfox-has-icon");
    if (!isWebAddress(site.url)) {
      return;
    }
    const token = Symbol("logo");
    box._dfoxToken = token;
    lazy.PlacesUtils.favicons
      .getFaviconForPage(Services.io.newURI(site.url), size * 4)
      .then(favicon => {
        if (!favicon || box._dfoxToken != token) {
          return;
        }
        const img = this.el("img", { src: favicon.dataURI.spec, alt: "" });
        box.textContent = "";
        box.style.backgroundColor = "";
        box.classList.add("dfox-has-icon");
        box.append(img);
      })
      .catch(() => {});
  }

  showNotice(text) {
    this.notice.textContent = text;
    this.notice.hidden = false;
    this.win.clearTimeout(this._noticeTimer);
    this._noticeTimer = this.win.setTimeout(() => {
      this.notice.hidden = true;
    }, 4500);
  }

  onBlocked(browser, host) {
    const site = siteFor(browser.currentURI?.spec ?? "", DFox.sites);
    if (site) {
      DFox.noteBlocked(site.id, host);
      this.showNotice(
        `${host} isn't one of your sites. To allow it, right-click ${site.name} on the home screen.`
      );
    } else {
      this.showNotice(`dFox only opens the link you were sent, not ${host}.`);
    }
  }

  /* Home screen: the tiles. */

  _buildHome() {
    this.grid = this.el("div", { class: "dfox-grid" });
    this.hint = this.el("p", { class: "dfox-hint" });
    this.menu = this.el("div", { class: "dfox-menu", hidden: true }, [
      this.el("button", {
        text: "Waterfox settings",
        onclick: () => {
          this.menu.hidden = true;
          this.win.openPreferences();
        },
      }),
      this.el("button", {
        text: "New private window",
        onclick: () => {
          this.menu.hidden = true;
          this.win.OpenBrowserWindow({ private: true });
        },
      }),
    ]);
    const menuButton = this.el("button", {
      class: "dfox-icon-button",
      title: "More options",
      "aria-label": "More options",
      text: "⋮",
      onclick: () => {
        this.menu.hidden = !this.menu.hidden;
      },
    });
    this.dialogLayer = this.el("div", { class: "dfox-dialog-layer", hidden: true });
    this.home = this.el("div", { id: "dfox-home", hidden: true }, [
      this.el("div", { class: "dfox-home-header" }, [
        this.el("span", { class: "dfox-home-title", text: "dFox" }),
        menuButton,
      ]),
      this.menu,
      this.el("div", { class: "dfox-home-center" }, [this.grid]),
      this.hint,
      this.dialogLayer,
    ]);
    this.home.addEventListener("keydown", event => {
      if (event.key == "Escape") {
        this.menu.hidden = true;
        this.closeDialog();
      }
    });
    this.doc.getElementById("browser").after(this.home);
    this.renderHome();
  }

  renderHome() {
    if (!this.grid) {
      return;
    }
    const sites = DFox.sites;
    this.grid.textContent = "";
    for (const site of sites) {
      const logo = this.el("span", { class: "dfox-tile-logo" });
      this._fillLogo(logo, site, 72);
      this.grid.append(
        this.el(
          "button",
          {
            class: "dfox-tile",
            title: site.url,
            onclick: () => this.openSite(site),
            oncontextmenu: event => {
              event.preventDefault();
              this.editSite(site.id);
            },
          },
          [logo, this.el("span", { class: "dfox-tile-name", text: site.name })]
        )
      );
    }
    if (sites.length < MAX_SITES) {
      this.grid.append(
        this.el("button", { class: "dfox-tile", onclick: () => this.addSite() }, [
          this.el("span", { class: "dfox-tile-logo dfox-add", text: "+" }),
          this.el("span", { class: "dfox-tile-name", text: "Add site" }),
        ])
      );
    }
    this.hint.textContent = sites.length
      ? `${sites.length} of ${MAX_SITES} sites · right-click a site to edit it`
      : `Add up to ${MAX_SITES} websites you need. Only those sites open here.`;
  }

  refresh() {
    this.renderHome();
    if (this.editingId) {
      if (DFox.sites.some(s => s.id == this.editingId)) {
        this.editSite(this.editingId, true);
      } else {
        this.closeDialog();
      }
    }
    this.updateBar();
  }

  showHome(visible) {
    if (this.isPopup || !this.home) {
      return;
    }
    this.homeVisible = visible;
    this.home.hidden = !visible;
    this.bar.hidden = visible;
    this.doc.getElementById("browser").toggleAttribute("dfox-hidden", visible);
    if (visible) {
      this.menu.hidden = true;
      this.renderHome();
      this.home.querySelector(".dfox-tile")?.focus();
    }
  }

  openSite(site) {
    const browser = this.gBrowser.selectedBrowser;
    const host = hostOf(site.url);
    this.anchors.set(browser, { name: site.name, domain: siteDomain(host) });
    DFox.setTabDomains(browser.browserId, []);
    this.showHome(false);
    this.win.openTrustedLinkIn(site.url, "current");
    this.updateBar();
  }

  goHome() {
    if (this.isPopup) {
      this.win.close();
      return;
    }
    const selected = this.gBrowser.selectedTab;
    for (const tab of [...this.gBrowser.tabs]) {
      if (tab != selected) {
        this.gBrowser.removeTab(tab, { animate: false });
      }
    }
    const browser = selected.linkedBrowser;
    this.anchors.delete(browser);
    DFox.setTabDomains(browser.browserId, []);
    this.win.openTrustedLinkIn("about:blank", "current");
    this.showHome(true);
  }

  /* Dialogs. */

  closeDialog() {
    if (!this.dialogLayer) {
      return;
    }
    this.dialogLayer.hidden = true;
    this.dialogLayer.textContent = "";
    this.editingId = null;
  }

  _dialog(title, body, buttons) {
    this.dialogLayer.textContent = "";
    const dialog = this.el("div", { class: "dfox-dialog", role: "dialog", "aria-label": title }, [
      this.el("h2", { text: title }),
      ...body,
      this.el("div", { class: "dfox-dialog-buttons" }, buttons),
    ]);
    this.dialogLayer.append(dialog);
    this.dialogLayer.hidden = false;
    dialog.querySelector("input")?.focus();
    return dialog;
  }

  _field(label, value, placeholder) {
    const input = this.el("input", { type: "text", value, placeholder, spellcheck: "false" });
    return [input, this.el("label", {}, [this.el("span", { text: label }), input])];
  }

  addSite() {
    const [address, addressRow] = this._field("Address", "", "example.com");
    const [name, nameRow] = this._field("Name (optional)", "", "");
    const error = this.el("p", { class: "dfox-error", hidden: true });
    const submit = () => {
      const message = DFox.addSite(address.value, name.value);
      if (message) {
        error.textContent = message;
        error.hidden = false;
      } else {
        this.closeDialog();
      }
    };
    for (const input of [address, name]) {
      input.addEventListener("keydown", e => e.key == "Enter" && submit());
    }
    this._dialog("Add a website", [addressRow, nameRow, error], [
      this.el("button", { text: "Cancel", onclick: () => this.closeDialog() }),
      this.el("button", { class: "dfox-primary", text: "Add", onclick: submit }),
    ]);
  }

  editSite(id, keepFields = false) {
    const site = DFox.sites.find(s => s.id == id);
    if (!site) {
      return;
    }
    const previous = keepFields ? this._editFields : null;
    this.editingId = id;
    const index = DFox.sites.indexOf(site);
    const [name, nameRow] = this._field("Name", previous?.name ?? site.name, "");
    const [address, addressRow] = this._field("Address", previous?.address ?? site.url, "");
    this._editFields = { name: name.value, address: address.value };
    name.addEventListener("input", () => (this._editFields.name = name.value));
    address.addEventListener("input", () => (this._editFields.address = address.value));
    const error = this.el("p", { class: "dfox-error", hidden: true });

    const position = this.el("div", { class: "dfox-row" }, [
      this.el("span", { text: `Position ${index + 1} of ${DFox.sites.length}` }),
      this.el("button", {
        text: "← Earlier",
        disabled: index == 0,
        onclick: () => DFox.moveSite(id, -1),
      }),
      this.el("button", {
        text: "Later →",
        disabled: index == DFox.sites.length - 1,
        onclick: () => DFox.moveSite(id, 1),
      }),
    ]);

    const extras = site.extraDomains.map(host =>
      this.el("div", { class: "dfox-row" }, [
        this.el("span", { class: "dfox-grow", text: host }),
        this.el("button", {
          text: "Remove",
          "aria-label": `Stop allowing ${host}`,
          onclick: () => DFox.removeExtraDomain(id, host),
        }),
      ])
    );
    const extraInput = this.el("input", {
      type: "text",
      placeholder: "login.example.com",
      spellcheck: "false",
    });
    const extraError = this.el("p", { class: "dfox-error", hidden: true });
    const addExtra = value => {
      const message = DFox.addExtraDomain(id, value);
      extraError.textContent = message ?? "";
      extraError.hidden = !message;
    };
    extraInput.addEventListener("keydown", e => e.key == "Enter" && addExtra(extraInput.value));
    const suggestions = DFox.recentlyBlocked(id)
      .filter(h => !site.extraDomains.includes(h))
      .map(host =>
        this.el("button", { class: "dfox-chip", text: `+ ${host}`, onclick: () => addExtra(host) })
      );

    const save = () => {
      const message = DFox.updateSite(id, name.value, address.value);
      if (message) {
        error.textContent = message;
        error.hidden = false;
      } else {
        this.closeDialog();
      }
    };
    const remove = () => {
      this._dialog(`Remove ${site.name}?`, [
        this.el("p", { text: "It disappears from your home screen. You can add it again later." }),
      ], [
        this.el("button", { text: "Cancel", onclick: () => this.editSite(id) }),
        this.el("button", {
          class: "dfox-danger",
          text: "Remove",
          onclick: () => {
            DFox.removeSite(id);
            this.closeDialog();
          },
        }),
      ]);
    };

    this._dialog("Edit site", [
      nameRow,
      addressRow,
      error,
      position,
      this.el("h3", { text: "Also allow" }),
      this.el("p", {
        class: "dfox-help",
        text: "Other addresses this site needs, like its sign-in page (subdomains included). Pages the site sends you to by itself are already allowed while you use it.",
      }),
      ...extras,
      this.el("div", { class: "dfox-row" }, [
        extraInput,
        this.el("button", { text: "Add", onclick: () => addExtra(extraInput.value) }),
      ]),
      extraError,
      ...(suggestions.length
        ? [
            this.el("p", { class: "dfox-help", text: "Recently blocked here, click to allow:" }),
            this.el("div", { class: "dfox-chips" }, suggestions),
          ]
        : []),
    ], [
      this.el("button", { class: "dfox-danger dfox-left", text: "Remove", onclick: remove }),
      this.el("button", { text: "Cancel", onclick: () => this.closeDialog() }),
      this.el("button", { class: "dfox-primary", text: "Save", onclick: save }),
    ]);
  }

  /* Tabs and page changes. */

  handleEvent(event) {
    switch (event.type) {
      case "TabOpen": {
        // A page opened a new tab: it keeps the allowances of the page it came
        // from. A tab without an opener is a link from another app.
        const opener = event.target.openerTab?.linkedBrowser;
        const browser = event.target.linkedBrowser;
        const anchor = opener && this.anchors.get(opener);
        if (anchor) {
          this.anchors.set(browser, anchor);
          DFox.setTabDomains(browser.browserId, DFox.tabDomains(opener.browserId));
        }
        if (opener) {
          this.openedByPage.add(event.target);
        }
        this.win.setTimeout(() => {
          if (event.target.isConnected) {
            this.gBrowser.selectedTab = event.target;
          }
        }, 0);
        break;
      }
      case "TabClose":
        DFox.setTabDomains(event.target.linkedBrowser.browserId, []);
        this.win.setTimeout(() => this.updateBar(), 0);
        break;
      case "TabSelect": {
        const page = (this.gBrowser.selectedBrowser.currentURI?.spec ?? "").replace(/[#?].*$/, "");
        if (this.homeVisible && page && !BACKGROUND_PAGES.has(page)) {
          this.showHome(false);
        }
        this.updateBar();
        break;
      }
    }
  }

  onLocationChange(browser, webProgress, request, location) {
    if (!webProgress.isTopLevel) {
      return;
    }
    const url = location.spec;
    if (isWebAddress(url)) {
      const host = hostOf(url);
      if (!this.anchors.has(browser)) {
        const site = siteFor(url, DFox.sites);
        this.anchors.set(browser, {
          name: site?.name ?? displayHost(url),
          domain: siteDomain(host),
        });
        DFox.addTabDomain(browser.browserId, siteDomain(host));
      } else if (!DFox.allows(browser.browserId, host)) {
        // The page took you here by itself (a redirect, a form, a script), as
        // for a sign-in page: it stays allowed until you go home.
        DFox.addTabDomain(browser.browserId, host);
      }
    }
    if (browser != this.gBrowser.selectedBrowser) {
      return;
    }
    const page = url.replace(/[#?].*$/, "");
    if (this.homeVisible && !BACKGROUND_PAGES.has(page)) {
      this.showHome(false);
    }
    this.updateBar();
  }

  onStateChange() {}
  onProgressChange() {}
  onStatusChange() {}
  onSecurityChange() {}
  onContentBlockingEvent() {}
}

DFoxWindow.prototype.QueryInterface = ChromeUtils.generateQI([
  "nsIWebProgressListener",
  "nsISupportsWeakReference",
]);
