const DAY = 864e5;

const round = number => Math.round(number * 100) / 100;

/**
 * Each retirement plan's history added up: what you and your employer put in (Roth apart), dividends, fees, realized
 * gains, contributions by year, the shares held in each fund, the recent monthly pace, and whether contributions have
 * stopped. The history has no prices, so what the shares are worth today isn't known from it
 * @param {object[]} entries plan history rows, oldest first
 */
export const summarizeInvestments = (entries, today = new Date()) => {
	const plans = new Map();

	for (const entry of entries) {
		if (!plans.has(entry.plan)) plans.set(entry.plan, []);

		plans.get(entry.plan).push(entry);
	}

	return [...plans].map(([plan, rows]) => {
		const sum = filter => round(rows.filter(filter).reduce((total, row) => total + row.amount, 0));
		const contributions = rows.filter(row => row.type === 'Contribution');
		const isEmployer = row => /employer/i.test(row.by ?? '') || /match|employer/i.test(row.source ?? '');
		const isRoth = row => /roth/i.test(row.source ?? '');
		const years = new Map();

		for (const row of contributions) {
			const year = row.date.slice(0, 4);
			const totals = years.get(year) ?? { year, you: 0, employer: 0 };

			totals[isEmployer(row) ? 'employer' : 'you'] += row.amount;
			years.set(year, totals);
		}

		const shares = new Map();
		const invested = new Map();

		for (const row of rows.filter(each => each.investment)) {
			shares.set(row.investment, (shares.get(row.investment) ?? 0) + row.shares);

			// A history without share counts (Betterment's) still says how many dollars went into each fund
			if (row.type === 'Trade') invested.set(row.investment, (invested.get(row.investment) ?? 0) + row.amount);
		}

		const last = contributions.at(-1)?.date;
		const recentFrom = last && new Date(new Date(`${last}T00:00`) - 182 * DAY).toISOString().slice(0, 10);
		const recent = contributions.filter(row => row.date > recentFrom);
		// The months those contributions cover: first to last, plus the gap one more paycheck would take, so an account
		// a few months old isn't averaged over six
		const paydays = [...new Set(recent.map(row => row.date))];
		const gaps = paydays
			.slice(1)
			.map((day, index) => (new Date(`${day}T00:00`) - new Date(`${paydays[index]}T00:00`)) / DAY);
		const span = paydays.length ? (new Date(`${paydays.at(-1)}T00:00`) - new Date(`${paydays[0]}T00:00`)) / DAY : 0;
		const spanMonths = Math.max(
			1,
			(span + (gaps.length ? gaps.sort((a, b) => a - b)[Math.floor(gaps.length / 2)] : 30)) / 30.44,
		);

		return {
			plan,
			from: rows[0].date,
			to: rows.at(-1).date,
			you: sum(row => row.type === 'Contribution' && !isEmployer(row)),
			roth: sum(row => row.type === 'Contribution' && !isEmployer(row) && isRoth(row)),
			employer: sum(row => row.type === 'Contribution' && isEmployer(row)),
			dividends: sum(row => row.type === 'Dividend'),
			interest: sum(row => row.type === 'Interest'),
			spent: sum(row => row.type === 'Spending'),
			// An account whose history carries its balance (an HSA's does) says what it holds; a fund history can't
			// (the history lists newest first, so on the last day the line nearest the top is the balance now)
			balance: rows
				.filter(row => typeof row.balance === 'number' && row.date === rows.at(-1).date)
				.sort((a, b) => a.order - b.order)[0]?.balance,
			fees: sum(row => row.type === 'Fees'),
			gains: sum(row => /gain|loss/i.test(row.type)),
			carriedIn: sum(row => /balance forward/i.test(row.type)),
			// Trades move money already counted into funds; counting them too would count it twice
			net: sum(row => row.type !== 'Trade'),
			byYear: [...years.values()].map(year => ({ ...year, you: round(year.you), employer: round(year.employer) })),
			holdings: [...shares]
				.map(([investment, held]) => ({
					investment,
					shares: round(held * 1000) / 1000,
					...(invested.has(investment) && { invested: round(invested.get(investment)) }),
				}))
				.filter(holding => Math.abs(holding.shares) >= 0.001 || Math.abs(holding.invested ?? 0) >= 0.01)
				.sort((a, b) => b.shares - a.shares || (b.invested ?? 0) - (a.invested ?? 0)),
			lastContribution: last,
			// Up to six months back from the last contribution, as a monthly pace
			monthly: {
				you: round(recent.filter(row => !isEmployer(row)).reduce((total, row) => total + row.amount, 0) / spanMonths),
				employer: round(recent.filter(isEmployer).reduce((total, row) => total + row.amount, 0) / spanMonths),
			},
			stopped: Boolean(last) && (today - new Date(`${last}T00:00`)) / DAY > 45,
		};
	});
};
