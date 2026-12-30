# budget-visualizer

A personal finance database with a face: years of bank transactions, the monthly budget, accounts and debts, all in one place. It shows what's left over each month, where it goes, how the balance moves through the month, which charges repeat, and where a plan leads.

![Months: what came in, what went out each day, and every line against its plan](docs/screenshots/months.png)

## A personal tool

I built this for my own household and I'm sharing it as it is. Take what's useful; there's no support, and it changes whenever my own needs do. It fits how we live more than how you might:

- Bank imports are made for BECU, though most banks' CSV exports work too.
- Receipts and paystubs are read the way Washington State taxes them.
- The place is assumed to be a small farm with two houses, named Big house and Little house in the code.

The import code is the part most likely to be useful elsewhere: Venmo, PayPal, Costco, Amazon, eBay, Fidelity, Betterment, HSA histories and paystubs, all in `server/transactions/`.

Nothing here is financial advice.

## Setup

Requires [Bun](https://bun.sh/), and `pdftotext` (from poppler) to read PDFs: paystubs, PayPal statements and Costco receipts. Without it, PDFs are skipped.

```sh
bun install
bun start        # http://localhost:8034
bun run dev      # rebuilds and reloads while you work
```

It starts empty. To look around first, make up a household: the example budget and thirty months of invented transactions, kept in `data/example/`, apart from yours.

```sh
bun scripts/seedExample.js
bun start --database data/example/budget.json --transactions data/example/transactions
```

### Who can see it

There is no login. It listens on this machine only (`127.0.0.1`). `bun start --host 0.0.0.0` opens it to your network, a phone say, and then anyone on that network can read and change everything in it. Don't put it on the internet.

### Keeping your own data out of the code

`bun run leaks` compares every file in the project with your database and fails on names, places, account and order numbers, amounts and notes that match. Read what it finds; `bun run leaks --accept` passes the rest from then on (brands, ordinary words), in a list kept in `data/`. To run it before each commit: `git config core.hooksPath .githooks`. It doesn't read pictures or commit messages.

## What it looks like

Every number here is invented, from `scripts/seedExample.js`.

**Budget**: the plan beside what really happened.

![Budget](docs/screenshots/budget.png)

**Recurring**: everything that keeps paying or charging, found from the transactions.

![Recurring](docs/screenshots/recurring.png)

**Review**: charges that might be mistakes.

![Review](docs/screenshots/review.png)

**Plan ahead**: when the debts end, and what each step buys.

![Plan ahead](docs/screenshots/plan.png)

## Year

Year (`#/year`) is a year in review: the last 12 months, or any calendar year. What came in and went out against the year before, what was kept, month by month, every category with its share (pick one for its months and places), the categories that moved most, the 20 places that took the most, the biggest charges with one-time projects apart, where money came from, the people it went to, and the events in the span.

## The database

Everything lives in `data/budget.json`, which is gitignored; so is `data/transactions/`. Keep it that way: they hold your real accounts. Use `--database <file>` to open another one. A missing file starts an empty database.

It holds these collections:

- **income**: a name, a monthly amount and when it lands (`1st`, `15th`, `Last`).
- **lines**: the budget's outgoing lines, each in a `group` (Bills, Regular Costs, ...), with a monthly `amount`. `when` takes a day, a date (`Oct 12`, `End of Year`) or months (`Last (Every 6m Dec/May)`). `charge` and `chargeEvery` hold the real charge behind a monthly figure (900 every 6 months), plus `autopay` and a `note`. Seasonal amounts written like `(650-800 w) (240 s)` in `when` or `note` are picked up too.
- **accounts**: `balance`, `rate` (interest or expected yearly return), monthly `contribution`, employer `match`, `asOf`.
- **debts**: `balance`, `rate`, monthly `payment`, the `escrow` riding in it (taxes and insurance, which never reduce the balance), and `asOf`, the month the balance is from (`2026-10`), which is run forward to today.
- **rules**: `keywords` and the budget `line` they sort into. A keyword matches at the start of a word, and the first matching rule wins. Amazon items are sorted by these.
- **transactions**, **amazon** and **investments**: everything imported, kept by ids made from what each one is.

Each plan collection has REST routes at `/api/<collection>`. `GET /api/budget` returns the summary the pages draw.

`bun scripts/seedFromMarkdown.js <budget.md>` copies a markdown budget (tables under Income, Bills, Regular Costs, Debts, Accounts and Rules headings; `data/budget.example.md` shows the shape) into an empty database once.

## Importing bank and Amazon exports

Drop CSV files into `data/transactions/`. The next page load imports any file that's new or changed:

- **Bank exports**: BECU's Money Manager export (Online Banking → Money Manager → Transactions → Export CSV) covers every account and years of history. Its Account Activity CSV and most banks' exports work too, since the columns are found by name: a date, a description, and an amount (or debit and credit columns, or a Debit/Credit type). Without an account column, the file name minus any date on the end names the account (`checking-2026-11.csv` → `checking`). Pending lines wait until they post, and an overlapping or repeated download never adds anything twice.
- **Betterment activity** (a 401(k)'s activity CSV): contributions, dividends and fees, with the trades that invest them counted once and shown as the dollars put into each fund.
- **Fidelity NetBenefits plan history** (a 401(k)'s Transaction History download): kept apart from spending in its own `investments` collection. The Retirement card shows what you and your employer put in (and how much was Roth), dividends, fees, contributions by year, the shares held in each fund, the recent monthly pace, and when contributions stopped. The history has no prices, so today's value comes from the 401k account's balance.
- **HSA history** (exports saved as an HTML table, like an `.xls` "spreadsheet" that's really a web page, are read too): contributions from you and your employer, interest, card spending on care, and the cash balance after each line. The Health savings card shows the balance now, what went in and out, and contributions by year.
- **Amazon order history** (`Retail.OrderHistory.*.csv` from Amazon's Request Your Data): item by item, cancelled orders left out.

The **Repeating charges** card finds payees that come back on a rhythm (weekly up to yearly), with their usual amount and next due date. Each is matched to a budget line by name or a common alias (an energy company to Power), and flagged when it isn't in the budget. Charges that stopped more than a year ago are hidden. The **Amazon** card shows monthly order totals against the Shopping line, a 3-month average sorted into budget lines by the rules, the top unsorted items (to suggest the next rule), and the latest month's biggest items.

**Venmo statements** (the monthly CSVs Venmo emails) name the person and note behind each "Transfer to Venmo" on the bank. A payment made from a bank renames that bank line; money people sent you, payments made from the Venmo balance, and the balance sent on to a bank join the ledger as a "Venmo" account. Zelle or Venmo between the household's own accounts (both sides imported, within three days, Venmo's instant-transfer fee allowed) counts as a transfer, not spending.

## Categories

The bank's ninety-odd categories fold into fewer (about 25 for spending): Fast Food, Restaurants and Coffee Shops into Eating out, Power, Internet and Mobile Phone into Utilities, and so on, with the bank's own kept on each transaction so budget lines, bills and the HSA finder still match on it.

A transaction can be marked a one-time project on its relabel form (a fence build, a car, a couch): it still counts as spending everywhere, but stays out of what a month costs, so a budget line's average and Plan ahead's baseline show the everyday.

## Categorize

The Categorize page (`#/categorize`) walks through it all:

- **One at a time**: the newest uncategorized charge, with the category its place usually is and your most used ones; one tap files it, or every charge from that place, now and later.
- **By place**: uncategorized charges grouped by where they're from, the most money first, each with a proposed category where its name says what it is (Farm and Fence, Refuse, Reptile, Repair) or where places named alike were filed already; accept one with a tap, or all at once. A place can also go by another name (a lender or store that changed names, a company billing from its street address), so it reads as one everywhere: one lane on Recurring, one budget line.
- **Maybe mislabeled**: a charge filed differently from nearly every other at the same place (three in four agree, four or more charges); make it match, or keep it. Places that sell all sorts and what you filed yourself are never questioned.
- **Split bills**: a charge with a receipt (Costco receipt PDFs from Orders & Purchases, Amazon's order export, eBay's when it comes) splits on its own by what each item cost; a Costco item the receipt marks N (Washington doesn't tax food) is groceries, F is health, the rest read from their names, with the tax shared over the taxed ones. A store's charges without a receipt are shared the way its receipts usually are (three or more), each item's category read from its name (an order all of one kind takes that category); a place without receipts (Costco, Walmart) can count every charge as shares ("Groceries 70, Home 20, Kids 10"); a single charge can have its own split from its relabel button.
- **Receipt items**: what receipts bought, by item, one category at a time (Shopping first, where shortened names land when the guess can't tell); file an item once and it sorts that way on every receipt, and the store's usual split follows.
- **The category set**: each category with its count and the bank's that feed it; move one under another or start a new one.

## Relabeling

Giving a Venmo or Zelle payment a category or a budget line makes it a purchase in it (snacks a friend picked up, hay from a farmer), off the people list, unless it's marked as money with a person. The category box offers every category in use, most used first with its count, as you type.

Any transaction can be relabeled: pick it in a transactions dialog (from Months, Budget, Review or Back & forth) or press Relabel on the Transactions page. Give it a name, a note, a category, the budget line it counts toward, and whether it was a purchase (money to a person for something bought, so it counts as that purchase, not as Venmo). Labels live in the `labels` collection, laid over the bank's lines, so imports never undo them; clearing every field removes one.

## Months

The first page (`#/`) is what really happened, from your transactions (transfers between your own accounts left out):

- **A month**: any month, stepped with ‹ › or picked from the list. Money in and out against the plan's leftover, each day's spending (pick a day to see it), every line's spending against its plan (pick one for its last two years), what no line claims by category, the biggest charges and the money that came in.
- **Trends**: the last 6, 12, 24 or 36 whole months, or any calendar year. The average month, how many came up short, the best and worst; money in and out each month; what was left over each month (pick one to open it); and every line month by month as small columns against its plan, with ▲ ▼ where the last three months moved against the average.


Under a month, **the month across everything**: the paychecks that landed (pay, taxes, saving, insurance, what work added), regular money in and the bills with anything odd (missed, out of line, charged twice, a price change, money back), what went on each card and what was paid, the people money went back and forth with, the house's power and rent, and what was worth a look.

## Little house

The place is two houses, Big house and Little house (the power meters and tenants go by those names). Big house (`#/home`) keeps what the place is worth against the mortgage and the power for both meters. Little house (`#/little-house`) has who lived there and the rent against its own power, what draws its power, and the plans on Events that name it.

## Farm

Farm (`#/farm`) is the farm and the animals: everything filed under Farm & Fence or Pets over the last 12 months, everyday against one-time, sorted by kind (hay and feed, the vet, pet food, farm supplies, fences and builds, animals bought, mowers), year by year since the place, what came home and what was built, what the animals' heaters and water warmers draw in winter, and what's planned with the farm's budget lines. Per animal shares the last year's everyday costs among the roster by what each kind eats and needs; the roster is edited right there. What the farm gives back sets, year by year ahead, what the farm costs against what it returns (milk and goods no longer bought, kids sold, wool, crafts, the stand), the maybes apart; money filed under Farm sales counts as it comes in. Every number and bar opens its charges.

## Homemade

Homemade (`#/homemade`) compares the ways of meeting what the household goes through: mac and cheese, rice sides, muffins, snack bars, freezer meals (breakfast sandwiches, burritos and personal pizzas that finish in the air fryer, fried rice), wipes, laundry, the dishwasher, dish soap. Each **need** is measured in a unit every way of meeting it shares (a serving, a load, a wipe), and its ways are **store products** (a price for so many units, and the receipt items it is) and **recipes**. Pick a need for its ways side by side, cheapest first, each with what it would cost a year at the pace you use it and what it saves against the way you do now. The pace is what the receipts show, or what you set; the way you do now is the product bought most, or the one you name.

A recipe is written the way a recipe reads, one ingredient a line ("1/4 cup cheddar cheese powder"), priced from the **pantry**'s bulk prices (a package's size, its unit, its price, and what a cup weighs, so a recipe can measure by the cup what's sold by the pound). Lines under `Each pack:` go in every bag, lines under `When making:` are added each time one is cooked, and the rest are for the whole batch; packaging is an ingredient like any other ("1 quart zip bag"). A recipe with lines not yet priced shows its cost so far and can't be the cheapest way.

A **regimen** is a whole week of choices: for each need, the way it's met and how many a week. Each is costed by the week and the year, with the hours a month of making, against the same amounts bought the way you do now; "As you buy now" is the receipts' own week, and a new regimen starts from it. Planning a month of a regimen sets Batch day's batches. **Equipment** a way takes (a chest freezer for a month of frozen meals) is ticked on its recipe or product; what you don't own yet is a cost up front, and each way and regimen shows the month its saving pays it back, or that it never does, or that the tool wears out first. A regimen counts a tool once however many of its ways take it. Animals are a third kind of way, **raised**: a flock or a milk cow kept by the week, with their output a week, a week's upkeep priced from the pantry (feed, hay, straw), what else a year costs (the vet, minerals), the chores, and what an extra unit sells for. Their upkeep is the same whether the output is used or not, so a raised way costs its whole year less what the extra brings in, and anything short is bought; eighteen hens for the house alone cost more than store eggs, while selling the extra at a farm stand comes out ahead. The farm starters (eggs, milk, and cheese from the goats) take their numbers from the farm plans in Events. **Worth a look** lists what receipts show you buy again and again that nothing covers yet, offering a starter where there is one. **Batch day** adds up the shopping for the batches in whole packages, with what's left over. The starters come with rough warehouse-club prices (or your receipts') meant to be replaced with yours.

## Events

Events (`#/events`) are what happens in life, behind and ahead: a baby, a pet, a move, a new job, a car. Each has a month, a kind, a one-time cost and a monthly change for a while or from then on (negative when it saves or earns), and is expected or maybe. Plan ahead counts the expected ones ahead in every date (tick a maybe to see what it would do); each event behind is a quick pick in Slices, the year before against the year after. Events are marked on the charts over time (Months' trends, Home's power and rent, Recurring's timeline, Plan ahead), the whole name and day on hover.


The rule for big costs: anything that comes back on a rhythm (insurance, septic every three years, tires, tabs, the vet, hay, mower service) is a budget line with its yearly cost spread across the months, and Plan ahead counts its planned share when the last year saw none of it; anything that's a single decision (a car, a water heater, painting a house) is an event. When an event's month comes, pick the charge it turned out to be: that charge becomes a one-time project, out of what a normal month costs, and the plan is done with the event.
## Slices

Slices (`#/slices`) shows any span of months across everything: money in and out, spending by line, paychecks, regular money and bills (with what was odd about them), cards, people, the house's power and rent, and what was worth a look. Each kind can be switched off. Quick picks cover recent stretches, whole years and each tenant's stay. A slice can be saved by name and put beside another, a month's worth of each (pay, power and rent each over the months they have data for), so one stretch compares fairly with another: one tenant against the next, this year against last.

## Recurring

`#/recurring` finds every recurring contract from the rhythm of your transactions, both ways: paychecks, rent and benefits coming in; the mortgage, bills and subscriptions going out. A timeline shows each one from start to stop (a mark per payment, as tall as its amount, missed periods, price changes, money that came back), and each list row gives how often, the usual amount, the last 12 months, when it's next due, and badges for anything off: late, missed, a price change, a charge out of line, charged twice, refunds. Picking one opens its whole history; "Hide as not a contract" hides a false find.

## Back & forth

`#/people` shows who money goes to and comes from, over the last 12 or 24 months, all time, or any year. People come from their Venmo and Zelle names; a person's relation, household (so a couple reads as one) and other names live in the `people` collection, edited from their transactions ("Say who … is"). Places that paid something back (refunds, returns, claims) have their own card, then what only pays you and what you only pay. Each row is paid against what came back, and opens its transactions.

## Where the power goes

On the Home page, each thing that draws power (tank heaters, a shop heater, heat lamps, the well) with its watts, hours a day, how much of that it really runs and whether it's winter only: what each comes to in a month at the last year's price per kWh, and how much of what each meter read in an average winter and summer month that explains, the rest being the house itself.

## PayPal

PayPal monthly statement PDFs dropped in the transactions folder are read for each payment (the day, who, the amount, the bank account that paid it). The bank line that only says PAYPAL, a few days later for the same amount, gets the name of who was paid and counts as money to them, even when the bank filed it as a transfer; a business by its name (a repair shop, a feed store) counts as a place.

## Paycheck

Paystub PDFs dropped in the transactions folder are read with `pdftotext` (poppler) and show what each paycheck becomes: taxes, what goes to the 401k and HSA, insurance, the take-home and the accounts it lands in, plus what the employer pays beside it (its HSA money and its share of insurance) and the year so far.

## Power

Monthly kilowatt-hours per meter, entered from the power company's usage page (it has no download). Each month is paired with the bill paid the month after, which gives the fixed charge and the real price of a kilowatt-hour, and each winter is compared per cold degree (how far each month ran below 65°F), so a mild winter and a cold one compare fairly. Pick a reading to correct it, or add a month.

## Second house

Each place you rent out (a second house, a guest room), on the Home page: each tenant's stay (who, the names their payments come under, move-in, move-out, rent), what came in from them by Venmo or Zelle against what was owed, and the house's own power from the Power page, so each month shows what it nets. Rent paid by check or cash counts once its deposit is relabeled on Transactions as money from that person, under their name.

## Accounts

`#/accounts` holds what stands from month to month: debts and their payoff, retirement accounts, charges coming up, repeating charges and subscriptions, and Amazon orders.


Each credit card shows what goes on it, what's paid and what interest it costs a month over the last six whole months, with the autopay that keeps up with it. 

## Budget

Each line shows its last two years as small columns with its plan dashed across; opening a line shows the full chart with the plan drawn on it.

The Budget page (`#/budget`) is where the plan is kept. Every income and budget line shows its planned amount next to a monthly average of what really happened over the last three whole months, from the bank data. A line that runs more than 10% over is marked, and **Use actual** sets its plan to that average. **Edit** opens the record (delete is in there too), and each card can add a new one.

A line finds its transactions by its **Matches**: payee words (a word in the payee starting with it) or BECU categories and category groups named outright. With none, its own name is used. Payee words win over categories, so a Netflix line takes Netflix before an Entertainment line that takes all of Streaming Services. Lines bought inside others (diapers in groceries) show "not seen". A line that doesn't land every month (charged every 2 or more months, on a date of the year, or with winter and summer amounts) is measured over the last 12 months instead, marked "year avg". Venmo, Zelle, Cash App and ATM cash count as spending even though the bank files them as transfers.

The picker at the top compares the plan with any past month or year instead of the last three months. Picking a line's name (or a category, or income no line takes) opens its last two years: a column per month (pick one to see only it), the 12- and 24-month averages, the biggest month, and every transaction behind it.

**Not in the budget** lists recent spending no line matches, by BECU category, each one a click from becoming a line. Income no line catches (a new employer) shows the same way. Accounts, debts and sorting rules are edited on the same page.

## Transactions

The Transactions page (`#/transactions`) searches, filters and sorts the whole ledger:

- **Search** matches words anywhere in the payee, original description, category or account, or an exact amount (`25.00`).
- **Filters**: a date range (this month up to all time), money out, in or both (net), account, a category or a whole group, and whether to include transfers between your own accounts and card payments (hidden by default so the same dollars aren't counted twice).
- **Looked at by**: the filtered set charted by month, year, group, category, payee, account or weekday. Clicking a bar narrows to it: a month shows its categories, a group shows its categories, a category shows its payees, a payee shows its months.
- **The list** sorts by any column and shows 100 at a time.

`GET /api/transactions` returns every transaction, newest first.

## Review

Below the flags, **Pay yourself back from the HSA**: the medical bills paid from the bank or a card since the HSA opened, which the HSA can pay back tax-free, and what store receipts show was bought that qualifies (what the store marks for a health account, or over-the-counter medicine, first aid, sunscreen and the like by name).

The Review page (`#/review`) looks for trouble:

- **Where the money went**: each budget line's monthly average over the last three whole months against the same months a year before, biggest changes first. Comparing by budget line keeps the comparison honest when the bank renames its categories. Pick one to see its transactions.
- **Worth a look**: charges from the last 3, 6, 12 or 24 months that might be mistakes or fraud. That means the same amount from the same place within two days (unless that's a habit there), a charge far bigger than usual (three times usual at a place with steady prices, more than twice the biggest ever at a store), tiny charges under $2 from somewhere new (how stolen card numbers get tested), fees, a regular charge whose price went up, and first visits of $75 or more. A merchant is recognized by the first words of its name, so a renamed one isn't new. **Mark as fine** remembers the call in the `reviewed` collection (with Undo), and **See history** shows every charge from that payee.

## Plan ahead

Plan ahead (`#/plan`) leads with **Your way out**: the month every debt is paid, the house too (and when the cards and loans are gone), against carrying on as you are, with the steps to get there: a starter cushion, any employer match, every spare dollar at the debts, the spending lines furthest over plan, then pausing payroll saving until the cards are paid. The spare dollars go in whichever order ends the debts soonest: every order is tried, so it isn't fixed to highest rate or smallest balance first (a small debt cleared early frees its payment for the rest). Each step is a checkbox that says what it buys with the others as they are; below it, what's owed over time.

Income grows by raises and cost-of-living adjustments, and spending by inflation, a step each year (3% each unless changed); fixed debt payments, like a fixed-rate mortgage, don't rise. What raises leave beyond spending goes at the debts too.

**A few months ahead** is a grid of this month and the next five: type what a line will be in a month (groceries down to $500 in December), extra take-home from when a raise lands (it carries on), or one-time money. Below, what each month frees and every debt's balance against the same plan without it; above, each card's payoff month and how far it moved. The freed money goes to the debt picked (the costliest card to start). Each debt also gets its own payoff chart.

**Fine-tune**, folded under it, projects every account and debt month by month from where you really are:

- **Where you start**: imported retirement plans bring their balance and contribution pace (a stopped plan adds nothing); bank accounts, your home's value and each debt's balance and rate are typed in place and saved to the database, and a typed number wins over an imported one. A debt missing its balance or rate is left out until it has them.
- **Each month**: what really happens (income less spending over the last three whole months) or what the budget plans. A short month is borrowed on the highest-rate card, or drawn from savings when there is no card.
- **Cards** are revolving: their purchases already count as spending, so a card holds its balance (the budget pays its interest) until extra money pays it down.
- **Levers**: trim any line (a line over plan offers "Cut back to plan"), extra toward debts by highest rate or smallest balance first, a paid-off debt's payment rolled onto the next debt or into savings, extra into a retirement account, and which account the leftover lands in.
- **Results**: monthly leftover, net worth, interest and growth against carrying on as you are; milestones (each debt paid off, three months of spending in cash, owning more than you owe) and how far each moved; total debt, net worth and each account over time.

The browser remembers only the levers you change. Figures are in the dollars of each year (nominal), with prices and income growing as set.
