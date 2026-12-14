# dFox

dFox is a desktop app for **viewing only a handful of websites (up to 10)**, without a full web
browser. Pick the sites you need, like a transit timetable, the weather or your bank, and dFox
shows just those. There is no address bar, no search and no tab strip, which helps cut down on
screen time.

dFox is [Waterfox](https://www.waterfox.net/) (and so the Gecko engine) with its browser
interface replaced. It is the desktop sibling of
[dView](https://github.com/Doggydoggywhatnow/dView), which does the same on Android with up to
5 sites. Built and tested on Linux (x86-64); current version **1.0.0**, based on Waterfox 153.9.0.

## How it works

- The home screen shows your sites as **rounded-square tiles with each site's logo**, in the
  middle of the window. Click one to open it.
- Click **Add site**, type an address (`metrotransit.org`) and optionally a name.
- **Right-click** a tile to rename it, change its address, move it, allow extra domains, or
  remove it.
- Logos are the icons Waterfox already saves when you visit a site; dFox makes no extra requests
  for them. Until a site has been visited once, its tile shows a coloured square with its first
  letter.
- While a site is open, a slim bar at the top has **home**, the site's logo and name, **back** and
  **reload**.
- The **⋮** menu on the home screen opens **Waterfox settings** (privacy, content blocking,
  clearing data) and **new private windows**.

### Only your sites open

- **Links you click** can only go to your saved sites (and their subdomains, so `www.` and `maps.`
  of the same site work) and to the site's **extra domains**. Any other address is refused with a
  short message.
- **Pages the site sends you to by itself** (redirects, forms it submits, scripts that move you on
  without a click) are allowed, for example a sign-in or payment page on another domain. That
  domain then stays allowed until you go back to the home screen. While you are on another domain
  its address is shown under the site's name.
- **Extra domains:** right-click a site, then *Also allow*, to let it open other addresses it
  needs, like `login.bankprovider.com` (subdomains included). Addresses that were just blocked on
  that site are offered there with one click.
- If a site opens a page in a new tab, it is shown in place, with a **Close page** button that
  takes you back. A separate pop-up window (some sign-in pages use one) gets **✕** to close it.
- Images, maps, videos and other content that a page embeds from other domains always load.

### Links from other apps

dFox can be your **default app for links** (its menu entry is listed as a web browser). A link
from another app opens on its own, with **✕** to close it; clicks stay on that link's site and
your saved sites. A link to one of your saved sites opens with that site's settings.

### What was removed from the interface

Menus, tabs, the address and search bar, toolbars and bookmarks, sidebars and vertical tabs, the
status bar, and the keyboard shortcuts that lead to them (address bar, search, new tab, history,
bookmarks, add-ons, page source, tab switching). The page context menu no longer offers web
search, bookmarks, opening links in new tabs or windows, sending to devices, or page source.

### What is unchanged

dFox changes **only the interface**. Page loading, networking, privacy and security features
(including Waterfox's content blocker) and the Gecko engine are Waterfox's own and untouched.
The "only your sites" rule lives in the interface, so treat it as a screen-time guardrail, not a
security boundary.

## Install (Debian, Ubuntu and derivatives)

```bash
sudo apt install ./dfox_1.0.0_amd64.deb
```

Then open **dFox** from your app menu, or run `dfox`.

- Installs to `/usr/lib/dfox`, with a `dfox` command, a desktop entry and icons.
- dFox keeps its **own profile** in `~/.local/share/dfox`, separate from any Waterfox or Firefox
  install.
- It doesn't update itself; install a newer `.deb` to update.
- To uninstall: `sudo apt remove dfox` (your profile stays in `~/.local/share/dfox`).

## Building

dFox builds like Waterfox, with the Mozilla build system (`./mach`). On Linux:

1. Get the toolchain Waterfox expects (Clang 23 and the WebAssembly sysroot) into
   `~/.mozbuild`. This needs `zstd` installed:

   ```bash
   scripts/fetch-clang-23.sh
   ```

2. Use the Rust version Waterfox's CI uses (at least 1.99):

   ```bash
   rustup default 1.100.1
   ```

3. Fetch the translations submodule (it is listed with an SSH address; this uses HTTPS instead):

   ```bash
   git -c url."https://github.com/".insteadOf="git@github.com:" submodule update --init --depth 1 waterfox/browser/locales
   ```

4. Build, then package:

   ```bash
   ./mach build
   ```

   ```bash
   ./mach package
   ```

5. Turn the package into a `.deb` (written next to the package in `obj-*/dist/`):

   ```bash
   scripts/package-dfox-deb.sh 1.0.0
   ```

The plain `.mozconfig` makes a development build. Waterfox's release settings
(`waterfox/build/mozconfig-x86_64-pc-linux-gnu`, with LTO and PGO) make faster binaries but take
several hours more to build.

After changing only dFox's interface files, `./mach build faster` rebuilds just those, which is
much quicker than a full build.

### Where the code is

Everything dFox adds is in `waterfox/browser/components/dfox/`:

| File | What it does |
| --- | --- |
| `DFox.sys.mjs` | Saved sites (`dfox.sites` preference), the home screen, the top bar, dialogs, and per-window wiring |
| `DFoxRules.sys.mjs` | Address rules: what counts as a website, which hosts belong to a site |
| `DFoxChild.sys.mjs`, `DFoxParent.sys.mjs` | Stop link clicks that would leave your sites, and report them to the window |
| `content/dfox.css` | Hides the regular interface and styles dFox's |

It is started from `waterfox/browser/components/WaterfoxGlue.sys.mjs`.

### Tests

```bash
./mach xpcshell-test waterfox/browser/components/dfox/test/unit
```

```bash
./mach mochitest --headless waterfox/browser/components/dfox/test/browser
```

The first tests the address rules; the second tests the hidden interface, the tiles and the link
rule in a browser window. Waterfox and Firefox browser tests that expect the regular toolbars
will fail in dFox, since those toolbars are hidden.

## Known limitations

- Waterfox's first-run welcome page stays hidden behind the home screen; its choices are all in
  Waterfox settings (⋮ menu).
- Dragging a link from another app onto the window isn't blocked.
- Only Linux has been built and tested; the interface code is the same on Windows and macOS.

## Based on Waterfox

Waterfox is a customisable browser based on Mozilla Firefox. Most Firefox development
documentation applies to this tree; see the
[Firefox Source Docs](https://firefox-source-docs.mozilla.org/) for the build system, testing
tools and platform code.

## License

Like Waterfox and Firefox, mostly the Mozilla Public License 2.0, with other licenses for some
parts. See `LICENSE` and `toolkit/content/license.html` for the full list.
