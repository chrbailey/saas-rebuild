// Random menus with a known answer. A wrong "you could stop paying for Sales" is
// the most expensive mistake the report can make, and menus come in more shapes
// than anyone thinks of. The seed is fixed, so a failure can be repeated.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import { readsLikeAFeature } from "../../extension/lib/classify.js";
import { extractPage } from "../../extension/lib/extract.js";

const { chromium } = createRequire(import.meta.url)("playwright");
const NAMES = "Quotes Orders Invoices Payments Bills Leads Deals Tickets Tasks Jobs Assets Contracts Refunds Vendors Reports Items".split(" ");
const TAG = { flat: "", list: "li", boxes: "div", "list below": "li", "list inside": "li", section: "" };
let browser;
before(async () => { browser = await chromium.launch(); });
after(() => browser?.close());

/** One menu, and which entries truly belong to each of its parts. */
function randomMenu(random) {
  const chance = (n) => random() < n;
  const pick = (list) => list[Math.floor(random() * list.length)];
  const style = pick(Object.keys(TAG));
  const names = [...NAMES].sort(() => random() - 0.5);
  const truth = {};
  const link = (name) => `<a href="/${name}">${pick(["", "<i></i>"])}${name}${pick(["", "", "<span>3</span>"])}</a>`;
  const wrap = (html, kind = "") => (TAG[style] ? `<${TAG[style]} class="${kind}">${html}</${TAG[style]}>` : html);
  const entry = (part) => {
    const name = names.pop();
    truth[part].push(name);
    if (chance(0.1)) return wrap(`<button aria-haspopup="menu">${name}</button>`);
    if (chance(0.05)) return wrap(`<div role="menuitem">${name}</div>`);
    if (chance(0.07)) return wrap(`<button>${name}</button>`);
    if (chance(0.07)) return wrap(`${link(name)}<a href="/${name}/new">+</a>`);
    if (chance(0.07)) { const below = names.pop(); truth[part].push(below); return wrap(`${link(name)}<ul><li>${link(below)}</li></ul>`); }
    if (chance(0.07)) return `<div>${link(name)}<span>New</span></div>`;
    if (chance(0.05)) return `<ul><li>${link(name)}</li></ul>`;
    return wrap(link(name));
  };
  const between = () => (chance(0.75) ? "" : pick([wrap("", "divider") || "<hr>", "<span>3</span>", "<span>New</span>", wrap("<button>Add order</button>"), wrap('<button aria-expanded="false">More</button>')]));
  const parts = ["Sales", "Money", "Service"].slice(0, 1 + Math.floor(random() * 3)).map((part) => {
    truth[part] = [];
    const inside = Array.from({ length: 2 + Math.floor(random() * 2) }, () => between() + entry(part)).join("") + between();
    const alone = chance(0.2) ? wrap(link(names.pop())) : "";
    return { flat: `<h4>${part}</h4>${inside}`, list: `<li class="title">${part}</li>${inside}`, boxes: `<p>${part}</p>${inside}`, "list below": `<h4>${part}</h4><ul>${inside}</ul>`,
      "list inside": `<li><span>${part}</span><ul>${inside}</ul></li>`, section: `<div><div class="head">${part}</div>${inside}</div>` }[style] + alone;
  }).join("");
  return { html: /list$|inside$/.test(style) ? `<ul>${wrap(link("Home"))}${parts}</ul>` : link("Home") + parts, truth };
}

test("no part of a menu is taken for complete when an entry of it was not seen", async () => {
  let seed = 7;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
  const page = await browser.newPage();
  await page.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: "<body></body>" }));
  await page.goto("https://app.example.com/home");
  let complete = 0;
  for (let n = 0; n < 1500; n += 1) {
    const { html, truth } = randomMenu(random);
    await page.evaluate((nav) => { document.body.innerHTML = `<nav>${nav}</nav><h1>Home</h1>`; }, html);
    const { links, partGroups } = await page.evaluate(extractPage, { settleMs: 0, patienceMs: 0 });
    const placed = links.filter((l) => l.group && !l.href.endsWith("/new"));
    for (const name of new Set(placed.map((l) => l.group))) {
      const found = placed.filter((l) => l.group === name);
      // These are the parts that could be suggested, if the scan sees no use of their entries.
      if (found.length < 2 || partGroups.includes(name) || !readsLikeAFeature(name)) continue;
      assert.ok(truth[name], `"${name}" is no part of this menu: ${html}`);
      assert.deepEqual(truth[name].filter((entry) => !found.some((l) => l.href.endsWith(`/${entry}`))), [], `${name} has more entries: ${html}`);
      complete += 1;
    }
  }
  // The rule must not pass by never being sure.
  assert.ok(complete > 700, `only ${complete} parts were taken for complete`);
});
