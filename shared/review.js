// Charges worth a second look, and where spending moved: plain functions over the ledger, shared by the Review page
// and its tests

import { isTransfer } from './ledger';

const DAY = 864e5;

const days = (a, b) => Math.round((new Date(`${b}T00:00`) - new Date(`${a}T00:00`)) / DAY);

const median = values => {
	const sorted = [...values].sort((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);

	return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

const isoDaysBefore = (today, count) => new Date(today.getTime() - count * DAY).toISOString().slice(0, 10);

const merchantKey = payee =>
	payee
		.toLowerCase()
		.replace(/[^a-z\s]/g, ' ')
		.split(/\s+/)
		.filter(Boolean)
		.slice(0, 2)
		.join(' ');

const FEE =
	/\b(overdraft|nsf|insufficient|late fee|late charge|foreign transaction|service charge|maintenance fee|atm fee|returned item|cash advance fee|annual fee)\b/i;

export const KINDS = {
	duplicate: 'Charged twice?',
	unusual: 'Bigger than usual',
	tiny: 'Tiny charge from a stranger',
	fee: 'Fee',
	priceUp: 'Price went up',
	newMerchant: 'First time here',
};

/**
 * Charges in the window worth a second look, most serious first. Each has a stable `id` (so a "looks fine" sticks), a
 * kind, how serious it is, the transactions involved, and why it was flagged. Transfers between your own accounts
 * aren't charges; interest is a cost of its own, shown elsewhere, not a flag each month
 * @param {object[]} transactions every transaction, any order
 * @param {{ today?: Date, months?: number }} [options] how far back to flag (history before that still informs)
 */
export const findFlags = (transactions, { today = new Date(), months = 6 } = {}) => {
	const from = isoDaysBefore(today, Math.round(months * 30.44));
	const charges = transactions
		.filter(transaction => transaction.amount < 0 && !isTransfer(transaction))
		.sort((a, b) => a.date.localeCompare(b.date));
	const byPayee = new Map();

	for (const charge of charges) {
		if (!byPayee.has(charge.payee)) byPayee.set(charge.payee, []);

		byPayee.get(charge.payee).push(charge);
	}

	// A merchant by the first words of its name: "Valley Farm and Fen Springfield" and "Valley Farm and Fence" are one
	const firstSeen = new Map();

	for (const charge of charges)
		if (!firstSeen.has(merchantKey(charge.payee))) firstSeen.set(merchantKey(charge.payee), charge.date);

	const flags = [];
	// A charge is flagged once, for the most telling reason: a double charge isn't also a first visit
	const flagged = new Set();
	const flag = (kind, severity, involved, why) => {
		if (involved.some(each => flagged.has(each.id))) return;

		for (const each of involved) flagged.add(each.id);

		flags.push({
			id: `${kind}:${involved
				.map(each => each.id)
				.sort()
				.join('+')}`,
			kind,
			severity,
			transactions: involved,
			why,
			date: involved.at(-1).date,
		});
	};

	for (const [payee, list] of byPayee) {
		const recent = list.filter(charge => charge.date >= from);

		if (!recent.length) continue;

		// The same amount from the same place within two days, unless that's a habit there (the same coffee most days)
		const closeAt = new Map();

		for (let index = 1; index < list.length; index++) {
			const [before, after] = [list[index - 1], list[index]];

			if (Math.abs(before.amount - after.amount) < 0.005 && days(before.date, after.date) <= 2) {
				const key = after.amount.toFixed(2);

				closeAt.set(key, [...(closeAt.get(key) ?? []), [before, after]]);
			}
		}

		for (const pairs of closeAt.values()) {
			if (pairs.length >= 3) continue;

			for (const [before, after] of pairs) {
				const amount = -after.amount;
				const gap = days(before.date, after.date);

				if (after.date < from || amount < 5) continue;

				flag(
					'duplicate',
					amount >= 50 ? 'high' : 'medium',
					[before, after],
					`${payee} charged ${amount.toFixed(2)} ${gap ? `${gap} day${gap === 1 ? '' : 's'} apart` : 'twice the same day'}`,
				);
			}
		}

		const history = list.length;

		for (const charge of recent) {
			const amount = -charge.amount;
			const before = list.filter(each => each.date < charge.date);

			if (FEE.test(`${charge.payee} ${charge.original ?? ''}`) || /^fees? & charges$/i.test(charge.category ?? '')) {
				flag('fee', 'medium', [charge], `${charge.category || 'A fee'}: money for nothing bought`);
				continue;
			}

			if (/interest charge|finance charge/i.test(`${charge.payee} ${charge.category ?? ''}`)) continue;

			if (before.length >= 5) {
				const prior = before.map(each => -each.amount).sort((a, b) => a - b);
				const typical = median(prior);
				const spread = (prior[Math.floor(prior.length * 0.9)] - prior[Math.floor(prior.length * 0.1)]) / typical;
				// A place whose charges are steady (a bill) stands out at three times usual; one whose charges always vary
				// (a store) only past twice the most it has ever charged
				const steady = spread < 1;
				const tooBig = steady
					? amount > Math.max(typical * 3, typical + 100)
					: amount > prior.at(-1) * 2 && amount >= 250;

				if (tooBig) {
					flag(
						'unusual',
						amount >= 200 ? 'high' : 'medium',
						[charge],
						steady
							? `Usually about ${typical.toFixed(2)} here, this was ${amount.toFixed(2)}`
							: `More than twice the most ever charged here (${prior.at(-1).toFixed(2)}): ${amount.toFixed(2)}`,
					);
				}
			} else if (!before.length && (firstSeen.get(merchantKey(payee)) ?? charge.date) >= charge.date) {
				if (amount < 2)
					flag('tiny', 'high', [charge], 'Tiny charges from somewhere new are how stolen card numbers get tested');
				else if (amount >= 75)
					flag('newMerchant', amount >= 300 ? 'medium' : 'low', [charge], `First charge ever from ${payee}`);
			}
		}

		// A regular charge that costs more than it used to: the latest against the ones before it
		if (history >= 4 && recent.length) {
			const latest = list.at(-1);
			const earlier = list.slice(-7, -1).map(each => -each.amount);
			const typical = median(earlier);
			const regular = earlier.every(amount => Math.abs(amount - typical) <= typical * 0.05);

			if (regular && -latest.amount > typical * 1.1 && -latest.amount - typical >= 1 && latest.date >= from) {
				flag('priceUp', 'low', [latest], `Was ${typical.toFixed(2)}, now ${(-latest.amount).toFixed(2)}`);
			}
		}
	}

	const order = { high: 0, medium: 1, low: 2 };

	return flags.sort((a, b) => order[a.severity] - order[b.severity] || b.date.localeCompare(a.date));
};

/**
 * Where spending moved: each category's (or whatever `labelOf` names, such as a budget line) monthly average over the
 * last few whole months against the same months a year before, biggest changes first
 */
export const comparedWithLastYear = (
	transactions,
	months,
	labelOf = transaction => transaction.category || 'Uncategorized',
) => {
	const lastYear = new Set(months.map(month => `${Number(month.slice(0, 4)) - 1}${month.slice(4)}`));
	const now = new Set(months);
	const totals = new Map();

	for (const transaction of transactions) {
		if (transaction.amount >= 0 || isTransfer(transaction)) continue;

		const month = transaction.date.slice(0, 7);
		const which = now.has(month) ? 'now' : lastYear.has(month) && 'then';

		if (!which) continue;

		const category = labelOf(transaction);
		const entry = totals.get(category) ?? { category, now: 0, then: 0 };

		entry[which] -= transaction.amount / months.length;
		totals.set(category, entry);
	}

	return [...totals.values()]
		.map(entry => ({ ...entry, change: entry.now - entry.then }))
		.sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
};
