// Saving through work or paying down debt: what a dollar put in through payroll really costs out of take-home, and
// which of the two a dollar does more in

/** Social Security and Medicare: what an HSA through payroll skips and a 401k doesn't */
export const PAYROLL_TAX = 7.65;

const isHsa = name => /hsa/i.test(name);

/** What a dollar through payroll costs out of take-home: income tax comes back on both, payroll tax only on an HSA */
export const takeHomeCost = (name, bracket) => 1 - bracket / 100 - (isHsa(name) ? PAYROLL_TAX / 100 : 0);

/**
 * Each plan the paystub pays into, with what it gets now and what the levers make it, and the take-home that frees
 * @param {object[]} accounts from startingPoint
 * @param {Record<string, number>} [payroll] a monthly amount per plan, from the levers
 * @param {number} [bracket] federal income tax bracket, %
 */
export const payrollShift = (accounts, payroll = {}, bracket = 22) =>
	accounts
		.filter(account => account.paystub)
		.map(account => {
			const now = payroll[account.name] ?? account.contribution;

			return {
				name: account.name,
				was: account.contribution,
				now,
				match: account.match,
				takeHome: (account.contribution - now) * takeHomeCost(account.name, bracket),
			};
		});

/**
 * Whether work matches what goes into a retirement plan (an HSA's money from work comes either way, so it isn't one):
 * the biggest match, or 'none' when a paystub or a typed 0 says so, or 'unknown' when nothing does
 * @param {object[]} accounts from startingPoint
 * @returns {{ answer: 'match' | 'none' | 'unknown' | 'no plan', name?: string, match?: number }}
 */
export const workMatch = accounts => {
	const plans = accounts.filter(account => account.kind === 'retirement' && !isHsa(account.name));
	const [best] = plans.filter(plan => plan.matchSeen > 0).sort((a, b) => b.matchSeen - a.matchSeen);

	if (best) return { answer: 'match', name: best.name, match: best.matchSeen };

	// An IRA is yours alone: work never matches one
	const throughWork = plans.filter(plan => !/\bira\b/i.test(plan.name));

	if (!throughWork.length) return { answer: 'no plan' };

	const known = throughWork.find(plan => plan.matchSeen === 0);

	return known ? { answer: 'none', name: known.name } : { answer: 'unknown', name: throughWork[0].name };
};

/**
 * Through work or toward the debt, for one plan: a 401k's tax break only waits (you can put more in later, when the
 * debt is gone, as long as there's room under the limit), so it comes down to the debt's rate against growth; an HSA's
 * break is kept for good when it's spent on medical, a head start the debt's rate overtakes in `breakEven` years
 * @param {{ name: string, match?: number, debtRate: number, growth: number, bracket: number }} options
 */
export const throughWorkOrDebt = ({ name, match = 0, debtRate, growth, bracket }) => {
	const cost = takeHomeCost(name, bracket);
	const headStart = (1 / cost - 1) * 100;

	// The head start comes once; the debt's rate comes every year it's carried. Spent on medical before they cross, the
	// HSA wins; left to sit, the debt does
	if (isHsa(name)) {
		const yearly = Math.log((1 + debtRate / 100) / (1 + growth / 100));
		const breakEven = yearly > 0 ? Math.log(1 / cost) / yearly : Infinity;

		return { cost, headStart, breakEven, better: breakEven === Infinity ? 'work' : 'spend', why: 'headStart' };
	}

	if (match > 0) return { cost, headStart, better: 'work', why: 'match' };

	return { cost, headStart, better: debtRate > growth ? 'debt' : 'work', why: 'rate' };
};
