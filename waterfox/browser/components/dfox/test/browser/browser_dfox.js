/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const SITES_PREF = "dfox.sites";
const PAGE =
  "https://example.com/browser/waterfox/browser/components/dfox/test/browser/file_dfox_links.html";

add_setup(async function () {
  await SpecialPowers.pushPrefEnv({
    set: [
      [
        SITES_PREF,
        JSON.stringify([
          { id: "t1", name: "Example", url: "https://example.com/", extraDomains: [] },
        ]),
      ],
    ],
  });
});

add_task(async function test_regular_interface_is_hidden() {
  for (const id of ["navigator-toolbox", "nav-bar", "TabsToolbar"]) {
    const node = document.getElementById(id);
    ok(!node || !node.checkVisibility(), `${id} is hidden`);
  }
  ok(document.getElementById("dfox-bar"), "The dFox bar exists");
  ok(document.getElementById("dfox-home"), "The dFox home screen exists");
  ok(
    document.getElementById("focusURLBar").hasAttribute("disabled"),
    "The address bar shortcut is disabled"
  );
});

add_task(async function test_home_screen_tiles() {
  const tiles = document.querySelectorAll("#dfox-home .dfox-tile");
  is(tiles.length, 2, "One site tile and the add tile");
  is(
    tiles[0].querySelector(".dfox-tile-name").textContent,
    "Example",
    "The tile shows the site's name"
  );
});

add_task(async function test_taps_stay_on_saved_sites() {
  const browser = gBrowser.selectedBrowser;
  BrowserTestUtils.startLoadingURIString(browser, PAGE);
  await BrowserTestUtils.browserLoaded(browser, false, PAGE);
  ok(document.getElementById("dfox-home").hidden, "The page is shown, not the home screen");

  await BrowserTestUtils.synthesizeMouseAtCenter("#outside", {}, browser);
  const notice = document.querySelector("#dfox-bar .dfox-notice");
  await BrowserTestUtils.waitForCondition(() => !notice.hidden, "The refusal notice shows");
  ok(notice.textContent.includes("example.org"), "The notice names the refused site");
  is(browser.currentURI.spec, PAGE, "The page did not leave the saved site");

  const inside = PAGE + "?inside";
  const loaded = BrowserTestUtils.browserLoaded(browser, false, inside);
  await BrowserTestUtils.synthesizeMouseAtCenter("#inside", {}, browser);
  await loaded;
  is(browser.currentURI.spec, inside, "Links within the saved site open");
});

add_task(async function test_home_button_returns_home() {
  document.querySelector("#dfox-bar .dfox-icon-button").click();
  await BrowserTestUtils.waitForCondition(
    () => !document.getElementById("dfox-home").hidden,
    "The home screen comes back"
  );
});
