import { describe, expect, test } from 'bun:test';

import { payFacts } from './pay';

const stub = (date, extra = {}) => ({
	id: date,
	employer: 'Corner Market',
	date,
	from: `${date.slice(0, 8)}01`,
	to: `${date.slice(0, 8)}15`,
	gross: 4005,
	grossYear: 8010,
	imputed: 5,
	net: 2950,
	netYear: 5900,
	taxes: [{ name: 'Federal income tax', amount: 700, year: 1400 }],
	deductions: [
		{ name: 'HSA', you: 100, company: 50, youYear: 200, companyYear: 100 },
		{ name: 'Medical', you: 50, company: 600, youYear: 100, companyYear: 1200 },
		{ name: '401K', you: 200, company: 0, youYear: 400, companyYear: 0 },
	],
	deposits: [
		{ account: '321', amount: 2750 },
		{ account: '999', amount: 200 },
	],
	...extra,
});

describe('payFacts', () => {
	const facts = payFacts([stub('2026-09-15'), stub('2026-08-15')], { accounts: ['4321 Checking', '8765 Savings'] });

	test('splits the latest paycheck into taxes, saving, insurance and take-home', () => {
		expect(facts).toMatchObject({ perYear: 24, pay: 4000, taxes: 700, saving: 300, benefits: 50, net: 2950 });
		expect(facts.pay - facts.taxes - facts.saving - facts.benefits).toBe(facts.net);
	});

	test('counts what the employer adds beside the paycheck', () => {
		expect(facts.adds).toEqual({ saving: 50, benefits: 600 });
	});

	test('names the accounts the take-home lands in, by their last digits', () => {
		expect(facts.deposits.map(deposit => deposit.name)).toEqual(['4321 Checking', 'Account ending 999']);
	});

	test('totals the year so far, imputed pay aside', () => {
		expect(facts.ytd).toMatchObject({ year: '2026', gross: 8000, taxes: 1400, saving: 600, companySaving: 100 });
		expect(facts.checks.map(check => check.date)).toEqual(['2026-08-15', '2026-09-15']);
	});

	test('is null without paystubs', () => {
		expect(payFacts([])).toBeNull();
	});
});
