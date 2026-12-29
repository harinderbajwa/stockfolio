// The guide for new members: every feature, one step at a time, on the real pages.
// A new feature for members needs a step here. Each text is short enough to read at a glance.

/**
 * @typedef {{ research_ai: boolean, compare: boolean, csv_import: boolean, price_levels: boolean, admin: boolean }} Offered what this member can use
 * @typedef {object} Step
 * @property {string} id
 * @property {string} chapter
 * @property {string} title
 * @property {string} text
 * @property {string} [act] what they can do right now, on the page
 * @property {string} [page] where it is
 * @property {string} [at] the part of the page to point at: CSS selectors, the first one on the page counts
 * @property {string} [open] a tab to open first, as a CSS selector
 * @property {string} [without] said when that part is not on the page
 * @property {string} [instead] what to point at then
 * @property {keyof Offered} [needs] left out unless this is on
 */

const STOCK = "This stock has nothing to show here. Another one may.";
const OWN = "This fills in once you add a stock here.";
const FIRST = "[data-guide=first]"; // the form of an empty portfolio

/** @type {(chapter: string, page: string, steps: Omit<Step, "chapter" | "page">[]) => Step[]} */
const on = (chapter, page, steps) => steps.map((s) => ({ ...s, chapter, page }));

/** @type {Step[]} */
export const STEPS = [
  { id: "hello", chapter: "Welcome", title: "Let’s set you up", text: "We go through every part together, on your own pages. Stop whenever you like and pick up where you left off." },

  ...on("Look up a stock", "/charts", [
    { id: "find", at: ".topline .combo", title: "Start with one stock", text: "Everything on this page is about the stock you pick here.", act: "Type a company you own or are curious about." },
    { id: "time", at: ".topline .holdpick", title: "Your time frame", text: "A day and ten years are different questions. The research and the picture follow your answer.", act: "Tap how long you plan to hold." },
    { id: "direction", at: ".pl-gist", title: "The short answer", text: "Where the price has been heading, in a word. It describes the stock. The decision stays yours." },
    { id: "picture", at: ".pl-pic", title: "How far it may move", text: "The past on the left. On the right, the likely high and low for your time frame.", act: "Tap the chance to see how we tested it." },
    { id: "points", at: ".pl-tiles", title: "The reasons", text: "One tile for each reason behind the answer. No jargon needed.", act: "Tap a tile to see its numbers and how we tested it." },
    { id: "moved", at: ".pl-moved", title: "Why did it move?", text: "Good news on one side, bad news on the other, and how much came with the market or its industry.", act: "Tap the line, then a headline.", without: STOCK },
    { id: "lose", at: ".pl-lose", title: "What could I lose?", text: "What a bad stretch, and its worst fall so far, would do to an amount you type.", act: "Type an amount you have in mind.", without: STOCK },
    { id: "record", at: ".pl-saved", title: "What we said before", text: "We save our research with a date and never change it, so you can check us later.", act: "Tap the date to open an older record.", without: "Our first saved record for this stock is still to come." },
    { id: "askai", needs: "research_ai", at: ".pl-ask", title: "Ask about the research", text: "Get an answer in plain words, with its sources. It knows the research and nothing about you.", without: STOCK },
    { id: "conflict", at: ".pl-conflict", title: "Where the evidence disagrees", text: "Good news and bad news often come together. We show both sides.", without: STOCK },
    { id: "similar", at: ".pl-past-cases", title: "Similar past situations", text: "Companies that once looked like this one, and what came next. It is history, not a forecast.", without: STOCK },
  ]),

  ...on("Write your plan", "/charts", [
    { id: "journal", at: ".pl-plan", title: "Why do you want it?", text: "Five short questions, with common answers to tap. On a bad day, this is what you will want to read.", act: "Answer the first one now." },
    { id: "watch", at: ".pl-watch, .pl-plan", title: "What would change your mind?", text: "Pick a price, a date or a company event, or several at once. We check every day, so you don’t have to.", act: "Question 3 asks for it. Choose one thing." },
    { id: "drag", at: ".pl-pic", title: "Or drag a line", text: "Set a price to watch right on the picture. You hear from us when the price gets there.", act: "Drag the line up or down." },
    { id: "decide", at: ".pl-plan", title: "Keep a record", text: "Your reasons and decisions are saved with the day and the price. Only you can see them." },
  ]),

  ...on("Dig deeper", "/charts", [
    { id: "chart", open: "#sf-tab-chart", at: ".chartarea", title: "The full chart", text: "Every price, with the points where you bought and sold.", act: "Change the period above the chart." },
    { id: "tools", open: "#sf-tab-chart", at: "[data-el=tools]", title: "Make it yours", text: "Customize adds lines and indicators, and changes the style. The plain chart works fine too." },
    { id: "compare", needs: "compare", open: "#sf-tab-chart", at: "[data-el=tools]", title: "Compare two stocks", text: "Put a second stock on the same chart to see which did better. It is under Customize." },
    { id: "import", needs: "csv_import", open: "#sf-tab-chart", at: "[data-el=tools]", title: "Your own price file", text: "Chart something we don’t have by importing a file of prices. It is under Customize." },
    { id: "means", open: "#sf-tab-means", at: "#sf-panel-means", title: "Every reason", text: "All the points we looked at, each with its source.", without: STOCK },
    { id: "company", open: "#sf-tab-company", at: "#sf-panel-company", title: "The company behind it", text: "A grade from A to E, next to similar companies. And whether its own managers bought shares.", without: "Funds and crypto have no company grade." },
    { id: "bumpy", open: "#sf-tab-bumpy", at: "#sf-panel-bumpy", title: "How bumpy is the ride?", text: "How much this stock swings, so a normal bad week doesn’t surprise you.", without: STOCK },
    { id: "coming", open: "#sf-tab-coming", at: "#sf-panel-coming", title: "What is coming up", text: "The next events that could move the price, and how far they usually do.", without: STOCK },
    { id: "health", open: "#sf-tab-health", at: "#sf-panel-health", title: "Chart health", text: "What the price pattern shows, explained line by line." },
    { id: "numbers", open: "#sf-tab-numbers", at: "#sf-panel-numbers", title: "Past and numbers", text: "How it did over each period, and the key figures in one place." },
    { id: "yours", open: "#sf-tab-yours", at: "#sf-panel-yours", title: "Your side of it", text: "Say whether you own it, and find your own trades in this stock." },
    { id: "lines", needs: "price_levels", open: "#sf-tab-yours", at: "[data-el=draw]", title: "Your price lines", text: "Mark any price that matters to you. The line stays on your chart." },
    { id: "star", at: "[data-el=star]", title: "Save it for later", text: "The star puts a stock on a watchlist.", act: "Tap the star if you want to follow this one." },
    { id: "lists", at: ".mylists", title: "Your lists", text: "Everything you own and everything you follow, one tap away on this page." },
    { id: "markets", at: "[data-part=\"Markets today\"]", title: "Markets today", text: "How the market and each industry moved, and why. And whether most stocks rose with it, or just a few.", act: "Tap any of them for the reason." },
  ]),

  ...on("See all you own", "/portfolio", [
    { id: "add", open: "#tab-all", at: "[data-guide=own]", title: "Add what you own", text: "Type in a stock, its shares and what you paid. Many stocks at Robinhood? We bring those in later.", act: "Add your first stock now." },
    { id: "worth", at: "[aria-label=\"Your plans\"]", title: "Your day in one look", text: "What it is all worth, and which of your plans need a look today.", without: OWN, instead: FIRST },
    { id: "ask", at: "[aria-label=\"Ask about your portfolio\"]", title: "Just ask", text: "Ask in your own words, such as how much is in chip stocks. Answers come from your own records.", act: "Tap one of the examples.", without: OWN, instead: FIRST },
    { id: "since", open: "#tab-since", at: "#panel-since", title: "What changed", text: "Only what is new since your last visit. No need to go through every stock.", without: OWN, instead: FIRST },
    { id: "plans", open: "#tab-plans", at: "#panel-plans", title: "All your plans", text: "The ones that need a look come first. We also show when several stocks lean on the same reason.", without: OWN, instead: FIRST },
    { id: "decided", open: "#tab-decided", at: "#panel-decided", title: "Right or just lucky?", text: "Look back at each decision and what came of it. Past trades can be replayed too.", without: OWN, instead: FIRST },
    { id: "map", open: "#tab-map", at: "#panel-map", title: "Where your money really is", text: "What you own through your funds, and which stocks move together.", without: OWN, instead: FIRST },
    { id: "all", open: "#tab-all", at: "#panel-all", title: "Every stock you own", text: "Worth, gain and direction for each one, in the order you like.", without: OWN, instead: FIRST },
    { id: "paid", open: "#tab-paid", at: "#panel-paid", title: "What your stocks pay you", text: "Who pays you most, what another number of shares would pay, and what comes next.", without: OWN, instead: FIRST },
    { id: "losses", open: "#tab-loss", at: "#panel-loss", title: "Stocks below what you paid", text: "Pick a question, and the biggest box answers it. Tap a stock to see what waiting, adding or selling does.", without: OWN, instead: FIRST },
    { id: "taxes", open: "#tab-tax", at: "#panel-tax", title: "What a sale does to your tax", text: "An estimate if you sold today, and two dates that change it: the one-year mark and the 30-day rule.", without: OWN, instead: FIRST },
    { id: "rough", open: "#tab-rough", at: "#panel-rough", title: "How rough could it get?", text: "What a market fall could cost you in dollars. Better to know before it happens.", without: OWN, instead: FIRST },
    { id: "did", open: "#tab-did", at: "#panel-did", title: "How did I do?", text: "Your trades against simply holding the S&P 500, and the habits that cost you.", without: OWN, instead: FIRST },
  ]),

  ...on("Find stocks", "/find", [
    { id: "ask6", at: "[data-guide=ask]", title: "No stock in mind yet?", text: "No stock has it all. Pick what you want most, and see what it costs you.", act: "Tap one." },
    { id: "found", at: "[data-guide=found]", title: "Your list", text: "Every stock with its catch. Take out the catches you can’t live with, and tap a stock to open it." },
  ]),

  ...on("Find dividends", "/find/dividends", [
    { id: "signs", at: "[data-guide=signs]", title: "Get paid by your stocks", text: "What an amount would pay you in a year, and how often dividends like that were cut.", act: "Tap a box to see its stocks." },
    { id: "payers", at: "[data-guide=payers]", title: "Who pays, and how safely", text: "Every stock with its yearly payment and warning signs. Tap one to see what similar companies pay." },
  ]),

  ...on("Check a tip", "/tip", [
    { id: "tip", at: "[data-guide=tip]", title: "Heard about a stock?", text: "Enter it here, with the price they promised if there was one. We show what the tip left out.", act: "Type a stock somebody told you about." },
    { id: "leftout", at: "[data-guide=leftout]", title: "What they left out", text: "How often such a price was reached, what already happened, and how easily the price can be moved.", without: "This fills in once you check a stock.", instead: "[data-guide=tip]" },
  ]),

  ...on("Test a rule", "/tip/rule", [
    { id: "rule", at: "[data-guide=rule]", title: "Have a rule of your own?", text: "Such as a sale after every 10% fall. See what it did with a stock, next to simply holding it.", act: "Pick a stock and change one answer." },
    { id: "ruled", at: "[data-guide=ruled]", title: "Luck, or a good rule?", text: "The same rule on thousands of companies, also those that vanished. One stock alone proves little." },
  ]),

  ...on("Know what is coming", "/events", [
    { id: "events", at: "[data-guide=events]", title: "What is on the calendar", text: "Reports from your companies and the big economic days, with what each did to the direction." },
    { id: "dates", at: "[data-guide=dates]", title: "Pick your days", text: "Look at this week, a month ahead, or back at what has already happened.", act: "Tap another period." },
  ]),

  ...on("Check our work", "/scorecard", [
    { id: "score", at: "[data-part=\"Live score\"]", title: "How often we are right", text: "Every week we save our price ranges, then publish how many held. Misses included." },
    { id: "lookup", at: "#stock", title: "Check a single stock", text: "See each range we gave for it, and where the price ended up." },
  ]),

  ...on("Let it work for you", "/account", [
    { id: "broker", at: "#robinhood", title: "Bring in your Robinhood stocks", text: "Upload your report and your stocks and trades fill in. We cannot trade for you.", without: "Bringing in stocks from a broker is not available yet." },
    { id: "morning", at: "#changes", title: "Morning email", text: "One email, only on days when something important changed in your stocks.", act: "Turn it on, and you can stop checking." },
    { id: "weekly", at: "#weekly", title: "Saturday summary", text: "Your week in one email: what changed and what is coming up." },
    { id: "alerts", at: "#alerts", title: "Your alerts", text: "Older alerts are listed here. New ones come from your plan for each stock." },
    { id: "data", at: "#data", title: "Your data is yours", text: "We never sell it. Download all of it, or delete your account, right here." },
    { id: "details", at: "[data-part=\"Your details\"]", title: "Your details", text: "Change your name or password." },
    { id: "colors", at: ".themes", title: "Pick your colors", text: "Light, dark, or colors that are easier to tell apart with color blindness.", act: "Tap Colors to try a few." },
  ]),

  ...on("Run the site", "/admin", [
    { id: "admin", needs: "admin", at: "main", title: "Your admin area", text: "Members, feature switches, emails and the daily record. Members don’t see this page." },
  ]),

  { id: "done", chapter: "All set", page: "/charts", title: "You have seen it all", text: "Write a plan for each stock you own, and let us watch them. Open this guide again from the menu anytime." },
];

/** The steps for one member: what is switched off, or not theirs, is left out. @param {Offered} offered */
export const stepsFor = (offered) => STEPS.filter((s) => !s.needs || offered[s.needs]);

/**
 * Where a member is, kept with their account as "at:find", "later:find" or "done".
 * Nothing kept means they have never seen the guide, so it opens by itself.
 * @param {unknown} kept
 * @param {Step[]} steps
 */
export function whereTo(kept, steps) {
  const [how, id] = typeof kept === "string" ? kept.split(":") : [""];
  if (how === "done") return { open: false, done: true, at: 0 };
  // A step that is gone since then starts over.
  return { open: how !== "later", done: false, at: Math.max(0, steps.findIndex((s) => s.id === id)) };
}

/** The chapters in order, each with the number of its first step. @param {Step[]} steps */
export const chaptersOf = (steps) => steps.flatMap((s, i) => (s.chapter === steps[i - 1]?.chapter ? [] : [{ name: s.chapter, from: i, to: steps.findLastIndex((x) => x.chapter === s.chapter) }]));
