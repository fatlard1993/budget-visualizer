import { Button, Component, FormDialog, List, Select, failureReason } from '@vanilla-bean/components';

import { loadEstimate } from '../shared/power';
import { plan } from './api';
import ColumnChart from './charts/ColumnChart';
import { legendItem } from './charts/SplitBar';

import { escape, money, monthLabel, percent } from './format';
import { section } from './viewStyles';

const METER_COLORS = ['#3987e5', '#c98500', '#d55181'];

const kwh = value => `${Math.round(value).toLocaleString('en-US')} kWh`;

const shortKwh = value => (value >= 1000 ? `${(value / 1000).toFixed(value % 1000 ? 1 : 0)}k` : String(value));

const cents = value => `${(value * 100).toFixed(1)}¢`;

const stat = (label, value) => `<div class="stat"><span>${label}</span><b>${value}</b></div>`;

const shortMonth = month => `${monthLabel(month).slice(0, 3)} ${month.slice(2, 4)}`;

/** Add or correct one month of one meter: the utility shows usage but has nothing to download */
export const editReading = ({ meters, reading, onSaved }) =>
	new FormDialog({
		header: reading ? `${reading.meter}, ${monthLabel(reading.month)}` : 'Add a month',
		inputs: [
			{ key: 'month', label: 'Month (YYYY-MM)', placeholder: new Date().toISOString().slice(0, 7) },
			{ key: 'meter', label: 'Meter', suggestions: meters },
			{ key: 'kwh', label: 'Kilowatt-hours', type: 'number' },
			{ key: 'temp', label: 'Average temperature (°F)', type: 'number' },
		],
		data: reading ?? { meter: meters[0] ?? '' },
		onSave: async body => {
			const fields = {
				month: String(body.month ?? '').trim(),
				meter: String(body.meter ?? '').trim(),
				kwh: Number(body.kwh) || 0,
				...(body.temp === '' || body.temp == null ? {} : { temp: Number(body.temp) }),
				note: 'Entered by hand',
			};
			const saved = reading ? await plan.power.update(reading.id, fields) : await plan.power.create(fields);
			// A refused save shows on the dialog's failure line
			if (!failureReason(saved)) onSaved();

			return saved;
		},
	});

/**
 * The power sections: use by meter and month against the bill, each winter with the weather taken out, the real price
 * of a kWh, and the readings to add to or correct
 * @param {{ elem: HTMLElement, reload: Function }} host
 */
export const powerSections = (host, power, readings, events = [], loads = [], { only } = {}) => {
		// A page about one house shows the shared bill, and that house's own loads, winters and readings
		const shown = only && power.meters.includes(only) ? [only] : power.meters;
		const color = meter => METER_COLORS[power.meters.indexOf(meter) % METER_COLORS.length];
		const { lastYear, fit, winters } = power;
		const monthlyBill = lastYear.billedMonths ? lastYear.bills / lastYear.billedMonths : null;

		host.elem.append(
			section(
				'Power',
				`The last ${lastYear.months} months, ${power.meters.length > 1 ? `${power.meters.length} meters on one bill` : 'one meter'}`,
				new Component({
					addClass: ['headline'],
					innerHTML: [
						stat('Used', kwh(lastYear.kwh)),
						monthlyBill && stat('The bill', `${money(monthlyBill)} <em>a month on average</em>`),
						fit &&
							stat('What it costs', `${cents(fit.rate)} <em>a kWh, plus about ${money(fit.base)} a month fixed</em>`),
					]
						.filter(Boolean)
						.join(''),
				}),
				power.meters.length > 1 &&
					new List({
						noStyle: true,
						addClass: ['legend'],
						items: power.meters.map(meter =>
							legendItem(
								color(meter),
								`${escape(meter)} <b>${kwh(lastYear.meters[meter])}</b> <em>${percent(lastYear.meters[meter] / lastYear.kwh)}${fit ? ` · about ${money((lastYear.meters[meter] * fit.rate) / 12)} a month` : ''}</em>`,
							),
						),
					}),
				new ColumnChart({
					format: shortKwh,
					events,
					bars: power.months.map(month => ({
						month: month.month,
						label: shortMonth(month.month),
						short: month.month.endsWith('-01') ? month.month.slice(0, 4) : '',
						value: month.kwh,
						parts: power.meters.map(meter => ({ value: month.meters[meter] ?? 0, color: color(meter) })),
						detail: `<b>${monthLabel(month.month)}${month.partial ? ' (so far)' : ''}</b><br>${power.meters
							.filter(meter => month.meters[meter])
							.map(meter => `${escape(meter)}: ${kwh(month.meters[meter])}`)
							.join(
								'<br>',
							)}${month.temp == null ? '' : `<br>${Math.round(month.temp)}°F average`}${month.bill ? `<br>${money(month.bill, { cents: true })} bill · ${cents(month.price)} a kWh` : ''}`,
					})),
				}),
				new Component({
					tag: 'p',
					addClass: ['note'],
					textContent:
						'Each month is billed the month after. Hover a month for its temperature and bill. Readings from before a bill was imported have no bill beside them.',
				}),
			).elem,
		);

		host.elem.append(loadsSection(host, power, only ? loads.filter(load => load.meter === only) : loads, shown).elem);

		if (winters.length) {
			const [before, last] = winters.slice(-2);
			const change = before && last && last.perDegree / before.perDegree - 1;

			host.elem.append(
				section(
					'Each winter, weather taken out',
					'November through April. Power used for each degree the month ran below 65°F, so a cold winter and a mild one compare fairly',
					change != null &&
						Math.abs(change) > 0.08 &&
						new Component({
							tag: 'p',
							addClass: ['note'],
							innerHTML: `<b>Winter ${last.label} took ${percent(Math.abs(change))} ${change > 0 ? 'more' : 'less'} power per cold degree than ${before.label}.</b> ${shown.length === 1 ? '' : shown
								.filter(meter => before.meterPerDegree[meter] && last.meterPerDegree[meter])
								.map(meter => {
									const moved = last.meterPerDegree[meter] / before.meterPerDegree[meter] - 1;

									return `${escape(meter)}: ${moved > 0 ? 'up' : 'down'} ${percent(Math.abs(moved))}`;
								})
								.join(' · ')}`.trim(),
						}),
					new List({
						noStyle: true,
						addClass: ['upcoming'],
						items: winters.map(winter => ({
							innerHTML: `<span class="when">${winter.label}</span><span>${
								shown.length === 1
									? `${kwh(winter.meters[shown[0]] ?? 0)} · ${Math.round(winter.temp)}°F average`
									: `${kwh(winter.kwh)} · ${Math.round(winter.temp)}°F average · ${shown.map(meter => `${escape(meter)} ${shortKwh(Math.round(winter.meters[meter]))}`).join(', ')}`
							}</span><b>${winter.perDegree.toFixed(1)} kWh/degree</b>`,
						})),
					}),
				).elem,
			);
		}

		const priced = power.months.filter(month => month.price);

		if (priced.length > 2)
			host.elem.append(
				section(
					'What a kWh really cost',
					'The bill over what was used, fixed charges and all: it climbs in summer, when the fixed part is spread over less',
					new ColumnChart({
						format: value => cents(value / 1000),
						bars: priced.map(month => ({
							label: shortMonth(month.month),
							short: month.month.endsWith('-01') ? month.month.slice(0, 4) : '',
							value: month.price * 1000,
							detail: `<b>${monthLabel(month.month)}</b><br>${money(month.bill, { cents: true })} for ${kwh(month.kwh)}<br>${cents(month.price)} a kWh`,
						})),
					}),
				).elem,
			);

		host.elem.append(
			section(
				'Readings',
				'From the usage page: there is nothing to download, so a month is added by hand',
				new Button({
					textContent: 'Add a month',
					addClass: ['chip'],
					onPointerPress: () => editReading({ meters: power.meters, onSaved: host.reload }),
				}),
				readingList(host, power.meters, only ? readings.filter(reading => (reading.meter || power.meters[0]) === only) : readings),
			).elem,
		);
};

	/** The latest readings, newest first; picking one corrects it */
export const readingList = (host, meters, readings) => {
		const mixed = new Set(readings.map(reading => reading.meter ?? '')).size > 1;
		const recent = [...readings]
			.sort((a, b) => b.month.localeCompare(a.month) || (a.meter ?? '').localeCompare(b.meter ?? ''))
			.slice(0, 24);
		const list = new List({
			noStyle: true,
			addClass: ['upcoming', 'readings'],
			items: recent.map(reading => ({
				pressable: true,
				onPointerPress: () => editReading({ meters, reading, onSaved: host.reload }),
				innerHTML: `<span class="when">${shortMonth(reading.month)}</span><span>${[mixed && escape(reading.meter ?? ''), reading.temp != null && `${reading.temp}°F`].filter(Boolean).join(' · ')}</span><b>${kwh(reading.kwh)}</b>`,
			})),
		});

		return list;
};

/** Add or change one thing that draws power */
export const editLoad = ({ meters, load, onSaved, meter }) =>
	new FormDialog({
		header: load ? load.name : 'Add something that draws power',
		inputs: [
			{ key: 'name', label: 'What', placeholder: 'Stock tank heater' },
			{ key: 'meter', label: 'Meter', suggestions: meters },
			{ key: 'watts', label: 'Watts (on the label; add up several)', type: 'number' },
			{ key: 'hours', label: 'Hours a day it is plugged in or switched on', type: 'number' },
			{ key: 'duty', label: 'Percent of that time it is really running (a thermostat cycles it)', type: 'number' },
			{
				key: 'season',
				label: 'When',
				InputComponent: Select,
				options: [
					{ label: 'Winter only (November to March)', value: 'winter' },
					{ label: 'Summer only (June to August)', value: 'summer' },
					{ label: 'All year', value: 'year' },
				],
			},
			{ key: 'rentalShare', label: 'Percent of it the little house uses, when it serves both (the well pump)', type: 'number' },
			{ key: 'note', label: 'Note' },
		],
		data: load ?? { name: '', meter: meter ?? meters[0] ?? '', watts: '', hours: 24, duty: 100, season: 'winter', rentalShare: '', note: '' },
		...(load && { onDelete: () => plan.loads.delete(load.id).then(saved => (failureReason(saved) ? saved : (onSaved(), saved))) }),
		onSave: async body => {
			const number = value => (value === '' || value == null ? undefined : Number(value));
			const fields = {
				name: String(body.name ?? '').trim(),
				meter: String(body.meter ?? '').trim(),
				watts: number(body.watts),
				hours: number(body.hours),
				duty: number(body.duty) ?? 100,
				season: body.season || 'winter',
				rentalShare: number(body.rentalShare) ?? 0,
				note: String(body.note ?? '').trim(),
			};

			if (!fields.name || !fields.watts) return { error: 'Give it a name and its watts' };

			const saved = load ? await plan.loads.update(load.id, fields) : await plan.loads.create(fields);

			if (!failureReason(saved)) onSaved();

			return saved;
		},
	});

/**
 * Where the power goes: each thing that draws it, what it comes to in a winter and a summer month, and how much of
 * what each meter really read that explains, the rest being the house itself (heat, water heater, appliances)
 */
const loadsSection = (host, power, loads, meters = power.meters) => {
	const full = loadEstimate(loads, power);
	const estimate = { ...full, meters: full.meters.filter(meter => meters.includes(meter.meter)) };
	// On a page about one house its name goes without saying
	const one = meters.length === 1;
	const rows = new List({
		noStyle: true,
		addClass: ['upcoming', 'readings', 'loads'],
		items: estimate.rows.map((row, index) => ({
			'data-index': index,
			innerHTML: `<span class="when">${one ? ({ winter: 'winter', summer: 'summer' }[row.season] ?? 'all year') : escape(row.meter)}</span><span>${escape(row.name)}<small>${Number(row.watts).toLocaleString('en-US')} W · ${row.hours} h a day · on ${row.duty ?? 100}% of that${one ? '' : ` · ${{ winter: 'winter only', summer: 'summer only' }[row.season] ?? 'all year'}`}${row.note ? ` · ${escape(row.note)}` : ''}</small></span><b>${row.season === 'summer' ? `${kwh(row.summer)}<small>${money(row.summerCost)} a summer month</small>` : `${kwh(row.winter)}<small>${money(row.winterCost)} ${row.season === 'winter' ? 'a winter month' : 'a month'}</small>`}</b>`,
		})),
	});

	rows.elem.addEventListener('click', event => {
		const row = estimate.rows[event.target.closest('li')?.dataset.index];

		if (row) editLoad({ meters: power.meters, load: loads.find(each => each.id === row.id), onSaved: host.reload });
	});

	const sums = estimate.meters
		.filter(meter => meter.winter || meter.summer)
		.map(meter => {
			const share = meter.read.winter ? Math.round((meter.winter / meter.read.winter) * 100) : null;

			return `<p class="note">${one ? '' : `<b>${escape(meter.meter)}:</b> `}These come to ${kwh(meter.winter)} in a winter month (${money(meter.winter * estimate.rate)})${meter.read.winter ? `, ${share}% of the ${kwh(meter.read.winter)} the meter read in an average winter month last year; the other ${kwh(Math.max(0, meter.rest.winter))} is the house itself` : ''}${meter.read.summer ? `. In summer: ${kwh(meter.summer)} of ${kwh(meter.read.summer)}` : ''}.</p>`;
		})
		.join('');

	// The house's own winter use above its summer use is what heats it; with baseboard heat, that's the big lever
	const heatNote = estimate.meters
		.filter(meter => meter.heat)
		.map(
			meter =>
				`<p class="note"><b>Heating ${one ? 'it' : escape(meter.meter.toLowerCase())}</b>: about ${kwh(meter.heat)} a winter month, ${money(meter.heat * estimate.rate)}, its winter use above summer less the loads listed. With baseboard heat, setback thermostats (8 to 10° lower at night and in empty rooms) typically save a tenth or more, about ${money(meter.heat * 0.1 * estimate.rate * 5)} a winter; a heat pump uses a third to a half the power, about ${money(meter.heat * 0.55 * estimate.rate * 5)} a year.</p>`,
		)
		.join('');

	return section(
		'Where the power goes',
		`What each thing that draws power comes to, at ${cents(estimate.rate)} a kWh (the last year of bills). Pick one to change it; guesses are marked`,
		new Button({
			textContent: 'Add something',
			addClass: ['chip'],
			onPointerPress: () => editLoad({ meters: power.meters, onSaved: host.reload }),
		}),
		loads.length ? rows : new Component({ tag: 'p', addClass: ['note'], textContent: 'Nothing listed yet.' }),
		sums ? new Component({ innerHTML: sums }) : null,
		heatNote ? new Component({ innerHTML: heatNote }) : null,
	);
};
