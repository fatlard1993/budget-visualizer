import { Button, EmptyState, List, View, failureReason, styled } from '@vanilla-bean/components';

import { loadEstimate } from '../shared/power';

import { getBudget } from './api';
import { editEvent, impactWords } from './Events';
import { escape, money, monthLabel, withoutHouse } from './format';
import { editLoad, editReading, readingList } from './Power';
import { editStay, rentalSections } from './Rental';
import { pageShell, section, viewStyles } from './viewStyles';
import { moneyOut } from './colors';

export const LITTLE_HOUSE = 'Little house';

const SEASON_WORDS = { summer: 'summer', winter: 'winter' };

const kwh = value => `${Math.round(value).toLocaleString('en-US')} kWh`;

/** The little house: who lives there and what they pay against its power, what draws its power, and what's planned for it */
export default class LittleHouse extends styled(
	View,
	theme => `
		${viewStyles(theme)}

		.stays li, .picks li { cursor: pointer; }

		.stays li:hover b { color: ${theme.colors.white}; }

		.picks li { border-radius: 4px; }

		.picks li:hover { background: ${theme.colors.raised}; }

		.short { color: ${moneyOut}; }

		.maybe { color: ${theme.colors.muted}; font-size: 0.85em; }

		.rentTotals { cursor: pointer; border-radius: 4px; }

		.rentTotals:hover { background: ${theme.colors.raised}; }

		.pickable .columnHit { cursor: pointer; }
	`,
) {
	build() {
		this.body = pageShell(this, 'little');
		this.reload = () => this.load();
		this.host = { elem: this.body.elem, reload: this.reload };
		this.load();
	}

	async load() {
		this.body.empty();

		const loading = new EmptyState({ loading: true, appendTo: this.body });
		const response = await getBudget();
		const refused = failureReason(response);

		loading.destroy();

		if (refused) {
			new EmptyState({
				appendTo: this.body,
				icon: 'triangle-exclamation',
				title: 'Could not read the budget',
				message: refused,
				action: { textContent: 'Try again', onPointerPress: () => this.load() },
			});

			return;
		}

		const summary = response.body;
		const rental = (summary.rentals ?? []).find(each => each.house === LITTLE_HOUSE);

		if (rental) rentalSections(this.host, rental);
		else
			this.body.elem.append(
				section(
					'Who lives there',
					'Add who lived there, when, and the rent',
					new Button({ textContent: 'Add a tenant', onPointerPress: () => editStay({ house: LITTLE_HOUSE, onSaved: this.reload }) }),
				).elem,
			);

		this.body.elem.append(this.powerCard(summary).elem, this.plansCard(summary).elem, this.readingsCard(summary).elem);
	}

	/** What draws the little house's power, against what its meter read */
	powerCard(summary) {
		const power = summary.power;
		const estimate = power ? loadEstimate(summary.plan.loads ?? [], power) : null;
		const meter = estimate?.meters.find(each => each.meter === LITTLE_HOUSE);
		const loads = (summary.plan.loads ?? []).filter(load => load.meter === LITTLE_HOUSE);
		const rows = (estimate?.rows ?? []).filter(row => row.meter === LITTLE_HOUSE);

		return section(
			'Its power',
			meter?.read.winter
				? `An average winter month read ${kwh(meter.read.winter)}, summer ${kwh(meter.read.summer ?? 0)}${meter.heat ? `; about ${kwh(meter.heat)} of winter is heat, ${money(meter.heat * estimate.rate)} a month` : ''}. Pick one to change it`
				: 'What draws its power. Pick one to change it',
			new List({
				noStyle: true,
				addClass: ['upcoming', 'picks'],
				items: rows.map(row => ({
					pressable: true,
					onPointerPress: () => editLoad({ meters: power?.meters ?? [LITTLE_HOUSE], load: loads.find(load => load.id === row.id), onSaved: this.reload }),
					innerHTML: `<span class="when">${SEASON_WORDS[row.season] ?? 'all year'}</span><span>${escape(withoutHouse(row.name, LITTLE_HOUSE))}${row.note ? `<small>${escape(row.note)}</small>` : ''}</span><b>${money(row.season === 'summer' ? row.summerCost : row.winterCost)}<small>a month</small></b>`,
				})),
			}),
			new Button({
				textContent: 'Add something',
				size: 'small',
				onPointerPress: () => editLoad({ meters: power?.meters ?? [LITTLE_HOUSE], meter: LITTLE_HOUSE, onSaved: this.reload }),
			}),
		);
	}

	/** Its meter's monthly readings, added by hand from the usage page; picking one corrects it */
	readingsCard(summary) {
		const meters = summary.power?.meters ?? [LITTLE_HOUSE];

		return section(
			'Its readings',
			'From the usage page, a month at a time; pick one to correct it',
			new Button({
				textContent: 'Add a month',
				size: 'small',
				onPointerPress: () => editReading({ meters, onSaved: this.reload }),
			}),
			readingList(this.host, meters, (summary.plan.power ?? []).filter(reading => reading.meter === LITTLE_HOUSE)),
		);
	}

	/** What's planned for the little house, from Events */
	plansCard(summary) {
		const now = new Date().toISOString().slice(0, 7);
		const plans = (summary.plan.events ?? [])
			.filter(event => /little house/i.test(`${event.name} ${event.note ?? ''}`) && event.date.slice(0, 7) >= now)
			.sort((a, b) => a.date.localeCompare(b.date));

		return section(
			'Plans for it',
			plans.length ? 'From Events; pick one to change it' : 'Nothing planned: add an event that names the little house and it shows here',
			new List({
				noStyle: true,
				addClass: ['upcoming', 'picks'],
				items: plans.map(event => ({
					pressable: true,
					onPointerPress: () => editEvent({ event, onSaved: this.reload }),
					innerHTML: `<span class="when">${monthLabel(event.date.slice(0, 7))}</span><span>${escape(withoutHouse(event.name, LITTLE_HOUSE))}${event.likely === 'maybe' ? ' <em class="maybe">maybe</em>' : ''}<small>${escape(impactWords(event))}</small></span><b>${Number(event.cost) > 0 ? money(Number(event.cost)) : ''}</b>`,
				})),
			}),
		);
	}
}
