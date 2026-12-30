// A house you rent out: who lived there and when, what they owed against what came in, and what its power cost, so
// what it really nets shows month by month

import { assignTransactions } from './actuals';
import { counterpartyOf } from './counterparties';
import { isTransfer } from './ledger';

const pad = number => String(number).padStart(2, '0');

const monthsBetween = (first, last) => {
	const months = [];
	let [year, month] = first.split('-').map(Number);

	while (`${year}-${pad(month)}` <= last) {
		months.push(`${year}-${pad(month)}`);
		month += 1;

		if (month > 12) [year, month] = [year + 1, 1];
	}

	return months;
};

/** Whose names a stay's payments come under: its people, or failing that the names in its own ("Kim & Jo Doe") */
const namesOf = tenant =>
	(tenant.people?.length ? tenant.people : tenant.name.split(/\s*(?:&|and|,)\s*/)).map(name => name.toLowerCase());

/**
 * @param {object} options
 * @param {object[]} options.tenants each `{ name, people, house, from, to, rent }`
 * @param {object[]} options.transactions the ledger
 * @param {object[]} [options.people]
 * @param {object | null} [options.power] from powerFacts, for what the house's meter cost
 * @param {string} [options.house]
 * @param {object[]} [options.lines] budget lines; a `rentalShare` (percent) puts that part of the line's charges on the house
 * @param {object[]} [options.loads] loadEstimate rows; a `rentalShare` puts that part of a load on another meter (the
 *   well pump) on the house
 * @param {string} [options.since] when the place became yours, so the empty months before the first stay count
 * @param {string} [options.today]
 */
// What marks a payment as rent: a house alone (a stray mark beside it, "🏠:", is fine; "🏠 paint" is for paint), or the word rent
const RENT_NOTE = /^\s*(🏠|🏡)[\s\p{P}]*$|\brent\b/iu;

/**
 * Whether money from a tenant is rent, not money back for something else (gas, groceries, a bill they shared): marked
 * with a house or the word rent, or with no note and at least half a month's rent
 */
export const isRent = (transaction, rent) => {
	const note = (transaction.venmo?.note ?? transaction.note ?? '').trim();

	if (!rent) return true;

	return note ? RENT_NOTE.test(note) : transaction.amount >= rent / 2;
};

export const rentalFacts = ({
	tenants,
	transactions,
	people = [],
	power = null,
	house = 'Little house',
	lines = [],
	loads = [],
	since = '',
	today = new Date().toISOString().slice(0, 10),
}) => {
	const stays = tenants
		.filter(tenant => (tenant.house || 'Little house') === house && tenant.from)
		.sort((a, b) => a.from.localeCompare(b.from));

	if (!stays.length) return null;

	const thisMonth = today.slice(0, 7);
	const first = since && since.slice(0, 7) < stays[0].from.slice(0, 7) ? since.slice(0, 7) : stays[0].from.slice(0, 7);
	const months = monthsBetween(first, thisMonth);
	const meterShare = power?.fit && power.meters.length ? power.fit.base / power.meters.length : 0;
	const powerByMonth = new Map(
		(power?.months ?? [])
			.filter(month => month.meters[house] != null)
			.map(month => [month.month, (month.meters[house] ?? 0) * (power.fit?.rate ?? 0) + meterShare]),
	);

	const facts = stays.map(stay => {
		const names = namesOf(stay);
		const last = (stay.to || today).slice(0, 7);
		const span = monthsBetween(stay.from.slice(0, 7), last < thisMonth ? last : thisMonth);
		const payments = transactions.filter(transaction => {
			if (isTransfer(transaction) || transaction.amount <= 0) return false;

			const month = transaction.date.slice(0, 7);

			if (month < span[0] || month > span.at(-1)) return false;

			const who = counterpartyOf(transaction, people);

			return who.person && !who.unnamed && names.includes(who.name.toLowerCase()) && isRent(transaction, stay.rent);
		});
		const received = payments.reduce((total, payment) => total + payment.amount, 0);
		const owed = (stay.rent || 0) * span.length;

		return {
			...stay,
			months: span.length,
			ongoing: !stay.to,
			owed,
			received,
			short: Math.max(0, owed - received),
			payments,
		};
	});

	// What the house cost beyond its power: charges whose note names the house (a dump run, a repair, its water heater)
	const named = new RegExp(`\\b${house.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
	const aboutHouse = transaction => !isTransfer(transaction) && named.test(`${transaction.note ?? ''} ${transaction.payee ?? ''}`);
	const costs = transactions.filter(transaction => transaction.amount < 0 && aboutHouse(transaction));
	const costIn = month => -costs.filter(transaction => transaction.date.startsWith(month)).reduce((total, transaction) => total + transaction.amount, 0);

	// Its share of what the houses share: bills on the big house's side (the internet, the well) and loads on the big
	// house's meter that serve both (the well pump)
	const sharedLines = lines.filter(line => Number(line.rentalShare) > 0);
	const byLine = sharedLines.length
		? assignTransactions(
				transactions.filter(transaction => transaction.amount < 0 && !isTransfer(transaction) && !aboutHouse(transaction)),
				lines,
			)
		: new Map();
	const sharedCharges = sharedLines.flatMap(line =>
		(byLine.get(line.id) ?? []).map(transaction => ({ ...transaction, share: -transaction.amount * (Number(line.rentalShare) / 100), whole: Number(line.rentalShare) >= 100, line: line.name })),
	);
	// An empty house uses none of what's shared, only what's all its own (its septic)
	const sharedIn = (month, lived) =>
		sharedCharges.filter(charge => charge.date.startsWith(month) && (lived || charge.whole)).reduce((total, charge) => total + charge.share, 0);
	const sharedLoads = loads.filter(load => Number(load.rentalShare) > 0 && load.meter !== house);
	const winterMonth = month => ['11', '12', '01', '02', '03'].includes(month.slice(5));
	const loadShareIn = month =>
		sharedLoads.reduce((total, load) => total + (winterMonth(month) ? load.winterCost : load.summerCost) * (Number(load.rentalShare) / 100), 0);

	const timeline = months.map(month => {
		const living = facts.filter(stay => month >= stay.from.slice(0, 7) && month <= (stay.to || today).slice(0, 7));

		return {
			month,
			tenants: living.map(stay => stay.name),
			owed: living.reduce((total, stay) => total + (stay.rent || 0), 0),
			received: facts.reduce(
				(total, stay) =>
					total +
					stay.payments
						.filter(payment => payment.date.startsWith(month))
						.reduce((sum, payment) => sum + payment.amount, 0),
				0,
			),
			power: powerByMonth.has(month) ? powerByMonth.get(month) + (living.length ? loadShareIn(month) : 0) : null,
			shared: sharedIn(month, living.length > 0),
			costs: costIn(month),
		};
	});
	const powered = timeline.filter(month => month.power != null);
	const lastYear = timeline.filter(month => month.month < thisMonth).slice(-12);

	return {
		house,
		stays: facts,
		timeline,
		owed: facts.reduce((total, stay) => total + stay.owed, 0),
		received: facts.reduce((total, stay) => total + stay.received, 0),
		power: powered.reduce((total, month) => total + month.power, 0),
		powerMonths: powered.length,
		costs,
		sharedCharges,
		sharedLines: sharedLines.map(line => ({ name: line.name, share: Number(line.rentalShare) })),
		sharedLoads: sharedLoads.map(load => ({ name: load.name, share: Number(load.rentalShare) })),
		lastYear: {
			months: lastYear.length,
			owed: lastYear.reduce((total, month) => total + month.owed, 0),
			received: lastYear.reduce((total, month) => total + month.received, 0),
			power: lastYear.reduce((total, month) => total + (month.power ?? 0), 0),
			costs: lastYear.reduce((total, month) => total + month.costs, 0),
			shared: lastYear.reduce((total, month) => total + month.shared, 0),
		},
	};
};
