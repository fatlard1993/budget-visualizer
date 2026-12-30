// Power: what each meter used month by month, what the bill came to, what a kilowatt-hour really costs, and how
// each winter's heating compares once the weather is taken out

const pad = number => String(number).padStart(2, '0');

const nextMonth = month => {
	const [year, number] = month.split('-').map(Number);

	return number === 12 ? `${year + 1}-01` : `${year}-${pad(number + 1)}`;
};

/** Heating degree days in a month from its average temperature: how much colder than 65°F, times its days */
const coldDegrees = temp => Math.max(0, 65 - temp) * 30.4;

export const isPowerBill = transaction =>
	transaction.amount < 0 &&
	(/\bpower\b|electric/i.test(transaction.payee ?? '') ||
		/^power$/i.test(transaction.bankCategory ?? transaction.category ?? ''));

/** Least squares: a bill as a fixed charge plus a price per kilowatt-hour */
const fitBills = months => {
	const points = months.filter(month => month.bill && month.kwh);

	if (points.length < 3) return null;

	const meanX = points.reduce((total, point) => total + point.kwh, 0) / points.length;
	const meanY = points.reduce((total, point) => total + point.bill, 0) / points.length;
	const spread = points.reduce((total, point) => total + (point.kwh - meanX) ** 2, 0);

	if (!spread) return null;

	const rate = points.reduce((total, point) => total + (point.kwh - meanX) * (point.bill - meanY), 0) / spread;

	return { rate, base: meanY - rate * meanX };
};

/**
 * @param {{ month: string, meter?: string, kwh: number, temp?: number, note?: string }[]} readings
 * @param {object[]} transactions
 * @param {{ today?: string }} [options]
 */
export const powerFacts = (readings, transactions, { today = new Date().toISOString().slice(0, 10) } = {}) => {
	if (!readings.length) return null;

	const thisMonth = today.slice(0, 7);
	const totals = new Map();

	for (const reading of readings)
		totals.set(reading.meter || 'Meter', (totals.get(reading.meter || 'Meter') ?? 0) + (reading.kwh || 0));

	const meters = [...totals].sort((a, b) => b[1] - a[1]).map(([name]) => name);
	const bills = new Map();

	for (const transaction of transactions.filter(isPowerBill))
		bills.set(transaction.date.slice(0, 7), (bills.get(transaction.date.slice(0, 7)) ?? 0) - transaction.amount);

	const byMonth = new Map();

	for (const reading of readings) {
		const month = byMonth.get(reading.month) ?? { month: reading.month, meters: {}, temps: [] };

		month.meters[reading.meter || 'Meter'] = (month.meters[reading.meter || 'Meter'] ?? 0) + (reading.kwh || 0);

		if (Number.isFinite(reading.temp)) month.temps.push(reading.temp);

		byMonth.set(reading.month, month);
	}

	// A month's use is billed the month after
	const months = [...byMonth.values()]
		.sort((a, b) => a.month.localeCompare(b.month))
		.map(({ temps, ...month }) => {
			const kwh = Object.values(month.meters).reduce((total, each) => total + each, 0);
			const bill = bills.get(nextMonth(month.month)) ?? null;

			return {
				...month,
				kwh,
				temp: temps.length ? temps.reduce((total, each) => total + each, 0) / temps.length : null,
				partial: month.month >= thisMonth,
				bill,
				price: bill && kwh ? bill / kwh : null,
			};
		});
	const whole = months.filter(month => !month.partial);
	// Rates change: what a kilowatt-hour costs now comes from the last year of bills, not every bill ever
	const fit = fitBills(whole.filter(month => month.bill).slice(-12)) ?? fitBills(whole);
	const lastYear = whole.slice(-12);
	const billed = lastYear.filter(month => month.bill);

	// Each heating season, November through April, when all of it is in
	const winters = [];

	for (const month of whole.filter(each => each.month.endsWith('-11'))) {
		const start = Number(month.month.slice(0, 4));
		const season = whole.filter(
			each =>
				(each.month >= `${start}-11` && each.month <= `${start}-12`) ||
				(each.month >= `${start + 1}-01` && each.month <= `${start + 1}-04`),
		);

		if (season.length < 6) continue;

		const degrees = season.reduce((total, each) => total + coldDegrees(each.temp ?? 65), 0);
		const kwh = season.reduce((total, each) => total + each.kwh, 0);

		winters.push({
			label: `${start}–${String(start + 1).slice(2)}`,
			kwh,
			meters: Object.fromEntries(
				meters.map(meter => [meter, season.reduce((total, each) => total + (each.meters[meter] ?? 0), 0)]),
			),
			temp: season.reduce((total, each) => total + (each.temp ?? 0), 0) / season.length,
			perDegree: degrees ? kwh / degrees : null,
			meterPerDegree: Object.fromEntries(
				meters.map(meter => [
					meter,
					degrees ? season.reduce((total, each) => total + (each.meters[meter] ?? 0), 0) / degrees : null,
				]),
			),
		});
	}

	return {
		meters,
		months,
		fit,
		winters,
		lastYear: {
			months: lastYear.length,
			kwh: lastYear.reduce((total, month) => total + month.kwh, 0),
			meters: Object.fromEntries(
				meters.map(meter => [meter, lastYear.reduce((total, month) => total + (month.meters[meter] ?? 0), 0)]),
			),
			bills: billed.reduce((total, month) => total + month.bill, 0),
			billedMonths: billed.length,
		},
	};
};

const WINTER = ['11', '12', '01', '02', '03'];
const SUMMER = ['06', '07', '08'];

/**
 * What each thing that draws power comes to in a month, in winter and in summer, against what each meter really read
 * in an average winter and summer month: how much of the bill the loads explain, and what's left (the house itself)
 * @param {{ name: string, meter?: string, watts?: number, hours?: number, duty?: number, season?: 'winter' | 'summer' | 'year' }[]} loads
 * @param {object | null} power from powerFacts
 */
export const loadEstimate = (loads, power) => {
	const rate = power?.fit?.rate ?? 0;
	const kwhOf = load => ((Number(load.watts) || 0) / 1000) * (Number(load.hours) || 0) * 30.4 * ((Number(load.duty) || 100) / 100);
	const rows = loads.map(load => {
		const kwh = kwhOf(load);
		const winter = load.season === 'summer' ? 0 : kwh;
		const summer = load.season === 'winter' ? 0 : kwh;

		return {
			...load,
			meter: load.meter || power?.meters?.[0] || 'Meter',
			winter,
			summer,
			winterCost: winter * rate,
			summerCost: summer * rate,
		};
	});
	// The last full winter and summer each meter read, as an average month
	const average = (meter, months) => {
		const picked = (power?.months ?? []).filter(month => !month.partial && months.includes(month.month.slice(5))).slice(-months.length);

		return picked.length ? picked.reduce((total, month) => total + (month.meters[meter] ?? 0), 0) / picked.length : null;
	};
	const meters = [...new Set([...(power?.meters ?? []), ...rows.map(row => row.meter)])].map(meter => {
		const mine = rows.filter(row => row.meter === meter);
		const winter = mine.reduce((total, row) => total + row.winter, 0);
		const summer = mine.reduce((total, row) => total + row.summer, 0);
		const read = { winter: average(meter, WINTER), summer: average(meter, SUMMER) };
		const rest = {
			winter: read.winter == null ? null : read.winter - winter,
			summer: read.summer == null ? null : read.summer - summer,
		};

		return {
			meter,
			winter,
			summer,
			read,
			rest,
			// What the house itself uses in winter above summer, once the listed loads are out, goes to heating it
			heat: rest.winter == null || rest.summer == null ? null : Math.max(0, rest.winter - rest.summer),
		};
	});

	return { rate, rows, meters };
};
