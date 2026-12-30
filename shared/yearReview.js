// A year in review: where every dollar came from and went, month by month, by category and place, the biggest
// charges, the one-time projects, the people money went to, and how it compares with the year before

import { counterpartyOf } from './counterparties';
import { isPeerOrCash, isTransfer } from './ledger';
import { payeeKey } from './payee';

const pad = number => String(number).padStart(2, '0');

const monthsBetween = (from, to) => {
	const months = [];
	const [year, month] = from.split('-').map(Number);

	for (let index = 0; ; index++) {
		const date = new Date(year, month - 1 + index, 1);
		const key = `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;

		if (key > to) return months;

		months.push(key);
	}
};

/** Refunds come off what was spent rather than counting as money coming in */
const isRefund = transaction => /^(returned purchase|refund)/i.test(transaction.category ?? '');

const sum = list => list.reduce((total, each) => total + each, 0);

/** The value seen most in a list */
const mostOf = list => {
	const counts = new Map();

	for (const each of list) counts.set(each, (counts.get(each) ?? 0) + 1);

	return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
};

/**
 * The span a pick covers: a calendar year (`2025`), or the twelve whole months before this one (`last12`)
 * @param {string} pick
 * @param {Date} today
 */
export const yearSpan = (pick, today = new Date()) => {
	// Anything but a year reads as the last 12 months, rather than a span with no end
	if (!/^\d{4}$/.test(pick ?? '')) pick = 'last12';

	if (pick === 'last12') {
		const end = new Date(today.getFullYear(), today.getMonth() - 1, 1);
		const start = new Date(end.getFullYear(), end.getMonth() - 11, 1);
		const from = `${start.getFullYear()}-${pad(start.getMonth() + 1)}`;
		const to = `${end.getFullYear()}-${pad(end.getMonth() + 1)}`;

		return { pick, from, to, months: monthsBetween(from, to), label: 'The last 12 months' };
	}

	const thisYear = String(today.getFullYear());
	const to = pick === thisYear ? `${thisYear}-${pad(today.getMonth() + 1)}` : `${pick}-12`;

	return { pick, from: `${pick}-01`, to, months: monthsBetween(`${pick}-01`, to), label: pick === thisYear ? `${pick} so far` : pick };
};

/** The same span a year earlier */
const yearBefore = span => {
	const back = month => `${Number(month.slice(0, 4)) - 1}${month.slice(4)}`;

	return { from: back(span.from), to: back(span.to) };
};

const totalsOf = transactions => {
	const spent = transactions.filter(transaction => transaction.amount < 0);
	const refunds = transactions.filter(transaction => transaction.amount > 0 && isRefund(transaction));
	const income = transactions.filter(transaction => transaction.amount > 0 && !isRefund(transaction));
	const out = -sum(spent.map(transaction => transaction.amount)) - sum(refunds.map(transaction => transaction.amount));
	const came = sum(income.map(transaction => transaction.amount));

	return { in: came, out, net: came - out, kept: came > 0 ? (came - out) / came : null };
};

/** Group by a key, adding up what was spent; the name shown is the one seen most */
const groupSpending = (transactions, keyOf, nameOf) => {
	const groups = new Map();

	for (const transaction of transactions) {
		const key = keyOf(transaction);
		const group = groups.get(key) ?? { key, amount: 0, count: 0, names: new Map(), transactions: [] };

		group.amount -= transaction.amount;
		group.count++;
		group.names.set(nameOf(transaction), (group.names.get(nameOf(transaction)) ?? 0) + 1);
		group.transactions.push(transaction);
		groups.set(key, group);
	}

	return [...groups.values()]
		.map(({ names, ...group }) => ({
			...group,
			name: [...names].sort((a, b) => b[1] - a[1])[0][0],
			ids: group.transactions.map(transaction => transaction.id),
		}))
		.sort((a, b) => b.amount - a.amount);
};

/**
 * @param {object[]} transactions every transaction, labels applied
 * @param {{ pick?: string, today?: Date, people?: object[], events?: object[] }} [options]
 */
export const yearReview = (
	transactions,
	{ pick = 'last12', today = new Date(), people = [], events = [] } = {},
) => {
	const span = yearSpan(pick, today);
	const before = yearBefore(span);
	const within = (transaction, range) => {
		const month = transaction.date.slice(0, 7);

		return month >= range.from && month <= range.to && !isTransfer(transaction);
	};
	const year = transactions.filter(transaction => within(transaction, span));
	const previous = transactions.filter(transaction => within(transaction, before));
	const spending = year.filter(transaction => transaction.amount < 0);
	const refunds = year.filter(transaction => transaction.amount > 0 && isRefund(transaction));
	// Money to people the bank files as a transfer reads as what it is
	const categoryOf = transaction =>
		isPeerOrCash(transaction) && /^(transfer|venmo paid|cash)$/i.test(transaction.category ?? 'transfer')
			? 'Venmo, Zelle & cash'
			: transaction.category || 'Uncategorized';
	const previousByCategory = new Map(
		groupSpending(
			previous.filter(transaction => transaction.amount < 0),
			categoryOf,
			categoryOf,
		).map(group => [group.key, group.amount]),
	);
	const refundsBy = new Map();

	for (const refund of refunds) refundsBy.set(categoryOf(refund), (refundsBy.get(categoryOf(refund)) ?? 0) + refund.amount);

	const totals = totalsOf(year);
	const categories = groupSpending(spending, categoryOf, categoryOf).map(({ transactions: list, ...group }) => {
		const amount = group.amount - (refundsBy.get(group.key) ?? 0);

		return {
			...group,
			amount,
			share: totals.out > 0 ? amount / totals.out : 0,
			previous: previousByCategory.get(group.key) ?? 0,
			months: span.months.map(month =>
				-sum(list.filter(transaction => transaction.date.startsWith(month)).map(transaction => transaction.amount)),
			),
			places: groupSpending(
				list,
				transaction => payeeKey(transaction.payee) || transaction.payee,
				transaction => transaction.payee,
			)
				.slice(0, 10)
				.map(({ transactions: _, ...place }) => place),
		};
	});
	const paid = groupSpending(
		// Cash out of an ATM went somewhere, but not to anyone named
		year.filter(transaction => {
			const other = counterpartyOf(transaction, people);

			return other.person && !other.unnamed;
		}),
		transaction => counterpartyOf(transaction, people).name,
		transaction => counterpartyOf(transaction, people).name,
	);

	return {
		span,
		totals,
		previous: previous.length ? totalsOf(previous) : null,
		months: span.months.map(month => {
			const these = year.filter(transaction => transaction.date.startsWith(month));

			return { month, ...totalsOf(these), ids: these.filter(transaction => transaction.amount < 0).map(transaction => transaction.id) };
		}),
		// What each headline number is made of
		ids: {
			in: year.filter(transaction => transaction.amount > 0 && !isRefund(transaction)).map(transaction => transaction.id),
			out: [...spending, ...refunds].map(transaction => transaction.id),
		},
		categories,
		places: groupSpending(
			spending,
			transaction => payeeKey(transaction.payee) || transaction.payee,
			transaction => transaction.payee,
		)
			.slice(0, 20)
			.map(({ transactions: list, ...place }) => ({ ...place, category: mostOf(list.map(categoryOf)) })),
		// The house payment every month would fill the list: the biggest charges are everything else
		biggest: spending
			.filter(transaction => !transaction.once && !/mortgage/i.test(transaction.category ?? ''))
			.sort((a, b) => a.amount - b.amount)
			.slice(0, 15),
		once: spending.filter(transaction => transaction.once).sort((a, b) => a.amount - b.amount),
		income: groupSpending(
			year.filter(transaction => transaction.amount > 0 && !isRefund(transaction)),
			transaction => payeeKey(transaction.payee) || transaction.payee,
			transaction => transaction.payee,
		)
			.slice(0, 10)
			.map(({ transactions: _, ...source }) => ({ ...source, amount: -source.amount })),
		people: paid
			.map(({ transactions: list, ...person }) => ({
				...person,
				sent: -sum(list.filter(transaction => transaction.amount < 0).map(transaction => transaction.amount)),
				received: sum(list.filter(transaction => transaction.amount > 0).map(transaction => transaction.amount)),
			}))
			.sort((a, b) => b.sent - a.sent)
			.slice(0, 15),
		interest: -sum(
			spending.filter(transaction => /interest|finance charge/i.test(`${transaction.category} ${transaction.payee}`)).map(transaction => transaction.amount),
		),
		events: events.filter(event => event.date.slice(0, 7) >= span.from && event.date.slice(0, 7) <= span.to),
	};
};
