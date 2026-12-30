import { Button, Component, EmptyState, FormDialog, List, View, failureReason, styled } from '@vanilla-bean/components';

import { monthsEnding } from '../shared/actuals';
import { animalCosts, farmOutlook, farmReview, profileOf } from '../shared/farm';
import { loadEstimate } from '../shared/power';

import { getBudget, getTransactions, plan as records } from './api';
import BarList from './charts/BarList';
import ColumnChart from './charts/ColumnChart';
import { moneyIn, moneyOut } from './colors';
import { onLabelsChanged } from './editTransaction';
import { escape, money, monthLabel, percent } from './format';
import { openLineDetail } from './LineDetail';
import { pageShell, section, viewStyles } from './viewStyles';

// The farm began with the place
const SINCE = '2022';

const rows = items => new List({ noStyle: true, addClass: ['upcoming', 'picks'], items });

/** Up or down against the year before */
const changeWords = (now, before) => {
	if (!before) return '';

	const change = now / before - 1;

	return Math.abs(change) < 0.05 ? 'about the same as the year before' : `${change > 0 ? '▲' : '▼'} ${percent(Math.abs(change))} from ${money(before)}`;
};

const impact = event =>
	[
		Number(event.cost) > 0 && `${money(Number(event.cost))} once`,
		Number(event.monthly) && `${Number(event.monthly) > 0 ? '+' : ''}${money(Number(event.monthly), { signed: Number(event.monthly) < 0 })} a month`,
	]
		.filter(Boolean)
		.join(' · ');

/** The farm and the animals: what they cost, what for, what their power comes to, and what's planned */
export default class Farm extends styled(
	View,
	theme => `
		${viewStyles(theme)}

		.headline .stat.pickable, .picks li.pressable { cursor: pointer; border-radius: 4px; }

		.headline .stat.pickable:hover, .picks li.pressable:hover { background: ${theme.colors.raised}; }

		.headline .stat.pickable { padding: 2px 6px; margin: -2px -6px; }

		.ahead { color: ${theme.colors.muted}; font-style: italic; }
	`,
) {
	build() {
		this.body = pageShell(this, 'farm');
		this.content = new Component({ appendTo: this.body, addClass: ['stack'] });
		this.load();
		onLabelsChanged(this, () => this.load());
	}

	async load() {
		this.content.empty();
		new EmptyState({ loading: true, appendTo: this.content });

		const [transactions, budget] = await Promise.all([getTransactions(), getBudget()]);
		const refused = failureReason(transactions) ?? failureReason(budget);

		this.content.empty();

		if (refused) {
			new EmptyState({
				appendTo: this.content,
				icon: 'triangle-exclamation',
				title: 'Could not read the transactions',
				message: refused,
				action: { textContent: 'Try again', onPointerPress: () => this.load() },
			});

			return;
		}

		const { plan, power } = budget.body;

		this.transactions = transactions.body;
		this.show(
			farmReview(transactions.body, {
				events: plan.events ?? [],
				loads: power ? loadEstimate(plan.loads ?? [], power).rows : [],
				since: SINCE,
			}),
			plan,
		);
	}

	/** Every transaction behind a number */
	detail(title, ids, months) {
		const wanted = new Set(ids);

		openLineDetail({ title, months, pick: all => all.filter(transaction => wanted.has(transaction.id)) });
	}

	/** Add or change one kind of animal and how many there are */
	editAnimal(animal) {
		new FormDialog({
			header: animal ? animal.name : 'Add an animal',
			inputs: [
				{ key: 'name', label: 'Kind', placeholder: 'Chickens' },
				{ key: 'count', label: 'How many', type: 'number' },
				{ key: 'note', label: 'Note' },
			],
			data: animal ?? { name: '', count: 1, note: '' },
			...(animal && {
				onDelete: () => records.animals.delete(animal.id).then(saved => (failureReason(saved) ? saved : (this.load(), saved))),
			}),
			onSave: async body => {
				const fields = { name: String(body.name ?? '').trim(), count: Number(body.count) || 0, note: String(body.note ?? '').trim() };

				if (!fields.name) return { error: 'Give it a kind' };

				const saved = animal ? await records.animals.update(animal.id, fields) : await records.animals.create(fields);

				if (!failureReason(saved)) this.load();

				return saved;
			},
		});
	}

	stat(label, value, note, onPick) {
		return new Component({
			addClass: ['stat', ...(onPick ? ['pickable'] : [])],
			innerHTML: `<span>${label}</span><b>${value}</b>${note ? `<span>${note}</span>` : ''}`,
			...(onPick && { pressable: true, title: 'Pick to see the transactions', onPointerPress: onPick }),
		});
	}

	show(review, plan) {
		const today = new Date();
		const current = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
		const lastTwelve = monthsEnding(current, 13).slice(0, -1);
		const { lastYear } = review;
		const now = current;
		const lines = (plan.lines ?? []).filter(line => /farm|vet|shear|mower|cat food|pet/i.test(line.name));
		const budgeted = lines.reduce((total, line) => total + (Number(line.amount) || 0), 0);
		const roster = plan.animals ?? [];
		const perAnimal = animalCosts(lastYear.kinds, roster, review.power.loads);
		const outlook = farmOutlook(plan.events ?? [], lastYear.everyday / 12, this.transactions);
		const ahead = review.animals.filter(event => event.date.slice(0, 7) > now);
		const behind = review.animals.filter(event => event.date.slice(0, 7) <= now).reverse();

		this.content.elem.append(
			section(
				'The farm and the animals',
				'Everything filed under Farm & Fence or Pets, the last 12 months: hay, the vet, food, fences, and the animals themselves',
				new Component({
					addClass: ['headline'],
					append: [
						new Component({ addClass: ['hero'], textContent: money(lastYear.total) }),
						this.stat('Everyday', money(lastYear.everyday), `${money(lastYear.everyday / 12)} a month`, () =>
							this.detail('The farm, everyday', lastYear.ids.filter(id => !lastYear.kinds.some(kind => /animals bought|fences|truck/i.test(kind.name) && kind.ids.includes(id))), lastTwelve),
						),
						this.stat('One-time', money(lastYear.once), 'the truck, fences and animals bought', () =>
							this.detail('The farm, one-time', lastYear.kinds.filter(kind => /animals bought|fences|truck/i.test(kind.name)).flatMap(kind => kind.ids), lastTwelve),
						),
						this.stat('The year before', money(lastYear.before), changeWords(lastYear.total, lastYear.before)),
					],
				}),
			).elem,
			section(
				'Where it goes',
				'The last 12 months by kind; pick one to see its charges',
				new BarList({
					rows: lastYear.kinds.map(kind => ({
						name: kind.name,
						amount: kind.amount,
						color: moneyOut,
						key: kind.name,
						detail: `<b>${escape(kind.name)}</b><br>${money(kind.amount)} in ${kind.count} · ${money(kind.amount / 12)} a month`,
					})),
					onPick: row => {
						const kind = lastYear.kinds.find(each => each.name === row.key);

						this.detail(kind.name, kind.ids, lastTwelve);
					},
				}),
			).elem,
			section(
				'Per animal',
				"The last year's everyday costs shared out by what each kind eats and needs (an estimate: charges don't say which animal they fed), with their winter power; one-time builds and purchases aren't shared",
				perAnimal.length
					? new BarList({
							rows: perAnimal.map(group => ({
								name: `${group.name} · ${group.count} · ${money(group.perHead, { cents: group.perHead < 10 })} each`,
								amount: group.monthly,
								color: moneyOut,
								detail: `<b>${escape(group.name)}</b>: ${money(group.monthly)} a month<br>${escape(group.members.join(', '))}<br>${Object.entries(group.parts)
									.sort((a, b) => b[1] - a[1])
									.map(([part, amount]) => `${escape(part)} ${money(amount)}`)
									.join('<br>')}`,
							})),
						})
					: new EmptyState({ icon: 'paw', title: 'No animals listed', message: 'Add who lives on the farm below' }),
				new Component({ tag: 'p', addClass: ['note'], textContent: 'Each bar is a month. Pick an animal below to change how many there are.' }),
				rows(
					roster
						.slice()
						.sort((a, b) => (profileOf(a.name)?.group ?? '').localeCompare(profileOf(b.name)?.group ?? ''))
						.map(animal => ({
							pressable: true,
							onPointerPress: () => this.editAnimal(animal),
							innerHTML: `<span class="when">${Number(animal.count) || 0}</span><span>${escape(animal.name)}${animal.note ? `<small>${escape(animal.note)}</small>` : ''}</span><b></b>`,
						})),
				),
				new Button({ textContent: 'Add an animal', size: 'small', onPointerPress: () => this.editAnimal() }),
			).elem,
			section(
				'Year by year',
				'What the farm and the animals cost each year since the place; hover for everyday against one-time, pick a year to see it',
				new ColumnChart({
					color: moneyOut,
					events: review.animals.filter(event => event.date.slice(0, 7) <= now),
					onPick: bar => {
						const year = review.years.find(each => each.year === bar.key);

						this.detail(`The farm, ${year.year}`, year.ids, monthsEnding(`${year.year}-12`, 12));
					},
					bars: review.years.map(year => ({
						key: year.year,
						label: year.year,
						value: year.total,
						detail: `<b>${year.year}</b><br>${money(year.total)}<br>${money(year.everyday)} everyday · ${money(year.once)} one-time`,
					})),
				}),
			).elem,
			section(
				'What the farm gives back',
				'Year by year from your plans: what the farm costs (today\'s everyday pace and what new animals add) against what it gives back (milk and goods you stop buying, kids sold, wool, crafts, the stand). Faded bars are the maybes',
				new BarList({
					keepOrder: true,
					rows: outlook.years.flatMap(year => [
						{
							name: `${year.year} costs`,
							amount: year.costs,
							color: moneyOut,
							detail: `<b>${year.year}</b><br>${money(year.costs)} to run the farm${year.maybeCosts ? `<br>+ ${money(year.maybeCosts)} if the maybes happen` : ''}`,
						},
						{
							name: `${year.year} gives back`,
							amount: year.back,
							color: moneyIn,
							detail: `<b>${year.year}</b><br>${money(year.back)} back from the sure plans`,
						},
						...(year.maybeBack
							? [
									{
										name: `${year.year} if the maybes come`,
										amount: year.back + year.maybeBack,
										color: `${moneyIn}80`,
										detail: `<b>${year.year}</b><br>${money(year.back + year.maybeBack)} back with the craft sales and the stand`,
									},
								]
							: []),
					]),
				}),
				new Component({
					tag: 'p',
					addClass: ['note'],
					textContent: outlook.sold
						? `Farm sales recorded so far: ${money(outlook.sold)}.`
						: 'No farm sales recorded yet. Once eggs, milk or crafts sell, file the money that comes in under the category Farm sales and it counts here.',
				}),
			).elem,
			section(
				'What came home, and what was built',
				'The animals as each arrived, and the big farm buys, with what each cost',
				rows(
					behind.map(event => ({
						innerHTML: `<span class="when">${monthLabel(event.date.slice(0, 7))}</span><span>${escape(event.name)}<small>${escape([impact(event), event.note].filter(Boolean).join(' · '))}</small></span><b>${Number(event.cost) > 0 ? money(Number(event.cost)) : ''}</b>`,
					})),
				),
			).elem,
			review.power.loads.length
				? section(
						'Their power',
						`What the animals' heaters and water warmers draw: about ${money(review.power.winterMonth)} a winter month. Change them on Home`,
						new BarList({
							rows: review.power.loads.map(load => ({
								name: load.name,
								amount: load.winterCost,
								color: moneyOut,
								detail: `<b>${escape(load.name)}</b><br>${money(load.winterCost)} a winter month`,
							})),
						}),
					).elem
				: null,
			section(
				'Ahead',
				`What's planned for the farm, and ${money(budgeted)} a month budgeted across its lines`,
				ahead.length
					? rows(
							ahead.map(event => ({
								innerHTML: `<span class="when">${monthLabel(event.date.slice(0, 7))}</span><span>${escape(event.name)}${event.likely === 'maybe' ? ' <span class="ahead">maybe</span>' : ''}<small>${escape(impact(event))}</small></span><b style="color: ${Number(event.cost) > 0 || Number(event.monthly) > 0 ? 'inherit' : moneyIn}">${impact(event).split(' · ')[0] ?? ''}</b>`,
							})),
						)
					: null,
				rows(
					lines.map(line => ({
						innerHTML: `<span class="when">Budget</span><span>${escape(line.name)}<small>${escape(line.when ?? 'every month')}</small></span><b>${money(Number(line.amount) || 0)}/mo</b>`,
					})),
				),
			).elem,
		);
	}
}
