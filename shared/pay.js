// What a paycheck becomes, from its stubs: the pay, what taxes take, what you put away, what insurance costs, what
// lands, and what the employer adds on top that never shows in a bank account

const SAVING = /401|403|hsa|ira|roth|retire|pension/i;
const DAY = 864e5;

const sum = (list, pick) => list.reduce((total, each) => total + (pick(each) || 0), 0);

/** How many paychecks a year, from how long one pay period runs */
const checksPerYear = stub => {
	if (!stub.from || !stub.to) return 24;

	const days = Math.round((new Date(`${stub.to}T00:00`) - new Date(`${stub.from}T00:00`)) / DAY) + 1;

	if (days <= 8) return 52;

	if (days <= 14) return 26;

	return days <= 17 ? 24 : 12;
};

/** The account a deposit went to, by the last digits the stub shows */
const accountFor = (digits, accounts) =>
	accounts.find(name => name.match(/^\d+/)?.[0].endsWith(digits)) ?? `Account ending ${digits}`;

/**
 * @param {object[]} paystubs from readPaystub, any order
 * @param {{ accounts?: string[] }} [options] the account names transactions are imported under ("4321 Checking")
 */
export const payFacts = (paystubs, { accounts = [] } = {}) => {
	if (!paystubs.length) return null;

	const stubs = [...paystubs].sort((a, b) => a.date.localeCompare(b.date));
	const latest = stubs.at(-1);
	const perYear = checksPerYear(latest);
	const pay = latest.gross - (latest.imputed ?? 0);
	const items = [
		...latest.taxes.map(tax => ({ name: tax.name, kind: 'tax', you: tax.amount, company: 0, year: tax.year })),
		...latest.deductions.map(deduction => ({
			name: deduction.name,
			kind: SAVING.test(deduction.name) ? 'saving' : 'benefit',
			you: deduction.you,
			company: deduction.company,
			year: deduction.youYear,
			companyYear: deduction.companyYear,
		})),
	];
	const ofKind = kind => items.filter(item => item.kind === kind);
	const year = latest.date.slice(0, 4);
	const thisYear = stubs.filter(stub => stub.date.startsWith(year));

	return {
		employer: latest.employer,
		date: latest.date,
		perYear,
		pay,
		taxes: sum(ofKind('tax'), item => item.you),
		saving: sum(ofKind('saving'), item => item.you),
		benefits: sum(ofKind('benefit'), item => item.you),
		net: latest.net,
		items,
		// What the employer pays beside the paycheck: into savings (an HSA), and toward insurance
		adds: {
			saving: sum(ofKind('saving'), item => item.company),
			benefits: sum(ofKind('benefit'), item => item.company),
		},
		deposits: latest.deposits.map(deposit => ({ ...deposit, name: accountFor(deposit.account, accounts) })),
		ytd: {
			year,
			gross: latest.grossYear - sum(thisYear, stub => stub.imputed),
			net: latest.netYear,
			taxes: sum(ofKind('tax'), item => item.year),
			saving: sum(ofKind('saving'), item => item.year),
			companySaving: sum(ofKind('saving'), item => item.companyYear),
			benefits: sum(ofKind('benefit'), item => item.year),
			companyBenefits: sum(ofKind('benefit'), item => item.companyYear),
		},
		checks: stubs.map(stub => {
			const saved = stub.deductions.filter(deduction => SAVING.test(deduction.name));
			const insured = stub.deductions.filter(deduction => !SAVING.test(deduction.name));

			return {
				date: stub.date,
				gross: stub.gross - (stub.imputed ?? 0),
				net: stub.net,
				taxes: sum(stub.taxes, tax => tax.amount),
				saving: sum(saved, deduction => deduction.you),
				benefits: sum(insured, deduction => deduction.you),
				adds: sum(stub.deductions, deduction => deduction.company),
				deposits: (stub.deposits ?? []).map(deposit => ({ account: deposit.account, amount: deposit.amount })),
			};
		}),
	};
};
