import { isRevolving } from '../../shared/project';

const MAX_MONTHS = 600;

const monthsBetween = (from, to) => (to.getFullYear() - from.getFullYear()) * 12 + to.getMonth() - from.getMonth();

const addMonths = (date, months) => new Date(date.getFullYear(), date.getMonth() + months, 1);

const isoMonth = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

/**
 * Month by month from a balance: each payment pays the month's interest first and the rest comes off the balance.
 * Escrow (taxes, insurance) rides along in the payment but never touches the balance
 * @param {{ balance: number, rate: number, payment: number, escrow?: number }} debt rate is the yearly percent
 */
export const amortize = ({ balance, rate, payment, escrow = 0 }) => {
	const monthlyRate = rate / 100 / 12;
	const toLoan = payment - escrow;
	const schedule = [];
	let left = balance;

	while (left > 0.005 && schedule.length < MAX_MONTHS) {
		const interest = left * monthlyRate;
		// A payment rounded to the cent leaves a sliver at the end; the last payment takes it, as a lender's does
		const sliver = left - (toLoan - interest) < toLoan * 0.005;
		const principal = sliver ? left : toLoan - interest;

		if (principal <= 0) return { schedule, paysOff: false };

		left -= principal;
		schedule.push({ interest, principal, balance: Math.max(left, 0) });
	}

	return { schedule, paysOff: left <= 0.005 };
};

/**
 * Each debt with what its numbers lead to: this month's split of the payment, when it is paid off, and the interest
 * still to pay; a debt missing its balance, rate or payment says which, and is left out of the sums
 */
export const summarizeDebts = (debts, today) => {
	const thisMonth = new Date(today.getFullYear(), today.getMonth(), 1);

	const summarized = debts.map(debt => {
		const missing = ['balance', 'rate', 'payment'].filter(key => typeof debt[key] !== 'number');

		if (missing.length) return { ...debt, missing };

		// A card's payment mostly covers new spending, so it says nothing about payoff: the balance stands as written
		if (isRevolving(debt)) {
			const interest = debt.balance * (debt.rate / 100 / 12);

			return { ...debt, revolving: true, balanceNow: debt.balance, thisMonth: { interest, principal: 0, escrow: 0 } };
		}

		// A balance written months ago has been paid down since: run the schedule forward to now
		const asOf = debt.asOf ? new Date(`${debt.asOf}-01T00:00`) : thisMonth;
		const elapsed = Math.max(0, monthsBetween(asOf, thisMonth));
		const full = amortize(debt);
		const schedule = full.schedule.slice(elapsed);
		const [current] = schedule;

		if (!current && full.paysOff)
			return { ...debt, balanceNow: 0, paidOff: isoMonth(addMonths(asOf, full.schedule.length)) };

		const balanceNow = elapsed ? (full.schedule[elapsed - 1]?.balance ?? 0) : debt.balance;

		return {
			...debt,
			balanceNow,
			paysOff: full.paysOff,
			...(full.paysOff && {
				payoff: isoMonth(addMonths(thisMonth, schedule.length - 1)),
				monthsLeft: schedule.length,
			}),
			interestLeft: full.paysOff ? schedule.reduce((total, month) => total + month.interest, 0) : undefined,
			thisMonth: current && { interest: current.interest, principal: current.principal, escrow: debt.escrow ?? 0 },
			// Balance at the start of each year from now on, enough to draw the payoff curve
			yearly: [
				{ month: isoMonth(thisMonth), balance: balanceNow },
				...schedule
					.map((month, index) => ({ month: isoMonth(addMonths(thisMonth, index + 1)), balance: month.balance }))
					.filter((point, index, all) => point.month.endsWith('-01') || index === all.length - 1),
			],
		};
	});

	const complete = summarized.filter(debt => !debt.missing);

	return {
		debts: summarized,
		owed: complete.reduce((total, debt) => total + (debt.balanceNow ?? 0), 0),
		interestThisMonth: complete.reduce((total, debt) => total + (debt.thisMonth?.interest ?? 0), 0),
	};
};
