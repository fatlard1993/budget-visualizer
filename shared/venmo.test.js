import { describe, expect, it } from 'bun:test';

import { readVenmoStatement } from '../server/transactions/venmo';

import { withVenmo } from './venmo';

const statement = [
	'Account Statement - (@someone) ,,,,,,,,,,,,,,,,,,,,,',
	'Account Activity,,,,,,,,,,,,,,,,,,,,,',
	',ID,Datetime,Type,Status,Note,From,To,Amount (total),Amount (tip),Amount (tax),Amount (fee),Tax Rate,Tax Exempt,Funding Source,Destination,Beginning Balance,Ending Balance',
	',,,,,,,,,,,,,,,,$5.00,',
	',1000000000000000001,2026-06-10T12:00:00,Payment,Complete,🚲,Pat Doe,Jo Smith,"- $1,500.00",,0,,0,,Boeing Employees Credit Union (BECU) - Personal Checking *4321,,,',
	',1000000000000000002,2026-07-04T12:00:00,Payment,Complete,🏠,Sam Lee,Pat Doe,+ $300.00,,0,,0,,,Venmo balance,,',
	',5AB00000CD000000E,2026-07-07T12:00:00,Payment,Complete,🍻,Pat Doe,Jo Smith,- $50.5,,0,,0,,,,,',
	',1000000000000000004,2026-07-12T12:00:00,Standard Transfer,Issued,,,,- $249.5,,,,,,,BECU - Personal Online Banking *4321,,',
	',,,,,,,,,,,,,,,,,$5.00,"In case of errors',
	'  call us"',
].join('\n');

describe('readVenmoStatement', () => {
	it('reads payments and transfers, whose they are and who the other person was', () => {
		const entries = readVenmoStatement(statement);

		expect(entries.map(entry => [entry.person, entry.amount, entry.fromBank, entry.type])).toEqual([
			['Jo Smith', -1500, true, 'payment'],
			['Sam Lee', 300, false, 'payment'],
			['Jo Smith', -50.5, false, 'payment'],
			['', -249.5, false, 'transfer'],
		]);
		expect(entries[0]).toMatchObject({ owner: 'Pat Doe', note: '🚲', bank: '4321', date: '2026-06-10' });
	});

	it("knows whose statement it is when one person is on every line, by which way the money went", () => {
		const header = statement.split('\n').slice(0, 4);
		const tied = [
			...header,
			',1000000000000000005,2026-10-05T10:00:00,Payment,Complete,🍕,Jo Smith,Pat Doe,+ $200.00,,0,,0,,,Venmo balance,,',
			',1000000000000000006,2026-10-12T10:00:00,Payment,Complete,🍺,Pat Doe,Jo Smith,- $40.00,,0,,0,,,,,',
		].join('\n');

		expect(readVenmoStatement(tied).map(entry => [entry.owner, entry.person])).toEqual([
			['Pat Doe', 'Jo Smith'],
			['Pat Doe', 'Jo Smith'],
		]);
	});

	it('is not fooled by a bank export', () => {
		expect(readVenmoStatement('Date,Description,Amount\n1/1/26,Coffee,-4')).toBeNull();
	});
});

describe('withVenmo', () => {
	const bank = [
		{ id: 'b1', date: '2026-06-12', account: '4321 Checking', payee: 'Transfer to Venmo', amount: -1500 },
		{ id: 'b2', date: '2026-07-13', account: '4321 Checking', payee: 'Transfer from Venmo', amount: 249.5 },
		{ id: 'b3', date: '2026-07-20', account: '4321 Checking', payee: 'Safeway', amount: -20 },
	];
	const ledger = withVenmo(bank, readVenmoStatement(statement));

	it('names the bank line a payment came from, without adding it twice', () => {
		expect(ledger.find(transaction => transaction.id === 'b1').payee).toBe('Venmo: Jo Smith 🚲');
		expect(ledger.filter(transaction => transaction.amount === -1500)).toHaveLength(1);
	});

	it("adds what moved through the Venmo balance, and makes the balance's trip to the bank a transfer", () => {
		const venmo = ledger.filter(transaction => transaction.account === 'Venmo');

		expect(venmo.map(transaction => [transaction.payee, transaction.amount])).toEqual([
			['Venmo: Sam Lee 🏠', 300],
			['Venmo: Jo Smith 🍻', -50.5],
			['Venmo balance to bank', -249.5],
		]);
		expect(ledger.find(transaction => transaction.id === 'b2').household).toBe(true);
	});
});

describe('withVenmo, within the household', () => {
	it('makes Venmo between the household, and the bank line on its other side, a transfer', () => {
		const entries = [
			{ id: 'v1', owner: 'Pat Doe', date: '2026-07-03', type: 'payment', person: 'Kim Doe', note: '🏠', amount: 800 },
		];
		const bank = [{ id: 'k1', date: '2026-07-02', account: '5678 Checking', payee: 'Transfer to Venmo', amount: -800 }];
		const ledger = withVenmo(bank, entries, ['Kim Doe']);

		expect(ledger.every(transaction => transaction.household)).toBe(true);
	});
});

describe('withVenmo, paid by debit card', () => {
	it("finds the bank line by the card's last four in its description", () => {
		const entries = [
			{
				id: 'v1',
				owner: 'Kim Doe',
				date: '2025-12-01',
				type: 'payment',
				person: 'Jo Smith',
				note: '🏠',
				amount: -350,
				fromBank: true,
				bank: '9012',
			},
		];
		const bank = [
			{
				id: 'k1',
				date: '2025-12-02',
				account: '5678 Checking',
				payee: 'Transfer to Venmo',
				original: 'VENMO PAYMENT - Card Ending In 9012',
				amount: -350,
			},
		];

		expect(withVenmo(bank, entries)[0].payee).toBe('Venmo: Jo Smith 🏠');
	});
});
