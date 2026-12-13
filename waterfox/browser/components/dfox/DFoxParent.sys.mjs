/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  DFox: "resource:///modules/DFox.sys.mjs",
});

export class DFoxParent extends JSWindowActorParent {
  receiveMessage(message) {
    if (message.name != "DFox:Blocked") {
      return;
    }
    const browser = this.browsingContext.top.embedderElement;
    const win = browser?.ownerGlobal;
    if (win) {
      lazy.DFox.onBlocked(win, browser, message.data.host);
    }
  }
}
