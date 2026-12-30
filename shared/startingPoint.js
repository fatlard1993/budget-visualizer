// Where a projection starts: every account and debt with what it holds today, and what a month leaves over, from
// the budget's summary. Imported retirement plans bring their own balances and pace; the database's accounts and
// debts fill in the rest, and a number typed into the database always wins over one read from an import

import { takeHomeCost } from './payroll';
import { isRevolving } from './project';

const squash = text => text.toLowerCase().replace(/[^a-z0-9]/g, '');

const RETIREMENT = /401|ira|roth|hsa|pension|retire/i;
const HOME = /\b(home|house)\b/i;
const INVESTMENT = /robinhood|brokerage|stocks|invest|etrade|webull|schwab|vanguard|fidelity/i;

/** A shouted plan name, title-cased but for short initials (HSA), without its plan number */
const planLabel = name => {
	const words = name.split(/\s+/).filter(word => !/^\d+$/.test(word));
	const shouted = words.every(word => word === word.toUpperCase());
	const calm = word => (word.length > 4 ? word[0] + word.slice(1).toLowerCase() : word);

	return (shouted ? words.map(calm) : words).join(' ') || name;
};

/** A number the database holds, or undefined when the field was left blank */
const given = value => (value === '' || value === null || !Number.isFinite(Number(value)) ? undefined : Number(value));

const sum = values => values.reduce((total, value) => total + (Number(value) || 0), 0);

const DAY = 864e5;
const PAYSTUB_GOOD_FOR = 120;
const PAYDAY_NEAR = 45;

const daysBetween = (from, to) => (new Date(to) - new Date(`${from}T00:00`)) / DAY;

/**
 * Whether a plan is still paid into. One whose contributions end when its export does looks stopped once the export is
 * old; a recent paystub settles it, if the plan was taking money around that payday. A plan that ended before then (an
 * old job's) stays stopped, and a paystub months old no longer says anything about now
 */
const isLive = (plan, pay, today) =>
	!plan.stopped ||
	Boolean(
		pay?.date &&
			plan.lastContribution &&
			daysBetween(pay.date, today) <= PAYSTUB_GOOD_FOR &&
			daysBetween(plan.lastContribution, `${pay.date}T00:00`) <= PAYDAY_NEAR,
	);

/**
 * What each paycheck puts into the live plans, a month at a time, from the latest paystub: a 401k line
 * goes to the live 401k, an HSA line to the live HSA, the employer's name breaking a tie. A paystub knows whose money
 * is whose, where a plan's own history often lumps the employer's in with yours
 * @returns {Map<object, { you: number, company: number }>}
 */
const paystubSaving = (pay, live) => {
	const found = new Map();

	if (!pay) return found;

	const employer = squash(pay.employer ?? '');

	for (const item of pay.items.filter(each => each.kind === 'saving')) {
		const kind = [/401|403/, /hsa/i, /ira|roth/i].find(pattern => pattern.test(item.name));
		const candidates = live.filter(plan => kind?.test(plan.plan) && !found.has(plan));
		const plan = candidates.find(each => employer && squash(each.plan).includes(employer)) ?? candidates[0];

		if (plan)
			found.set(plan, { you: (item.you * pay.perYear) / 12, company: (item.company * pay.perYear) / 12 });
	}

	return found;
};

/**
 * @param {object} summary what /api/budget answers
 * @param {object} [options]
 * @param {'actual'|'plan'} [options.from] start from what really happened lately, or from the budget's plan
 * @param {number} [options.growth] the yearly rate an investment without one is assumed to earn
 * @param {Date} [options.today]
 */
export const startingPoint = (summary, { from = 'actual', growth = 6, today = new Date() } = {}) => {
	const saved = (summary.plan?.accounts ?? summary.accounts ?? []).map(account => ({
		...account,
		...Object.fromEntries(['balance', 'rate', 'contribution', 'match'].map(field => [field, given(account[field])])),
	}));
	const linked = new Set();
	const accounts = [];
	// Contributions changed since the latest paystub: what that does to take-home, until a paystub shows it
	const payrollChanges = [];
	const livePlans = (summary.retirement ?? []).filter(plan => isLive(plan, summary.pay, today));
	const fromPay = paystubSaving(summary.pay, livePlans);

	for (const plan of summary.retirement ?? []) {
		const own = saved.find(
			account =>
				!linked.has(account.id) &&
				(squash(plan.plan).includes(squash(account.name)) || squash(account.name).includes(squash(plan.plan))),
		);

		if (own) linked.add(own.id);

		const live = livePlans.includes(plan);
		const onStub = fromPay.get(plan);

		if (onStub && own?.contribution !== undefined && Math.abs(onStub.you - own.contribution) >= 1)
			payrollChanges.push({
				name: planLabel(plan.plan),
				from: onStub.you,
				to: own.contribution,
				takeHome: (onStub.you - own.contribution) * takeHomeCost(plan.plan, 22),
			});

		accounts.push({
			name: planLabel(plan.plan),
			kind: 'retirement',
			balance: own?.balance ?? plan.balance ?? plan.net ?? 0,
			estimated: own?.balance === undefined && plan.balance === undefined,
			rate: own?.rate ?? growth,
			contribution: own?.contribution ?? fromPay.get(plan)?.you ?? (live ? (plan.monthly?.you ?? 0) : 0),
			match: own?.match ?? fromPay.get(plan)?.company ?? (live ? (plan.monthly?.employer ?? 0) : 0),
			// What work is seen to add, 0 included; undefined when nothing says
			matchSeen: own?.match ?? fromPay.get(plan)?.company ?? ((live && plan.monthly?.employer) || undefined),
			paystub: fromPay.has(plan) && own?.contribution === undefined,
			id: own?.id,
			saveAs: own?.name ?? plan.plan,
		});
	}

	for (const account of saved) {
		// A kid's savings is theirs: never a cushion, never money toward the debts
		if (linked.has(account.id) || account.owner) continue;

		const kind =
			(HOME.test(account.name) && 'home') ||
			(RETIREMENT.test(account.name) && 'retirement') ||
			(INVESTMENT.test(account.name) && 'investment') ||
			'cash';

		accounts.push({
			name: account.name,
			kind,
			balance: account.balance ?? 0,
			unset: account.balance === undefined,
			rate: account.rate ?? (kind === 'retirement' || kind === 'investment' ? growth : 0),
			contribution: account.contribution ?? 0,
			match: account.match ?? 0,
			matchSeen: account.match,
			id: account.id,
			saveAs: account.name,
		});
	}

	const debts = (summary.debts?.debts ?? []).map(debt => ({
		id: debt.id,
		name: debt.name,
		balance: debt.balanceNow ?? (Number(debt.balance) || 0),
		rate: debt.rate,
		payment: debt.payment,
		escrow: debt.escrow,
		revolving: isRevolving(debt),
		missing: debt.missing,
	}));

	const { actuals } = summary;
	const lines = (summary.lines?.groups ?? []).flatMap(group =>
		group.items.map(item => {
			const seen = actuals?.lines?.[item.id]?.monthly ?? 0;

			return {
				name: item.name,
				planned: item.amount,
				// Upkeep that comes back less often than yearly (septic every three years), or a yearly one that hasn't come
				// yet (the first shearing), may not land in the year the history reads: it costs its planned share a month
				actual:
					Number(item.charge?.every) > 12 || (Number(item.charge?.every) >= 2 && !seen)
						? Math.max(seen, Number(item.amount) || 0)
						: seen,
			};
		}),
	);
	const unplanned = sum((actuals?.unplanned ?? []).map(entry => entry.monthly));
	const actualIn =
		sum(Object.values(actuals?.income ?? {}).map(entry => entry.monthly)) + (actuals?.unplannedIncome?.monthly ?? 0);
	const actualOut = sum(lines.map(line => line.actual)) + unplanned;
	const isActual = from === 'actual';
	const changedTakeHome = sum(payrollChanges.map(change => change.takeHome));
	// A loan's payment changed from what its budget line shows (more or less extra principal): the difference is
	// money the month gains or gives, until the line's months catch up with the new payment. Cards pay what they owe
	const debtChanges = debts
		.filter(debt => !debt.revolving && Number(debt.payment) > 0)
		.map(debt => {
			const line = lines.find(each => squash(each.name) === squash(debt.name));
			const paid = line && (isActual ? line.actual : line.planned);

			return paid ? { name: debt.name, from: paid, to: Number(debt.payment), freed: paid - Number(debt.payment) } : null;
		})
		.filter(change => change && Math.abs(change.freed) >= 1);
	const changedPayments = sum(debtChanges.map(change => change.freed));

	return {
		accounts,
		debts,
		lines,
		unplanned,
		months: actuals?.months ?? [],
		payrollChanges,
		debtChanges,
		income: (isActual ? actualIn : summary.income) + changedTakeHome,
		spending: (isActual ? actualOut : summary.outgoing) - changedPayments,
		leftover: (isActual ? actualIn - actualOut : summary.net) + changedTakeHome + changedPayments,
	};
};
