import { describe, expect, test } from 'bun:test';

import { readPaypalStatement } from '../server/transactions/paypal';

import { counterpartyOf } from './counterparties';
import { isPeerOrCash, isTransfer } from './ledger';
import { withPaypal } from './paypal';

const statement = [
	'     ACCOUNT STATEMENTS',
	'      Statement Period              PayPal Account ID',
	'     ACCOUNT ACTIVITY',
	'     DATE               DESCRIPTION                                                   CURRENCY               AMOUNT                   FEES                     TOTAL*',
	"     12/10/2025         Mobile Payment: Valley small engines                          USD                    -250.00                  0.00                     -250.00",
	'                         CORNER CREDIT UNION -',
	'                         Checking x-4321                250.00',
	'     08/05/2025         Mobile Payment: Kim Doe                                       USD                    -500.00                  0.00                     -500.00',
].join('\n');

describe('readPaypalStatement', () => {
	test("reads each payment: the day, who, the amount, and the bank account that paid it", () => {
		expect(readPaypalStatement(statement).map(({ id, ...entry }) => entry)).toEqual([
			{ date: '2025-12-10', kind: 'Mobile Payment', name: 'Valley small engines', amount: -250, bank: '4321' },
			{ date: '2025-08-05', kind: 'Mobile Payment', name: 'Kim Doe', amount: -500 },
		]);
	});

	test('is null for anything else', () => {
		expect(readPaypalStatement('EARNINGS STATEMENT')).toBeNull();
	});
});

describe('withPaypal', () => {
	const entries = readPaypalStatement(statement);
	const [engines, kim] = withPaypal(
		[
			{ id: 'a', date: '2025-12-12', amount: -250, payee: 'PayPal Instant Transfer', original: 'PAYPAL INSTANT TRANSFER', category: 'Transfer', account: '4321 Checking' },
			{ id: 'b', date: '2025-08-06', amount: -500, payee: 'PayPal', original: 'PAYPAL 250805PPABCD', category: 'Shopping', account: '4321 Checking' },
		],
		entries,
	);

	test('names the bank line after who was paid, a few days after PayPal sent it', () => {
		expect(engines.payee).toBe('PayPal: Valley small engines');
		expect(kim).toMatchObject({ payee: 'PayPal: Kim Doe', category: 'Shopping' });
	});

	test('counts it as money gone, not a transfer: to a person, or a business when it is one', () => {
		expect(isTransfer(engines)).toBe(false);
		expect(isPeerOrCash(kim)).toBe(true);
		expect(counterpartyOf(kim)).toMatchObject({ name: 'Kim Doe', person: true });
		expect(counterpartyOf(engines).person).toBe(false);
	});
});
