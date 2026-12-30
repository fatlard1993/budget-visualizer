// Month by month into the future: accounts grow and take contributions, debts take payments and accrue interest, and
// whatever the month leaves over lands in one account. Shared by the page (to play with) and the tests

const isoMonth = (year, monthIndex) => {
	const date = new Date(year, monthIndex, 1);

	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
};

const sumValues = object => Object.values(object ?? {}).reduce((total, value) => total + (Number(value) || 0), 0);

const CARD = /card|visa|master|amex|discover|credit/i;

/** A card or credit line, rather than a loan: no escrow, and named like one */
export const isRevolving = debt => !Number(debt.escrow) && CARD.test(debt.name);

// A debt's rate as it stands this month (a promotion can end), when the projection is tracking it
const rateOf = (debt, rates) => rates?.[debt.name] ?? debt.rate;

const ORDERS = {
	rate: (a, b, owed, rates) => rateOf(b, rates) - rateOf(a, rates),
	balance: (a, b, owed) => owed[a.name] - owed[b.name],
};

const monthsApart = (from, to) => {
	const [a, b] = [from, to].map(iso => iso.split('-').map(Number));

	return (b[0] - a[0]) * 12 + b[1] - a[1];
};

const addMonths = (month, count) => {
	const [year, number] = month.split('-').map(Number);
	const date = new Date(year, number - 1 + count, 1);

	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
};

/**
 * An order by name: the debts named first to last. One added along the way (a balance-transfer card, a home equity
 * loan) takes its place among them by its rate as it stands
 */
const sorterFor = order => {
	if (!Array.isArray(order)) return ORDERS[order ?? 'rate'];

	const place = (debt, rates) =>
		order.includes(debt.name)
			? order.indexOf(debt.name)
			: order.filter(name => (rates?.[name] ?? 0) > rateOf(debt, rates)).length - 0.5;

	return (a, b, owed, rates) => place(a, rates) - place(b, rates);
};

/**
 * A card's spending is already counted as spending, so its own payment here is only what the budget pays in interest
 * today: the balance holds still unless extra money pays it down (or a short month adds to it)
 * @param {{ balance: number, rate: number, payment?: number, escrow?: number, revolving?: boolean }} debt
 */
const toLoanEachMonth = debt =>
	debt.revolving ? debt.balance * (debt.rate / 100 / 12) : (debt.payment ?? 0) - (debt.escrow ?? 0);

/**
 * @param {object} plan
 * @param {{ name: string, balance: number, rate?: number, contribution?: number, match?: number }[]} plan.accounts
 * @param {{ name: string, balance: number, rate: number, payment?: number, escrow?: number, revolving?: boolean }[]} plan.debts
 * @param {number} plan.saved what the month leaves over, before any lever; below zero it's borrowed on the
 *   highest-rate card, or drawn from the destination when there's no card
 * @param {string} [plan.destination] the account the leftover lands in; a 0% "Savings" stands in when there is none
 * @param {number} [plan.years]
 * @param {{ cuts?: Record<string, number>, debtExtra?: number, extraDebt?: Record<string, number>, extraAccount?: Record<string, number>, order?: 'rate'|'balance'|string[], rollover?: boolean }} [plan.levers]
 *   cuts come off spending; debtExtra goes toward debts, the first in `order` (highest rate, smallest balance, or the
 *   debts by name)
 *   first; extraDebt and extraAccount go to one debt or account; with rollover a paid-off debt's payment goes on to
 *   the next debt rather than to savings; `resume` holds a plan cut back through payroll until the debts other than
 *   the house are paid, `{ [account]: { contribution, takeHome } }`: then it goes back to `contribution`, and the
 *   `takeHome` the cut freed stops
 *   `events` are life's costs ahead: `{ month, cost, every, monthly, months, debt }`, a one-time cost in its month (and
 *   again each `every` months after, for upkeep that comes back) and a
 *   monthly change from then (for `months`, or for good), coming out of what each month leaves; one that frees money
 *   (a negative cost) and names a `debt` sends that money straight at it; one that names a `loan` changes it in its
 *   month: a new `rate` over `term` years, its `cost` (closing costs) `rolled` into the balance or paid; one with
 *   `consolidate: { from, name, rate, term, fee, revolving, promoMonths, rateAfter, limit }` moves those debts (up to
 *   `limit`, the last one in part) into a new loan
 *   (a home equity loan, a balance-transfer card at a promotional rate); `cushion: { account, target }` fills that
 *   account to the target with the extra money once the debts other than the house are paid, before the house, and
 *   a short month draws on it above its `floor` before anything goes on a card; with `now` it fills while debts are
 *   still owed
 * @param {{ income?: number, raise?: number, spending?: number, inflation?: number }} [plan.drift] how the month moves
 *   year by year: income (a month) grows by `raise`% a year (raises, cost-of-living adjustments), the spending that
 *   isn't a fixed debt payment by `inflation`% a year; each takes its step at the turn of every year from the start
 * @param {Date} [plan.start]
 */
export const project = ({
	accounts,
	debts,
	saved,
	destination,
	years = 20,
	levers = {},
	drift = {},
	start = new Date(),
}) => {
	const balances = Object.fromEntries(accounts.map(account => [account.name, account.balance]));
	const owed = Object.fromEntries(debts.map(debt => [debt.name, debt.balance]));
	const payments = Object.fromEntries(debts.map(debt => [debt.name, toLoanEachMonth(debt)]));
	// A loan's rate and payment can change partway (an adjustable rate resetting, a refinance): what it is now, and how
	// far its payment has moved from the one the month's spending already pays
	const rates = Object.fromEntries(debts.map(debt => [debt.name, Number(debt.rate) || 0]));
	const moved = {};
	const refinanced = new Set();
	const consolidations = (levers.events ?? []).filter(event => event.consolidate);
	const movedInto = {};
	const promoEnds = {};
	const loanChanges = (levers.events ?? []).filter(event => event.loan && event.loan in owed && Number(event.rate) >= 0);
	const target = destination && destination in balances ? destination : (accounts[0]?.name ?? 'Savings');

	if (!(target in balances)) balances[target] = 0;

	const extraDebt = levers.extraDebt ?? {};
	const extraAccount = levers.extraAccount ?? {};
	const debtExtra = Math.max(0, Number(levers.debtExtra) || 0);
	const monthlyPool = saved + sumValues(levers.cuts) - sumValues(extraDebt) - sumValues(extraAccount) - debtExtra;
	// The loans as they stand: a consolidation adds one (a home equity loan, a balance-transfer card) partway through
	const loans = [...debts];
	const byOrder = [...debts];
	const sorter = sorterFor(levers.order);
	const cards = debts.filter(debt => debt.revolving).sort(ORDERS.rate);
	const debtFree = Object.fromEntries(debts.map(debt => [debt.name, debt.balance > 0 ? null : 'already']));
	const resume = levers.resume ?? {};
	const resumeTakeHome = Object.values(resume).reduce((total, plan) => total + (plan.takeHome || 0), 0);
	const notHome = () => loans.filter(debt => !Number(debt.escrow));
	let cleared = false;
	const months = [];
	let interestPaid = 0;
	// What short months put on a card over the span
	let borrowed = 0;
	let growth = 0;

	const snapshot = month => {
		const assets = sumValues(balances);
		const debt = sumValues(owed);

		months.push({ month, accounts: { ...balances }, debts: { ...owed }, assets, debt, netWorth: assets - debt });
	};

	snapshot(isoMonth(start.getFullYear(), start.getMonth()));

	for (let step = 1; step <= years * 12; step++) {
		const month = isoMonth(start.getFullYear(), start.getMonth() + step);
		const yearsIn = Math.floor((step - 1) / 12);
		let pool =
			monthlyPool +
			(Number(drift.income) || 0) * ((1 + (Number(drift.raise) || 0) / 100) ** yearsIn - 1) -
			(Number(drift.spending) || 0) * ((1 + (Number(drift.inflation) || 0) / 100) ** yearsIn - 1);

		const aimed = {};

		// A loan that changes this month: its new rate over the years it now runs, closing costs rolled in or paid. One
		// with closing costs is a new loan (a refinance): the old loan's own changes after it (its rate resetting) are gone
		for (const change of loanChanges.filter(each => each.month === month)) {
			const debt = loans.find(each => each.name === change.loan);
			const isNewLoan = Number(change.cost) > 0;

			if (refinanced.has(debt.name) && !isNewLoan) continue;

			if (isNewLoan) refinanced.add(debt.name);

			const months = Math.max(1, Math.round((Number(change.term) || 30) * 12));

			if (change.rolled) owed[debt.name] += Number(change.cost) || 0;

			rates[debt.name] = Number(change.rate);

			const monthly = rates[debt.name] / 100 / 12;
			const principalAndInterest = monthly ? (owed[debt.name] * monthly) / (1 - (1 + monthly) ** -months) : owed[debt.name] / months;
			const before = toLoanEachMonth(debt);

			payments[debt.name] = principalAndInterest;
			moved[debt.name] = principalAndInterest - before;
		}

		// Balances moved into a new loan this month: the old ones are paid, and the new one's payment is new spending
		for (const event of consolidations.filter(each => each.month === month)) {
			const { from = [], name, rate = 0, term = 5, fee = 0, revolving = false, promoMonths, rateAfter, limit } = event.consolidate;
			// Up to the amount approved, the debts in the order named: the last one may be paid only in part
			let room = Number(limit) > 0 ? Number(limit) : Infinity;
			let total = 0;

			for (const each of from.filter(debt => owed[debt] > 0)) {
				const taken = Math.min(owed[each], room);

				owed[each] -= taken;
				room -= taken;
				total += taken;

				if (owed[each] <= 0.005) {
					owed[each] = 0;
					movedInto[each] = { into: name, month };
				}
			}

			if (!total || !name) continue;

			const loan = { name, rate, revolving, balance: total * (1 + fee / 100) };
			const months = Math.max(1, Math.round(term * 12));
			const monthly = rate / 100 / 12;

			owed[name] = loan.balance;
			rates[name] = rate;
			debtFree[name] = null;
			const installment = monthly ? (loan.balance * monthly) / (1 - (1 + monthly) ** -months) : loan.balance / months;

			payments[name] = revolving ? 0 : installment;
			moved[name] = payments[name];
			loans.push(loan);
			byOrder.push(loan);

			if (promoMonths) promoEnds[name] = { month: addMonths(month, promoMonths), rate: Number(rateAfter) || 0 };
		}

		for (const [name, end] of Object.entries(promoEnds)) if (end.month === month) rates[name] = end.rate;

		// A card's payment is its interest: a card added along the way pays it as new spending each month
		for (const loan of loans.slice(debts.length).filter(each => each.revolving)) {
			payments[loan.name] = owed[loan.name] * (rates[loan.name] / 100 / 12);
			moved[loan.name] = payments[loan.name];
		}

		pool -= sumValues(Object.fromEntries(Object.entries(moved).filter(([name]) => owed[name] > 0)));

		for (const event of levers.events ?? []) {
			const since = monthsApart(event.month, month);
			const change =
				(!event.rolled && (month === event.month || (since > 0 && Number(event.every) > 0 && since % Number(event.every) === 0))
					? Number(event.cost) || 0
					: 0) +
				(since >= 0 && (!event.months || since < event.months) ? Number(event.monthly) || 0 : 0);

			// Money freed for one debt goes to it; anything else lands in the month
			if (change < 0 && event.debt && event.debt in owed) aimed[event.debt] = (aimed[event.debt] ?? 0) - change;
			else pool -= change;
		}
		let snowball = debtExtra;

		// Whatever the month leaves beyond the levers (raises outgrowing prices, say) goes at the debts too
		if (levers.poolToDebt && pool > 0) [snowball, pool] = [snowball + pool, 0];
		const freed = amount => {
			if (levers.rollover) snowball += amount;
			else pool += amount;
		};

		for (const debt of loans) {
			const toLoan = payments[debt.name] + (Number(extraDebt[debt.name]) || 0);

			// A paid-off debt's payment is money freed; escrow (taxes, insurance) keeps being paid either way
			if (owed[debt.name] <= 0) {
				freed(toLoan);
				continue;
			}

			const interest = owed[debt.name] * (rates[debt.name] / 100 / 12);
			const principal = Math.min(toLoan - interest, owed[debt.name]);

			interestPaid += interest;
			owed[debt.name] -= principal;
			freed(toLoan - interest - principal);
		}

		cleared ||= notHome().every(debt => owed[debt.name] <= 0.005);

		// The cut back through payroll ends with the debts it was paying: what it freed goes back into the plan
		if (cleared && resumeTakeHome) {
			snowball -= resumeTakeHome;

			if (snowball < 0) [pool, snowball] = [pool + snowball, 0];
		}

		// Money aimed at one debt pays it first; what's left once it's paid joins the rest
		for (const [name, amount] of Object.entries(aimed)) {
			const paid = Math.min(amount, Math.max(0, owed[name]));

			owed[name] -= paid;
			snowball += amount - paid;
		}

		// A month that comes up short is covered by the money headed for extra payments before anything goes on a card
		if (pool < 0 && snowball > 0) {
			const covered = Math.min(snowball, -pool);

			snowball -= covered;
			pool += covered;
		}

		// Once the debts other than the house are gone, the extra money fills the cushion before it goes at the house
		const cushion = levers.cushion;

		// Only while nothing but the house is owed: a card refilled since goes first
		const noneButHouse = notHome().every(debt => owed[debt.name] <= 0.005);

		if ((noneButHouse || cushion?.now) && cushion?.account in balances && balances[cushion.account] < cushion.target && snowball > 0) {
			const filled = Math.min(snowball, cushion.target - balances[cushion.account]);

			balances[cushion.account] += filled;
			snowball -= filled;
		}

		byOrder.sort((a, b) => sorter(a, b, owed, rates));

		for (const debt of byOrder) {
			if (snowball <= 0) break;

			const paid = Math.min(snowball, Math.max(0, owed[debt.name]));

			owed[debt.name] -= paid;
			snowball -= paid;
		}

		pool += snowball;

		for (const debt of loans) {
			if (owed[debt.name] <= 0.005 && debtFree[debt.name] === null) {
				owed[debt.name] = 0;
				debtFree[debt.name] = month;
			}
		}

		// A month that comes up short draws on the cushion first (borrowing from yourself costs nothing), down to its
		// floor; what's left goes on the cheapest card as it stands, and that card isn't paid off any more
		if (pool < 0 && cushion?.account in balances) {
			const spare = Math.max(0, balances[cushion.account] - (Number(cushion.floor) || 0));
			const drawn = Math.min(spare, -pool);

			balances[cushion.account] -= drawn;
			pool += drawn;
		}

		if (pool < 0 && cards.length) {
			borrowed -= pool;
			const cheapest = [...cards].sort((a, b) => rateOf(a, rates) - rateOf(b, rates))[0];

			owed[cheapest.name] -= pool;
			debtFree[cheapest.name] = null;
			pool = 0;
		}

		for (const account of accounts) {
			const earned = Math.max(0, balances[account.name]) * ((account.rate ?? 0) / 100 / 12);

			growth += earned;
			const contribution = cleared && resume[account.name] ? resume[account.name].contribution : account.contribution;

			balances[account.name] +=
				earned + (contribution ?? 0) + (account.match ?? 0) + (Number(extraAccount[account.name]) || 0);
		}

		balances[target] += pool;

		snapshot(month);
	}

	// A debt moved into another is paid off when that one is
	for (const [from, { into }] of Object.entries(movedInto)) debtFree[from] = debtFree[into];

	// `moved` says which debts a new loan paid off, and when; `added` names the loans that came along the way
	return {
		months,
		debtFree,
		moved: movedInto,
		added: loans.slice(debts.length).map(loan => ({ name: loan.name, rate: rates[loan.name] })),
		interestPaid,
		borrowed,
		growth,
		destination: target,
		netWorth: months.at(-1).netWorth,
	};
};

/** When every one of the named debts is paid (the last of them to go), 'already', or null when one outlasts the span */
export const debtFreeDate = (result, names = Object.keys(result.debtFree)) => {
	const dates = names.map(name => result.debtFree[name]);

	if (!dates.every(Boolean)) return null;

	return dates.filter(date => date !== 'already').sort().at(-1) ?? 'already';
};

const permutations = list =>
	list.length <= 1
		? [list]
		: list.flatMap((item, index) =>
				permutations([...list.slice(0, index), ...list.slice(index + 1)]).map(rest => [item, ...rest]),
			);

/**
 * The order to aim extra money at the debts that ends every one of them soonest, less interest breaking a tie: not
 * always highest rate or smallest balance first, since a small debt paid early frees its payment for the rest. Every
 * order is tried while there are few enough debts; past that, highest rate first
 * @param {object} plan what `project` takes
 * @returns {{ order: string[], result: object }}
 */
export const fastestOrder = plan => {
	// Highest rate first goes first, so it stands unless another order is truly sooner (or cheaper the same month)
	const owing = plan.debts
		.filter(debt => debt.balance > 0)
		.sort((a, b) => b.rate - a.rate)
		.map(debt => debt.name);

	if (owing.length > 6) return { order: owing, result: project({ ...plan, levers: { ...plan.levers, order: 'rate' } }) };

	let best = null;
	// The order is chosen on the debts alone: a cushion that waits for the cards would otherwise reward leaving one owed
	const { cushion, ...debtsOnly } = plan.levers ?? {};

	for (const order of permutations(owing)) {
		const result = project({ ...plan, levers: { ...debtsOnly, order } });
		const date = debtFreeDate(result) ?? '9999-12';
		const beats =
			!best || date < best.date || (date === best.date && result.interestPaid < best.result.interestPaid - 1);

		if (beats) best = { order, result, date };
	}

	return { order: best.order, result: cushion ? project({ ...plan, levers: { ...plan.levers, order: best.order } }) : best.result };
};
