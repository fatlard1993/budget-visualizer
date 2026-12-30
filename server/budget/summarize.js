import { summarizeDebts } from './debts';

const sum = items => items.reduce((total, { amount }) => total + amount, 0);

const daysIn = (year, month) => new Date(year, month, 0).getDate();

const dayOf = (day, monthLength) => (day === 'last' ? monthLength : Math.min(day, monthLength));

/** Monthly totals: in, out by group, what's left, and how much of what comes in is kept */
export const totals = ({ income, groups }) => {
	const incoming = sum(income);
	const byGroup = groups.map(({ id, name, items }) => ({ id, name, amount: sum(items) }));
	const outgoing = sum(byGroup);
	const net = incoming - outgoing;

	return { income: incoming, groups: byGroup, outgoing, net, keptShare: incoming ? net / incoming : 0 };
};

/** Income added up by where it comes from, largest first */
export const incomeBySource = ({ income }) => {
	const sources = new Map();

	for (const { name, amount } of income) sources.set(name, (sources.get(name) ?? 0) + amount);

	return [...sources].map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount);
};

/**
 * The running balance through one month, starting from nothing: income and bills land on their day, a line with no
 * day of the month (a yearly charge) is set aside on the last day, and a regular cost with no day is spread evenly
 * @returns {{ days: { day: number, balance: number, events: { name: string, amount: number }[] }[], low: { day: number, balance: number } }}
 */
export const monthFlow = ({ income, groups }, { year, month }) => {
	const monthLength = daysIn(year, month);
	const days = Array.from({ length: monthLength }, (_, index) => ({ day: index + 1, events: [], spread: 0 }));

	const land = (item, sign) => {
		const day = item.day ? dayOf(item.day, monthLength) : monthLength;

		days[day - 1].events.push({ name: item.name, amount: sign * item.amount, ...(!item.day && { setAside: true }) });
	};

	for (const item of income) land(item, 1);

	for (const { items } of groups) {
		for (const item of items) {
			if (item.day || item.date || item.when) land(item, -1);
			else for (const day of days) day.spread += item.amount / monthLength;
		}
	}

	let balance = 0;
	let low = { day: 1, balance: Infinity };

	const flowed = days.map(({ day, events, spread }) => {
		balance += events.reduce((total, { amount }) => total + amount, 0) - spread;

		if (balance < low.balance) low = { day, balance };

		return { day, balance, events, spread };
	});

	return { days: flowed, low };
};

const nextDate = (month, day, today) => {
	for (const year of [today.getFullYear(), today.getFullYear() + 1]) {
		const date = new Date(year, month - 1, dayOf(day, daysIn(year, month)));

		if (date >= new Date(today.getFullYear(), today.getMonth(), today.getDate())) return date;
	}
};

/** Charges that don't come every month, by when they next land: yearly dates and listed months */
export const upcoming = ({ groups }, today) => {
	const charges = [];

	for (const { name: group, items } of groups) {
		for (const item of items) {
			const dates = item.date
				? [nextDate(item.date.month, item.date.day, today)]
				: (item.months ?? []).map(month => nextDate(month, item.day ?? 1, today));

			for (const date of dates) {
				charges.push({
					name: item.name,
					group,
					amount: item.charge?.amount ?? item.amount * (item.months ? 12 / item.months.length : 12),
					date: date.toISOString().slice(0, 10),
					daysAway: Math.round((date - new Date(today.getFullYear(), today.getMonth(), today.getDate())) / 864e5),
				});
			}
		}
	}

	return charges.sort((a, b) => a.daysAway - b.daysAway);
};

/**
 * Where the totals the file states disagree with what its lines add up to, each with the reason when it can be told:
 * a total that points at a single line instead of a section's total row
 */
export const checks = (budget, summary) => {
	const found = [];
	const near = (a, b) => Math.abs(a - b) < 0.5;
	const sectionTotal = id => (id === 'income' ? summary.income : summary.groups.find(group => group.id === id)?.amount);

	for (const line of budget.stated) {
		if (line.section === 'totals' || /non-?monthly/i.test(line.name)) continue;

		const expected = sectionTotal(line.section);

		if (expected !== undefined && /^total$/i.test(line.name) && !near(expected, line.value)) {
			found.push({
				where: `${line.section} → ${line.name}`,
				stated: line.value,
				expected,
				why: 'The lines above it add up differently',
			});
		}
	}

	const totalsTable = budget.stated.filter(line => line.section === 'totals');
	const expectations = [
		[/^income$/i, summary.income],
		[/^(outgoing|out|spending)$/i, summary.outgoing],
		[/^(total gain|gain|net|left( over)?)$/i, summary.net],
		...summary.groups.map(group => [new RegExp(`^${group.id}$`, 'i'), group.amount]),
	];

	for (const line of totalsTable) {
		const expected = expectations.find(([pattern]) => pattern.test(line.name))?.[1];

		if (expected === undefined || line.value === null || near(expected, line.value)) continue;

		const ref = line.formula?.match(/^(\w+)!B(\d+)$/);
		const refLines =
			ref && (ref[1] === 'income' ? budget.income : budget.groups.find(group => group.id === ref[1])?.items);
		const pointsAt = refLines?.find(item => item.row === Number(ref[2]));

		found.push({
			where: `Totals → ${line.name}`,
			stated: line.value,
			expected,
			why: pointsAt
				? `Its formula (${line.formula}) points at one line, ${pointsAt.name} ${pointsAt.amount}, instead of the ${ref[1]} total`
				: 'It depends on a total above that is off',
		});
	}

	return found;
};

export const summarize = (budget, today = new Date()) => {
	const summary = totals(budget);

	return {
		...summary,
		incomeBySource: incomeBySource(budget),
		flow: monthFlow(budget, { year: today.getFullYear(), month: today.getMonth() + 1 }),
		upcoming: upcoming(budget, today),
		checks: checks(budget, summary),
		debts: summarizeDebts(budget.debts ?? [], today),
		accounts: budget.accounts ?? [],
		lines: budget,
	};
};
