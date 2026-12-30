import { describe, expect, test } from 'bun:test';

import { readPaystub } from './paystub';

const pad = (left, right, width = 70) => `${left.padEnd(width)}${right}`;

// Two tables side by side, a wrapped deduction name, and a summary on the right, as pdftotext -layout lays them out
const stub = [
	'    EARNINGS STATEMENT',
	pad('          EMPLOYER:', 'ADVICE OF DEPOSIT'),
	'          Corner Market, Inc',
	pad('', 'PAY PERIOD:'),
	pad('', '9/1/2026 - 9/15/2026'),
	pad('', 'PAY DATE:'),
	pad('', '9/15/2026'),
	pad('    Sick Leave    0.00 days', 'Gross Pay             $4,005.00          $36,045.00'),
	pad('', 'Imputed Pay              $5.00             $45.00'),
	pad('    Salary   -   86.6667   $4,000.00   556.1102   $36,000.00', 'Taxes    $700.00    $6,300.00'),
	pad('    Federal Income Tax                $400.00        $3,600.00', 'Net Pay  $2,950.00   $26,550.00'),
	pad('    Social Security Tax - Employee    $248.00        $2,232.00', 'Acct# ...321 Trace:   $2,750.00'),
	'    Medicare Tax - Employee            $52.00          $468.00',
	pad('    Social Security - Employer        $248.00        $2,232.00', 'Acct# ...765 Trace:   $200.00'),
	'    HSA                    $100.00        $50.00        $900.00        $450.00',
	'    Long Term              $0.00          $13.20        $0.00          $118.80',
	'    Disability',
	'    Deductions',
	'    Medical                $50.00         $600.00       $450.00        $5,400.00',
	'    Deductions',
	'    401K                   $200.00        $0.00         $1,800.00      $0.00',
	'    PAYSTUB ID: abc123',
].join('\n');

describe('readPaystub', () => {
	const paystub = readPaystub(stub);

	test('reads the dates, the pay and the take-home', () => {
		expect(paystub).toMatchObject({
			id: 'paystub-abc123',
			employer: 'Corner Market',
			date: '2026-09-15',
			from: '2026-09-01',
			to: '2026-09-15',
			gross: 4005,
			imputed: 5,
			net: 2950,
			netYear: 26550,
		});
	});

	test("reads the employee's taxes, not the employer's", () => {
		expect(paystub.taxes.map(tax => [tax.name, tax.amount])).toEqual([
			['Federal income tax', 400],
			['Social Security', 248],
			['Medicare', 52],
		]);
	});

	test('reads each deduction with what the employer adds, wrapped names joined', () => {
		expect(paystub.deductions.map(({ name, you, company }) => [name, you, company])).toEqual([
			['HSA', 100, 50],
			['Long Term Disability', 0, 13.2],
			['Medical', 50, 600],
			['401K', 200, 0],
		]);
	});

	test('reads where the take-home landed', () => {
		expect(paystub.deposits).toEqual([
			{ account: '321', amount: 2750 },
			{ account: '765', amount: 200 },
		]);
	});

	test('is null for anything else', () => {
		expect(readPaystub('Date,Amount\n2026-01-01,5')).toBeNull();
	});
});
