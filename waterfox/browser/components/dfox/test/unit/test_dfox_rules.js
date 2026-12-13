/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const {
  MAX_SITES,
  fallbackName,
  hostMatches,
  normalize,
  normalizeDomain,
  siteDomain,
  siteDomains,
  siteFor,
} = ChromeUtils.importESModule("resource:///modules/DFoxRules.sys.mjs");

add_task(function test_normalize() {
  Assert.equal(normalize("metrotransit.org"), "https://metrotransit.org/");
  Assert.equal(normalize("  MetroTransit.org "), "https://metrotransit.org/");
  Assert.equal(normalize("http://example.com/a?b=1"), "https://example.com/a?b=1");
  Assert.equal(normalize("example.com:8443"), "https://example.com:8443/");
  Assert.equal(normalize("münchen.de"), "https://xn--mnchen-3ya.de/");
  for (const bad of [
    "",
    "not a site",
    "localhost",
    "javascript:alert(1)",
    "file:///etc/hosts",
    "ftp://example.com",
    "user@example.com",
    "192.168.1.1",
  ]) {
    Assert.equal(normalize(bad), null, bad);
  }
});

add_task(function test_site_domains() {
  Assert.equal(siteDomain("www.metrotransit.org"), "metrotransit.org");
  Assert.equal(siteDomain("api.tfl.gov.uk"), "tfl.gov.uk");
  Assert.equal(siteDomain("alice.github.io"), "alice.github.io");

  const sites = [
    {
      id: "1",
      name: "Bank",
      url: "https://mybank.com/",
      extraDomains: ["login.bankprovider.com"],
    },
    { id: "2", name: "Pages", url: "https://alice.github.io/" },
  ];
  const domains = siteDomains(sites);
  Assert.ok(hostMatches("www.mybank.com", domains));
  Assert.ok(hostMatches("sso.login.bankprovider.com", domains));
  Assert.ok(!hostMatches("bankprovider.com", domains));
  Assert.ok(!hostMatches("evilmybank.com", domains));
  Assert.ok(!hostMatches("bob.github.io", domains));
  Assert.equal(siteFor("https://login.bankprovider.com/x", sites).id, "1");
  Assert.equal(siteFor("https://example.com/", sites), null);
});

add_task(function test_names_and_limits() {
  Assert.equal(MAX_SITES, 10);
  Assert.equal(fallbackName("https://www.metrotransit.org/"), "Metrotransit");
  Assert.equal(normalizeDomain("*.example.com"), "example.com");
  Assert.equal(normalizeDomain("https://Login.Example.com/start"), "login.example.com");
  Assert.equal(normalizeDomain("nope nope"), null);
});
