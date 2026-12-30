import { Button, Component, EmptyState, List, View, failureReason, styled } from '@vanilla-bean/components';

import { getBudget } from './api';
import { editEvent, impactWords } from './Events';
import { escape, money, monthLabel, withoutHouse } from './format';
import { editReading, powerSections } from './Power';
import { pageShell, section, viewStyles } from './viewStyles';
import { moneyOut } from './colors';

const stat = (label, value) => `<div class="stat"><span>${label}</span><b>${value}</b></div>`;

/** The place: what it's worth against what's owed on it, what keeps the lights on in each house, and the rental */
export default class Home extends styled(
	View,
	theme => `
		${viewStyles(theme)}

		.stays li, .readings li { cursor: pointer; }

		.stays li:hover b { color: ${theme.colors.white}; }

		.short { color: ${moneyOut}; }

		.picks li { cursor: pointer; border-radius: 4px; }

		.picks li:hover { background: ${theme.colors.raised}; }

		.maybe { color: ${theme.colors.muted}; font-size: 0.85em; }

		@media ${theme.media.phone} {
			.loads li { grid-template-columns: 1fr auto; row-gap: 0; }

			.loads .when { grid-column: 1 / -1; font-size: 0.8em; }

			.loads li > b { text-align: right; }
		}
	`,
) {
	build() {
		this.body = pageShell(this, 'home');
		this.reload = () => this.load();
		// Where Power's and Rental's cards go, and how they ask for the page again
		this.host = { elem: this.body.elem, reload: this.reload };
		this.load();
	}

	async load() {
		const loading = new EmptyState({ loading: true, appendTo: this.body });
		const response = await getBudget();
		const refused = failureReason(response);

		loading.destroy();
		this.body.empty();

		if (refused) {
			const failed = new EmptyState({
				appendTo: this.body,
				icon: 'triangle-exclamation',
				title: 'Could not read the budget',
				message: refused,
				action: {
					textContent: 'Try again',
					onPointerPress: () => {
						failed.destroy();
						this.load();
					},
				},
			});

			return;
		}

		const summary = response.body;

		this.placeSection(summary);
		this.plansSection(summary);

		if (summary.power) powerSections(this.host, summary.power, summary.plan.power ?? [], summary.plan.events ?? [], summary.plan.loads ?? [], {
				only: 'Big house',
			});
		else
			this.body.elem.append(
				section(
					'Power',
					'Add a month from the usage page of your power company',
					new Button({ textContent: 'Add a month', onPointerPress: () => editReading({ meters: [], onSaved: this.reload }) }),
				).elem,
			);

		this.body.elem.append(
			new Component({
				tag: 'p',
				addClass: ['note'],
				innerHTML: 'The little house, its rent and its power, has <a href="#/little-house">its own page</a>.',
			}).elem,
		);
	}

	/** What's planned for the big house and the place, from Events: anything about the home that isn't the little house */
	plansSection(summary) {
		const now = new Date().toISOString().slice(0, 7);
		const plans = (summary.plan.events ?? [])
			.filter(
				event =>
					event.date.slice(0, 7) >= now &&
					!event.done &&
					!/little house/i.test(`${event.name} ${event.note ?? ''}`) &&
					(event.kind === 'Home' || event.loan || /big house|mortgage|well|septic|roof/i.test(`${event.name} ${event.note ?? ''}`)),
			)
			.sort((a, b) => a.date.localeCompare(b.date));
		const upkeep = (summary.plan.lines ?? []).filter(
			line => /septic|well|water test|home insurance|garbage|power/i.test(line.name) && !(Number(line.rentalShare) >= 100),
		);

		this.body.elem.append(
			section(
				'Plans for it',
				plans.length ? 'From Events; pick one to change it' : 'Nothing planned: add an event about the house and it shows here',
				new List({
					noStyle: true,
					addClass: ['upcoming', 'picks'],
					items: plans.map(event => ({
						pressable: true,
						onPointerPress: () => editEvent({ event, onSaved: this.reload }),
						innerHTML: `<span class="when">${monthLabel(event.date.slice(0, 7))}</span><span>${escape(withoutHouse(event.name, 'Big house'))}${event.likely === 'maybe' ? ' <em class="maybe">maybe</em>' : ''}<small>${escape(impactWords(event))}</small></span><b>${Number(event.cost) > 0 && event.rolled !== 'yes' ? money(Number(event.cost)) : ''}</b>`,
					})),
				}),
				upkeep.length
					? new Component({
							tag: 'p',
							addClass: ['note'],
							textContent: `Its upkeep on Budget: ${upkeep.map(line => `${withoutHouse(line.name, 'Big house')} ${money(Number(line.amount) || 0)}/mo`).join(' · ')}`,
						})
					: null,
			).elem,
		);
	}

	/** What the place is worth, what's still owed on it, and what the house costs a month */
	placeSection(summary) {
		const home = summary.plan.accounts.find(account => /\b(home|house)\b/i.test(account.name));
		const mortgage = summary.debts.debts.find(debt => Number(debt.escrow) || /mortgage/i.test(debt.name));

		if (!home && !mortgage) return;

		const worth = Number(home?.balance) || 0;
		const owed = mortgage ? (mortgage.balanceNow ?? Number(mortgage.balance)) || 0 : 0;

		this.body.elem.append(
			section(
				'The place',
				`What it would sell for${home?.asOf ? `, as of ${monthLabel(home.asOf)}` : ''}, against the mortgage`,
				new Component({
					addClass: ['headline'],
					innerHTML: [
						worth && stat('Worth about', money(worth)),
						mortgage && stat('Still owed', money(owed)),
						worth && mortgage && stat('Yours', money(worth - owed)),
						mortgage?.payment && stat('A month', `${money(Number(mortgage.payment))} <em>${money(Number(mortgage.escrow) || 0)} of it taxes and insurance</em>`),
					]
						.filter(Boolean)
						.join(''),
				}),
			).elem,
		);
	}
}
