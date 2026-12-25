// The only words the recorder may store. A label is rebuilt from this list, so
// a customer name on a button cannot reach storage: it has no entry here.
// Leave out words that are mostly people's names (grant, mark is kept for
// "mark as paid", chase, grace, rich, art).

const WORDS = `
a about abandoned above accept access account accounting accrual action active activity actual ad add additional address adjust adjustment admin
administration administrator admins advanced affiliate after agenda agent agreement ai alert alias all allocate allocation allow amortization amount analysis analytics
analyze and announcement annual answer any api app appearance applicant application apply appointment approval approve approver apps archive area as assembly
assess assessment asset assign assignee assignment at attach attachment attendance attribute attribution audience audit authentication
authorization auto automated automatic automation availability available average away back backlog backup badge balance bank banking banner bar barcode
base basic batch before benefit bid bill billing bin blank block blog board bom bonus book booking bot bottom box branch brand branding browse
budget bug build builder building bulk bundle business button buy by calculate calculator calendar call campaign cancel cancelled canned capacity card cart
cart case cash catalog category center certificate change channel charge chart chat check checkout checklist class classic classification clear
client clone close closed cloud code collaborate collapse collection column comment commission common communication community company compare comparison compensation
competitor complete completed compliance compose condition configuration configure confirm connect connected connection connector consent consolidate console
contact content continue contract contractor control conversation conversion convert cookie copy cost count country coupon course cover create created
credential credit criteria crm cross currency current custom customer customization customize cycle daily dashboard data database date day deal
deactivate debit decline default definition delegate delete deleted deliver delivery demand demo department deploy deployment deposit depreciation description design desk
detail details developer device diagram dial digest digital direct directory disable disconnect discount discover discovery discussion dismiss dispatch display
dispute distribution division do document documentation domain done down download draft drive drop due duplicate duration duty dynamic earning
ecommerce edit editor education email embed employee empty enable end engagement enroll enrollment enterprise entity entries entry environment equipment
error escalation estimate evaluation event everyone everything exception exchange exclude execute execution exit expand expense experience experiment
expiration expire export extension external failed family faq favorite feature feed feedback field file filing fill filter final finance financial find
finish first fiscal fixed flag fleet floor flow folder follow for forecast forgot form format forum forward free frequency from fulfil fulfill
fulfillment full function fund funnel gallery gateway general generate get getting global go goal goods google grade graph grid group growth guest guide
handover help hidden hide hierarchy high hire hiring history hold holiday home hour household hub id identity image import in inactive inbound inbox
incentive incident include income incoming index individual info information inspection install installed instance insurance integration intelligence interaction interest
internal interview inventory invite invitation invoice invoicing issue item job join journal journey kanban key keyword kit knowledge label labor landing language last late
launch layout lead learn learning lease leave ledger legal letter level library license life like limit line link list live loan local location lock log
login logo lookup lot loyalty machine mail mailbox mailing main maintenance make manage management manager manual manufacturing map mapping margin mark
marketing marketplace master match matching material matrix matter me meeting member membership memo menu merge message messaging metadata method metric mileage milestone
minute mobile mode model modify module money monitor month monthly more move multi my name navigation needed net network new newest next no
none normal not note notice notification now number numbering object objective of off offer office offline ok old on onboarding one online only
open opening operation opportunity optimization option optional or order organization organize origin other out outbound outcome outgoing outlook overdue overtime
overview owner ownership pack package packing page paid panel parent part participant partner password past paste patient pause pay payable payee
payment payout payroll pdf pending people per percent performance period permission permit personal phone photo pick picking picklist pin pipeline
place plan planner planning play playbook plugin point policy poll pool popup portal portfolio position post posting power practice predict preference
prepare present presentation preview previous price pricing primary print printing priority privacy private process processing procurement product production
profile profit program progress project promotion property proposal prospect provider province publish published purchase purchasing push put quality quantity query
question queue quick quota quote quotation range rate rating reassign rebate receipt receivable receive receiving recent recipient reconcile reconciliation
record recording recover recruiting recruitment recurring redo refer referral refresh refund region register registration reimbursement reject
relationship release reload reminder remote remove rename renew renewal rent rental reopen reorder repair repeat replace replenishment reply report
reporting repository request require requirement requisition resend reservation reserve reset resolution resolve resource response restore restriction result resume retail retention
retry return revenue reverse review revision reward ride risk role roll room root route routing row rule run runs safety salary sale sales
sample sandbox satisfaction save saved scan scanner schedule scheduled scheduler scope score scorecard scoring screen script search season section secure
security segment segmentation select self sell send sender sent sequence serial service session set setting settlement setup share shared shift ship
shipment shipping shop short show showroom sign signature signup simple single site size skill skip sla smart sms snapshot snippet social software
solution sort source space spam spend split spreadsheet sprint sso staff stage standard start state statement static statistic status step stock stop storage
store story strategy stream street structure studio subject submission submit submitted subscribe subscriber subscription subsidiary suite summary
supplier supply support survey suspend switch sync system tab table tag talent target task tax taxonomy team technician template tenant term
territory test text theme threshold ticket time timeline timesheet title to today toggle token tool top topic total tour track tracker tracking trade
traffic training transaction transfer transition translation transport trash travel trend trial trigger trip troubleshoot turn two type unarchive unassign unassigned
under undo unit unlink unlock unpaid unpublish unread unsubscribe up update upgrade upload upsell url usage use user utility utilization validate
validation value variable variance vehicle vendor verify version video view visibility visible visit visitor void volume wage waitlist wallet warehouse
warranty waste web webhook webinar website week weekly weight welcome widget win with withdraw work worker workflow workforce workload workorder
workplace worksheet workspace write writeoff year yearly yes your zone
the an our its is are be do this that these those between into over per via vs plus pro hub lite central
acknowledge rotate opt sent paid electronic digital mobile online remote global local internal external corporate regional monthly weekly daily annual quarterly yearly
abstract ads amazon asn autopay autoresponder battlecard blast bol candidate canvas carrier carton certification chargeback chatbot claim coaching cohort
consolidation deferral ebay edi eligibility elimination encounter epic esignature facebook freight fx gong gradebook gst hedging here insight instagram intercompany ivr kb
kitting leaderboard learner lesson linkedin lockbox macro mql newsletter okta omnichannel pallet paypal perk prepaid prescription putaway questionnaire quiz quizzes recipe
recruit redline retro rota roster seat server softphone sql subledger teammate telephony tender tiktok transcript treasury twitter vendbill vendpymt voicemail wave woocommerce youtube zap
custinvc customisation donation localization salesord
accountant accounts admin apps backorder cadence chatflow checkin clause clinic closeout component cpq creative ctas custodian deals dialer dunning eform
emailing endpoint escrow esign estimating feeds fieldset fixture formula fte gantt gl helpdesk hr hris iam import iot itinerary kpi lightning
listing livechat mailchimp mrp nps nurture objects odata okr onsite ons ooo pager parking payer payslip permissions personas pos preferences pto
punch qa quotes r o rfi rfp rfq rma roadmap roadmaps saml scim sdr seo sku slack sow sprint stocktake stripe subcontractor submittal takeoff
timecard timecards timer tms tooltip triage txn uom utm vat voucher vpn whiteboard whatsapp wiki wip wms workbench zapier
todo todos dos ups capture snooze
movement output reprocess analyzer coverage maintain turnover slow non predictive commitment overhead wbs sheet sheets
substitution incoterm incoterms aging outstanding declaration handling inquiry
sap fiori launchpad fiorilaunchpad flp bc ui ui2 ui5 ushell
salesforce hubspot netsuite quickbooks xero shopify zendesk jira asana notion airtable outlook teams zoom gmail microsoft office docusign dropbox
`;

const ACRONYMS = new Set("ai api bom cpq crm csv erp faq fte gl hr hris iam id iot kpi mrp nps okr pdf pos pto qa rfi rfp rfq rma saml scim sdr seo sku sla sms sow sso tms uom url utm vat vpn wip wms xls xlsx html ip usd eur gbp".split(" "));
const KNOWN = new Set([...WORDS.split(/\s+/).filter(Boolean), ...ACRONYMS]);
const SUFFIXES = [["ies", "y"], ["es", ""], ["s", ""], ["ing", ""], ["ing", "e"], ["ed", ""], ["ed", "e"]];

/** The listed form of a word, or null when the word is not on the list. */
export function knownWord(raw) {
  const word = String(raw).toLowerCase();
  if (KNOWN.has(word)) return word;
  for (const [suffix, base] of SUFFIXES) {
    if (word.length > suffix.length + 2 && word.endsWith(suffix) && KNOWN.has(word.slice(0, -suffix.length) + base)) return word;
  }
  return null;
}

// "G/L" is the general ledger, and "A/P" what a company has to pay. "Plant" and "Media" alone
// can be a customer, so they pass only within a term that SAP uses.
export const TERMS = /\b(G\/L|A\/[RP]|P&L|in-plant|plant maintenance|physical inventory|payment media|fields and logic|wbs elements?)(?![\p{L}])/giu;

const MAX_WORDS = 8;

/** Rebuild a button label from listed words; every other run becomes "…". */
export function safeLabel(text) {
  const out = [];
  let known = 0;
  const terms = new Set((String(text ?? "").match(TERMS) || []).flatMap((term) => [term, ...term.split(/[\s-]/)]).map((word) => word.toLowerCase()));
  for (const chunk of String(text ?? "").slice(0, 400).split(/\s+/)) {
    // Letters around punctuation stay one unit, so "jane.q@acme.test" is one
    // unknown word and never contributes a listed fragment.
    const bare = chunk.replace(/^[^\p{L}\p{N}$€£@#]+|[^\p{L}\p{N}]+$/gu, "");
    if (!bare) continue;
    const parts = terms.has(bare.toLowerCase()) ? [bare] : /^[A-Za-z]+(?:[/-][A-Za-z]+)*$/.test(bare) ? bare.split(/[/-]/) : [bare];
    for (const part of parts) {
      const word = knownWord(part) || (terms.has(part.toLowerCase()) && (/[/&]/.test(part) ? part.toUpperCase() : part.toLowerCase()));
      if (word) {
        known += 1;
        out.push(ACRONYMS.has(word) ? word.toUpperCase() : word);
      } else if (out.at(-1) !== "…") out.push("…");
      if (out.length >= MAX_WORDS) break;
    }
    if (out.length >= MAX_WORDS) break;
  }
  if (!known) return "";
  return out.join(" ").replace(/^\p{L}/u, (c) => c.toUpperCase());
}

function safeSegment(whole, i, all) {
  if (whole === "" || /^:(id|account|x)$/.test(whole)) return whole;
  const segment = whole.replace(/\.(php|aspx?|jspx?|do|html?|cfm|action|nl)$/, "");
  if (/^\d-\d{1,9}$/.test(segment)) return segment; // HubSpot object types
  // NetSuite's own page files. Elsewhere "jansen.nl" is a customer in the Netherlands.
  if (/^[a-z_]+\.nl$/.test(whole) && all?.[1] === "app") return whole;
  return segment.split(/[-_.]/).every((part) => part === "" || knownWord(part)) ? whole : ":x";
}

// Stands in for text that could be a name. The same text always gives the same
// code, so a screen can be recognised again without keeping its words.
const isCode = (text) => /^~[0-9a-f]{8}$/.test(text);
export function code(text) {
  if (isCode(text)) return text;
  let hash = 2166136261;
  for (const char of text) hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
  return "~" + (hash >>> 0).toString(16).padStart(8, "0");
}

/** "/@billing/reports" is "/reports" at another address of the app: ["/@billing", "/reports"]. */
export function splitHost(key) {
  const [, host = "", rest] = String(key).match(/^(\/@[^/?#]*)?([^]*)$/);
  return [host, rest];
}
const listedHost = (host) => host.slice(2).split(/[-.]/).every((part) => part && knownWord(part));

/** An address key from routeKey() with every unlisted word replaced by a code. */
export function maskKey(key) {
  const [host, rest] = splitHost(key);
  const [route, query = ""] = rest.split("?");
  const path = route.split("#").map((half) => half.split("/").map((s, i, all) => (safeSegment(s, i, all) === ":x" ? code(s) : s)).join("/")).join("#");
  const kept = query.split("&").filter(Boolean).map((pair) => {
    if (pair === ":id") return pair;
    const [name, value = ""] = pair.split("=");
    return `${name}=${/^\d{1,12}$/.test(value) || value.split(/[-_]/).every(knownWord) ? value : code(value)}`;
  });
  return (host && !listedHost(host) ? "/@" + code(host.slice(2)) : host) + path + (kept.length ? "?" + kept.join("&") : "");
}

/** Keep only listed words in an address key from routeKey(). */
export function safePath(key) {
  const [host, rest] = splitHost(key);
  const [route, query = ""] = rest.split("?");
  const path = route.split("#").map((half) => half.split("/").map(safeSegment).join("/")).join("#");
  const kept = query.split("&").filter((pair) => {
    if (pair === ":id" || /^rectype=\d{1,6}$/.test(pair)) return true;
    const [name, value] = pair.split("=");
    return Boolean(name && value && value.split(/[-_]/).every(knownWord));
  });
  return (host && !listedHost(host) ? "/@x" : host) + path + (kept.length ? "?" + kept.join("&") : "");
}
