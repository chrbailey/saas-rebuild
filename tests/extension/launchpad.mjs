// A made-up SAP Fiori launchpad for the tests. The markup follows what the
// open-source OpenUI5 1.120 controls draw (sap.m.GenericTile, sap.m.Table,
// sap.ui.table.Table, sap.f.ShellBar), cut down to what a reader can see.
// It is no copy of a real launchpad, and nothing here comes from a customer.

export const PATH = "/sap/bc/ui2/flp";
export const HOME = `${PATH}?sap-client=100&sap-language=EN#Shell-home`;

const GO = `To start, set the relevant filters and choose "Go".`;
const NONE = "No data found. Try adjusting the filter or search criteria.";
const HEADS = ["Document", "Partner", "Created On", "Status"];

const cells = ({ id, day }) => [id, `Zanzibar ${id}`, day, "Released"];

/** sap.m.Table: only the rows drawn so far count in aria-rowcount, header included. */
function list({ rows, title, total, none }) {
  const edge = (kind) => `<td role="presentation" class="sapMListTbl${kind}Cell"></td>`;
  const body = rows.length
    ? rows.map((row, i) => `<tr role="row" aria-rowindex="${i + 2}" class="sapMLIB sapMListTblRow">${edge("Highlight")}${cells(row).map((c, n) => `<td role="gridcell" aria-colindex="${n + 1}" class="sapMListTblCell">${n ? `<span class="sapMText">${c}</span>` : `<a href="${row.href}" class="sapMLnk">${c}</a>`}</td>`).join("")}${edge("Navigated")}</tr>`).join("")
    : `<tr class="sapMLIB sapMListTblRow">${edge("Highlight")}<td colspan="${HEADS.length}" class="sapMListTblCell sapMListTblCellNoData">${none}</td>${edge("Navigated")}</tr>`;
  return `<div class="sapMList sapMListTblCnt"><div role="toolbar" class="sapMTB sapMListHdr"><h2 class="sapMTitle"><span>${title}</span></h2><button class="sapMBtn"><bdi>Create</bdi></button><button class="sapMBtn" aria-label="Settings" title="Settings"></button></div>
    <table role="grid" class="sapMListTbl" aria-rowcount="${rows.length + 1}" aria-colcount="${HEADS.length}"><thead><tr role="row" aria-rowindex="1"><th role="presentation" class="sapMListTblHighlightCol"></th>${HEADS.map((h, n) => `<th role="columnheader" aria-colindex="${n + 1}"><div class="sapMColumnHeader"><span class="sapMText">${h}</span></div></th>`).join("")}<th role="presentation" class="sapMListTblNavigatedCol"></th></tr></thead><tbody>${body}</tbody></table>
    ${total > rows.length ? `<div class="sapMGrowingList"><div role="button" tabindex="0" class="sapMLIB sapMCLI"><div class="sapMGrowingListTrigger"><div class="sapMGrowingListTriggerText"><span>More</span></div><div class="sapMGrowingListDescription">[ ${rows.length} / ${total} ]</div></div></div></div>` : ""}</div>`;
}

/** sap.ui.table.Table: a grid of its own, with the checkbox column outside the rows. */
function grid({ rows, title, total }) {
  return `<div class="sapUiTable"><div class="sapUiTableExt"><div role="toolbar" class="sapMTB"><h2 class="sapMTitle"><span>${title}</span></h2></div></div><div class="sapUiTableCnt"><div role="grid" aria-rowcount="${total + 1}" aria-colcount="5">
    <div role="row" aria-hidden="true"><div role="columnheader"><div role="checkbox" aria-label="Selection column"></div></div></div>
    <table role="presentation"><tbody><tr role="row" aria-rowindex="1">${HEADS.map((h, n) => `<td role="columnheader" aria-colindex="${n + 2}"><span class="sapMLabel"><bdi>${h}</bdi></span></td>`).join("")}</tr></tbody></table>
    <table role="presentation"><tbody>${rows.map((row, i) => `<tr role="row" aria-rowindex="${i + 2}">${cells(row).map((c, n) => `<td role="gridcell" aria-colindex="${n + 2}"><span>${c}</span></td>`).join("")}</tr>`).join("")}</tbody></table></div></div></div>`;
}

const bar = `<div class="sapFDynamicPageHeader"><div class="sapMSF"><form><input type="search" placeholder="Search"></form></div><span class="sapMLabel">Company Code</span><input type="text" class="sapMInputBaseInner" aria-label="Company Code"><button class="sapMBtn"><bdi>Go</bdi></button><button class="sapMBtn"><bdi>Adapt Filters</bdi></button></div>`;
const layout = `<button class="sapMBtn" aria-label="Collapse Header"></button><button class="sapMBtn" aria-label="Pin Header"></button>`;

const day = (n) => new Date(Date.now() - n * 864e5).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

/** What an app shows. `newest` counts in days, `first: "old"` puts the oldest on top, `bar` adds the filter bar. */
function draw(id, [name, , app]) {
  if (app.body) return app.body;
  if (app.form) return `<div class="sapUiForm"><span class="sapMLabel">Posting Date</span><input type="text"><span class="sapMLabel">Header Text</span><input type="text"></div>`;
  const total = app.count || 0;
  const rows = Array.from({ length: Math.min(app.shown || 20, total) }, (_, i) => {
    const at = app.first === "old" ? total - 1 - i : i;
    return { id: 4500000000 + at, day: day(app.newest + at * (app.step || 1)), href: `#${id}&/Header('${4500000000 + at}')` };
  });
  const title = name.replace(/^\w+ /, "") + (total ? ` (${total.toLocaleString("en-US")})` : "");
  return (app.bar ? bar : "") + (app.grid ? grid : list)({ rows, title, total, none: app.none || NONE });
}

const shell = (title, back) => `<div role="banner" class="sapFShellBar">${back ? `<button class="sapMBtn" aria-label="Back"></button>` : ""}<h1 class="sapMTitle">${title}</h1><button class="sapMBtn" aria-label="Notifications" aria-haspopup="true"></button></div>`;

/** sap.m.GenericTile with an address. Its label says everything on the tile, and then what it is. */
function tile(href, [name, , { count, button }]) {
  const inner = `<div class="sapMGTHdrContent"><div class="sapMGTHdrTxt"><span class="sapMText">${name}</span></div><div class="sapMGTSubHdrTxt"><span>SAP</span></div></div><div class="sapMGTContent">${count ? `<span>${count}</span>` : ""}<div>open</div></div>`;
  const said = `aria-label="${[name, "SAP", ...(count ? [count, "Neutral"] : []), "open", "Navigation Tile"].join("\n")}" class="sapMGT OneByOne" style="display:inline-block;width:11rem"`;
  return button ? `<div role="button" tabindex="0" ${said}>${inner}</div>` : `<a href="${href}" role="link" ${said}>${inner}</a>`;
}

/**
 * The page behind the one address. `apps` maps "Object-action" to [name, group, what it shows].
 * With `spaces`, the home page has a tab for each group, and the address changes with the tab.
 * `slow` is how long the frame takes to appear, in milliseconds.
 */
export function launchpad(apps, { spaces = false, slow = 0 } = {}) {
  const address = (key) => `#${apps[key][2].address || key}`;
  const group = (g) => `<div class="sapMVBox"><div class="sapMFlexItem"><h2 class="sapMTitle"><span>${g}</span></h2></div><div class="sapMFlexItem"><div class="sapMHBox">${Object.keys(apps).filter((key) => apps[key][1] === g).map((key) => `<div class="sapMFlexItem" style="display:inline-block">${tile(address(key), apps[key])}</div>`).join("")}</div></div></div>`;
  const groups = [...new Set(Object.values(apps).map(([, g]) => g))];
  const tabs = (now) => `<div role="navigation" class="sapMITH"><div role="tablist">${groups.map((g) => `<div role="tab" aria-selected="${g === now}" class="sapMITBFilter"><span>${g}</span></div>`).join("")}<div role="tab" aria-haspopup="menu" class="sapMITHOverflow" style="display:none">More</div></div></div>`;
  const home = spaces ? Object.fromEntries(groups.map((g) => [g, shell("Home") + tabs(g) + group(g)])) : { "": shell("Home") + groups.map(group).join("") };
  const screens = Object.fromEntries(Object.entries(apps).map(([key, app]) => [address(key).slice(1).split("&")[0], shell(app[0], true) + layout + draw(key, app)]));
  return { [PATH]: `<div class="sapUiBody" data-sap-ui-area="sap"></div><script id="sap-ui-bootstrap">
    const home=${JSON.stringify(home)}, screens=${JSON.stringify(screens)}, area=document.querySelector(".sapUiBody");
    function show(){
      const id=location.hash.slice(1).split("&")[0], app=screens[id];
      if(!app){
        const open=new URLSearchParams(location.hash.split("?")[1]).get("spaceId");
        if(!id) history.replaceState(null,"","#Shell-home");
        area.innerHTML=home[open]||Object.values(home)[0];
        for(const tab of area.querySelectorAll("[role=tab]:not([aria-haspopup])")) tab.onclick=()=>{ location.hash="#Launchpad-openFLPPage?pageId="+tab.textContent+"&spaceId="+tab.textContent; };
      } else {
        // Many apps write their own state into the address as soon as they are open.
        if(!location.hash.includes("&/")) history.replaceState(null,"","#"+location.hash.slice(1)+"&/?sap-iapp-state=TAS"+Math.random().toString(36).slice(2,12).toUpperCase());
        area.innerHTML=app;
      }
      area.firstElementChild.setAttribute("data-sap-ui","__bar0");
    }
    addEventListener("hashchange",show); setTimeout(show,${slow});
  </script>`.replace(/<\/(h2|h1|span|div|td|tr|table|button|a|form)>(?=[^]*<\/script>)/g, "<\\/$1>") };
}
export { GO, NONE, day };
