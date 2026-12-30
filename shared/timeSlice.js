// Any span of months across everything: money in and out, spending by budget line, the paychecks that landed, the
// regular money and bills (and what was odd about them), each card, the people money went back and forth with, the
// house's power and rent, and what was worth a look. Totals, and a month's worth of each so spans of different
// lengths compare fairly

import { assignTransactions } from './actuals';
import { cardFlow } from './cardFlow';
import { exchanges } from './counterparties';
import { isTransfer } from './ledger';
import { daysIn, monthRange } from './months';
import { findFlags } from './review';

/** Every kind of thing a slice can show, in the order it reads */
export const SLICE_KINDS = [
	{ key: 'money', label: 'In and out' },
	{ key: 'lines', label: 'Spending by line' },
	{ key: 'pay', label: 'Paychecks' },
	{ key: 'bills', label: 'Regular money and bills' },
	{ key: 'cards', label: 'Cards' },
	{ key: 'people', label: 'People' },
	{ key: 'home', label: 'Home' },
	{ key: 'flags', label: 'Worth a look' },
];

const sum = (list, pick) => list.reduce((total, each) => total + (pick(each) || 0), 0);

const nextMonth = month => {
	const [year, number] = month.split('-').map(Number);

	return number === 12 ? `${year + 1}-01` : `${year}-${String(number + 1).padStart(2, '0')}`;
};

/**
 * @param {object} options
 * @param {string} options.from first month, `2026-01`
 * @param {string} options.to last month
 * @param {object[]} options.transactions the ledger
 * @param {object[]} [options.lines] budget lines
 * @param {object[]} [options.contracts] from findContracts
 * @param {object[]} [options.people]
 * @param {object | null} [options.pay] from payFacts
 * @param {object | null} [options.power] from powerFacts
 * @param {object[]} [options.rentals] from rentalFacts, one per place rented out
 * @param {string} [options.today]
 */
export const timeSlice = ({
	from,
	to,
	transactions,
	lines = [],
	contracts = [],
	people = [],
	pay = null,
	power = null,
	rentals = [],
	today = new Date().toISOString().slice(0, 10),
}) => {
	const [first, last] = from <= to ? [from, to] : [to, from];
	const months = monthRange(first, last);
	const start = `${first}-01`;
	const end = `${last}-${daysIn(last)}`;
	const within = date => Boolean(date) && date >= start && date <= end;
	const count = months.length;

	const counted = transactions.filter(transaction => within(transaction.date) && !isTransfer(transaction));
	const out = counted.filter(transaction => transaction.amount < 0);
	const into = counted.filter(transaction => transaction.amount > 0);
	const byLine = assignTransactions(out, lines);
	const lineRows = [
		...lines.map(line => ({ name: line.name, total: -sum(byLine.get(line.id) ?? [], each => each.amount) })),
		{ name: 'Not in the budget', total: -sum(byLine.get(null) ?? [], each => each.amount) },
	]
		.filter(row => row.total >= 1)
		.sort((a, b) => b.total - a.total);

	const contractRows = direction =>
		contracts
			.filter(contract => contract.direction === direction)
			.map(contract => {
				const payments = contract.payments.filter(payment => within(payment.date));

				return {
					name: contract.name,
					group: contract.group,
					total: sum(payments, payment => payment.amount),
					count: payments.length,
					typical: contract.typical,
					missed: contract.missed.filter(month => months.includes(month)).length,
					odd: contract.odd.filter(charge => within(charge.date)).length,
					doubled: contract.doubled.filter(within).length,
					steps: contract.steps.filter(step => within(step.date)),
					returned: sum(
						contract.returned.filter(back => within(back.date)),
						back => Math.abs(back.amount),
					),
				};
			})
			.filter(row => row.count || row.missed || row.returned)
			.sort((a, b) => b.total - a.total);

	const checks = (pay?.checks ?? []).filter(check => within(check.date));
	const cards = cardFlow(transactions, { today: `${nextMonth(last)}-01`, months: count }).map(card => ({
		account: card.account,
		charges: sum(card.months, row => row.charges),
		paid: sum(card.months, row => row.paid),
		interest: sum(card.months, row => row.interest),
	}));
	const powerMonths = (power?.months ?? []).filter(each => months.includes(each.month));
	const meters = {};

	for (const each of powerMonths)
		for (const [meter, kwh] of Object.entries(each.meters)) meters[meter] = (meters[meter] ?? 0) + kwh;

	// Every place rented out, month by month together
	const rentMonths = months
		.map(month => {
			const parts = rentals.map(rental => rental.timeline.find(each => each.month === month)).filter(Boolean);

			return parts.length
				? {
						month,
						tenants: parts.flatMap(part => part.tenants),
						received: sum(parts, part => part.received),
						owed: sum(parts, part => part.owed),
						power: sum(parts, part => part.power),
					}
				: null;
		})
		.filter(Boolean);
	const monthsBack = Math.max(1, Math.ceil((new Date(`${today}T00:00`) - new Date(`${start}T00:00`)) / 2.63e9) + 1);

	return {
		from: first,
		to: last,
		months: count,
		money: { in: sum(into, each => each.amount), out: -sum(out, each => each.amount), count: counted.length },
		lines: lineRows,
		pay: {
			checks,
			months: new Set(checks.map(check => check.date.slice(0, 7))).size,
			gross: sum(checks, check => check.gross),
			net: sum(checks, check => check.net),
			taxes: sum(checks, check => check.taxes),
			saving: sum(checks, check => check.saving),
			benefits: sum(checks, check => check.benefits),
			adds: sum(checks, check => check.adds),
		},
		coming: contractRows('in'),
		bills: contractRows('out'),
		cards: cards.filter(card => card.charges || card.paid || card.interest),
		people: exchanges(transactions, { people, from: start, to: end })
			.filter(entry => entry.person && !entry.unnamed)
			.sort((a, b) => b.paid + b.received - (a.paid + a.received)),
		power: powerMonths.length
			? {
					months: powerMonths.length,
					kwh: sum(powerMonths, each => each.kwh),
					meters,
					bills: sum(powerMonths, each => each.bill),
					billed: powerMonths.filter(each => each.bill).length,
					temp: powerMonths.some(each => each.temp != null)
						? sum(powerMonths, each => each.temp) / powerMonths.filter(each => each.temp != null).length
						: null,
				}
			: null,
		rent: rentMonths.length
			? {
					months: rentMonths.length,
					tenants: [...new Set(rentMonths.flatMap(each => each.tenants))],
					received: sum(rentMonths, each => each.received),
					owed: sum(rentMonths, each => each.owed),
					power: sum(rentMonths, each => each.power),
				}
			: null,
		flags: findFlags(transactions, { today: new Date(`${today}T00:00`), months: monthsBack }).filter(flag =>
			within(flag.date),
		),
	};
};

/**
 * Two slices side by side, a month's worth of each so spans of different lengths compare fairly: the shared measures,
 * then every budget line either one spent on
 * @returns {{ name: string, a: number | null, b: number | null, kind: string }[]}
 */
export const compareSlices = (a, b) => {
	// Each measure over the months it has data for: paystubs, readings and stays don't always cover the whole span
	const per = (slice, value, over) => (value == null ? null : value / Math.max(1, over?.(slice) ?? slice.months));
	const both = (name, kind, pick, over) => ({ name, kind, a: per(a, pick(a), over), b: per(b, pick(b), over) });
	const powerMonths = slice => slice.power?.months;
	const rentMonths = slice => slice.rent?.months;
	const rentNet = slice => (slice.rent ? slice.rent.received - slice.rent.power : null);
	const lineNames = [...new Set([...a.lines, ...b.lines].map(row => row.name))];
	const lineOf = (slice, name) => slice.lines.find(row => row.name === name)?.total ?? 0;

	return [
		both('Came in', 'money', slice => slice.money.in),
		both('Went out', 'money', slice => slice.money.out),
		both('Left over', 'money', slice => slice.money.in - slice.money.out),
		both('Pay landed', 'pay', slice => (slice.pay.checks.length ? slice.pay.net : null), slice => slice.pay.months),
		both('Bills', 'bills', slice => sum(slice.bills, row => row.total)),
		both('Card interest', 'cards', slice => sum(slice.cards, card => card.interest)),
		both('Power (kWh)', 'home', slice => slice.power?.kwh ?? null, powerMonths),
		both('Power bills', 'home', slice => (slice.power?.billed ? slice.power.bills : null), slice => slice.power?.billed),
		both('Rent in', 'home', slice => slice.rent?.received ?? null, rentMonths),
		both("The rental's power", 'home', slice => slice.rent?.power ?? null, rentMonths),
		both('The rental nets', 'home', rentNet, rentMonths),
		...lineNames.map(name => both(name, 'lines', slice => lineOf(slice, name))),
	].filter(row => row.a != null || row.b != null);
};
