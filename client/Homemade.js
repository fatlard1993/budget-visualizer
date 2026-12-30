import { Button, Component, Dialog, EmptyState, FormDialog, Input, List, Notify, Select, View, failureReason, styled } from '@vanilla-bean/components';

import { amountLabel, currentRegimen, homemadeCandidates, isRaised, PAYBACK_HORIZON, paidBackBy, paybackOf, priceRecipe, shoppingList, unitOf, upfrontOf, weighNeeds, weighRegimen } from '../shared/homemade';
import { STARTER_PANTRY, STARTER_TOOLS, STARTERS, starterFor } from '../shared/homemadeStarters';

import { getBudget, plan as records } from './api';
import { moneyIn, moneyOut } from './colors';
import { escape, money, monthLabel } from './format';
import { pageShell, section, viewStyles } from './viewStyles';

const KINDS = ['Food', 'Cleaning', 'Personal care', 'Kids', 'Other'];

// The categories a starter can claim receipt items from: what's eaten or used up, not a bar of a glockenspiel
const EVERYDAY = /^(groceries|home|personal care|kids|health)$/i;

// The kind a need starts as, from the category of what it's bought as
const KIND_OF_CATEGORY = { Home: 'Cleaning', Kids: 'Kids', 'Personal Care': 'Personal care' };

const UNIT_CHOICES = ['lb', 'oz', 'g', 'kg', 'gal', 'qt', 'fl oz', 'l', 'ml', 'cup', 'each'];

const rows = items => new List({ noStyle: true, addClass: ['upcoming', 'picks'], items });

const cents = amount => money(amount, { cents: true });

/** "2 cups", "1 tbsp", "6" (a count needs no unit) */
const measure = (amount, unit) => {
	const label = amountLabel(amount);

	if (!unit || unit === 'each') return label;

	return `${label} ${unit === 'cup' && amount > 1 ? 'cups' : unit}`;
};

/** A need's unit, plural: "loads", "fl oz", "sandwiches" */
const plural = unit => {
	if (/oz$|s$/.test(unit)) return unit;

	return /(ch|sh|x)$/.test(unit) ? `${unit}es` : `${unit}s`;
};

/** A need's unit counted: "1 load", "48 loads", "16 fl oz" */
const units = (count, unit = 'serving') => {
	const rounded = count >= 20 ? Math.round(count) : Math.round(count * 10) / 10;

	return `${amountLabel(rounded)} ${rounded === 1 ? unit : plural(unit)}`;
};

/** "$0.07 a load" */
const perUnit = (amount, unit = 'serving') => `${cents(amount)} a${/^[aeiou]/i.test(unit) ? 'n' : ''} ${unit}`;

/** What one unit of an option costs, or what it comes to so far while lines are unpriced */
const priceWords = (option, unit) => {
	// Animals whose extra brings in more than they cost come out ahead on every unit used
	if (option.unit !== null && option.unit < 0) return `${perUnit(-option.unit, unit)} ahead`;

	if (option.unit !== null) return perUnit(option.unit, unit);

	return option.partial ? `${perUnit(option.partial, unit)} so far` : 'no price yet';
};

const KIND_LABEL = { made: 'Made', bought: 'Bought', raised: 'Raised' };

/** What animals' year comes to at a pace: their upkeep, and what's over or short of what you use */
const raisedWords = (option, unit) => {
	const year = option.raisedYear;

	if (!year) return `${money(option.raised.weekly * 52 + option.raised.yearly)} a year to keep, ${units(option.raised.output, unit)} a week`;

	return [
		`${money(year.upkeep)} a year to keep`,
		year.extra > 0 && (year.sold > 0 ? `${units(year.extra, unit)} over, sold for ${money(year.sold)}` : `${units(year.extra, unit)} over and unused`),
		year.short > 0 && `${units(year.short, unit)} short, bought`,
	]
		.filter(Boolean)
		.join(', ');
};

/** What a way costs a year, or what it comes out ahead */
const yearCost = amount => (amount < 0 ? `${money(-amount)} a year ahead` : `${money(amount)} a year`);

/** Money a year, signed, with cents when it's small */
const yearly = amount => `${money(amount, { signed: true, cents: Math.abs(amount) < 10 })}/yr`;

const tone = amount => (amount >= 0 ? moneyIn : moneyOut);

const hours = count => {
	const rounded = Math.round(count * 10) / 10;

	return `${amountLabel(rounded)} ${rounded === 1 ? 'hour' : 'hours'}`;
};

/** What a way needs bought first and when its saving has earned that back: never, when it saves nothing */
const upfrontWords = (upfront, payback) => {
	if (!upfront?.total) return '';

	const names = upfront.tools.map(tool => tool.name);
	const named = names.length > 2 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : names.join(' and ');
	const bought = `${money(upfront.total)} up front (${named})`;

	if (!payback) return bought;

	if (payback.years === Infinity) return `${bought}, never paid back`;

	const month = paidBackBy(payback.years);

	if (!month) return `${bought}, not paid back for over ${PAYBACK_HORIZON} years`;

	return `${bought}, paid back by ${monthLabel(month)}${payback.wearsOut ? ', after it wears out' : ''}`;
};

/** A checkbox for each tool, keyed `t_<id>`, for a recipe or product to say which it takes */
const toolInputs = tools =>
	tools.length
		? [
				{
					type: 'group',
					style: { display: 'flex', flexWrap: 'wrap', gap: '4px 16px' },
					inputs: tools.map(tool => ({ key: `t_${tool.id}`, label: `Takes the ${tool.name.toLowerCase()}`, type: 'checkbox' })),
				},
			]
		: [];

const toolData = (record, tools) => Object.fromEntries(tools.map(tool => [`t_${tool.id}`, (record.tools ?? []).includes(tool.id)]));

const toolsChecked = (body, tools) => tools.filter(tool => body[`t_${tool.id}`]).map(tool => tool.id);

const listOf = text =>
	String(text ?? '')
		.split(',')
		.map(each => each.trim())
		.filter(Boolean);

const numberOr = value => (value === '' || value === undefined || value === null || !Number.isFinite(Number(value)) ? '' : Number(value));

const sameName = (a, b) => String(a ?? '').toLowerCase() === String(b ?? '').toLowerCase();

const nameRequired = value => (String(value ?? '').trim() ? null : 'Give it a name');

/** The things the household uses up and every way of meeting them, made or bought, by what a unit of each costs; and regimens, whole weeks of choices, against how you buy now */
export default class Homemade extends styled(
	View,
	theme => `
		${viewStyles(theme)}

		.picks li.pressable { cursor: pointer; border-radius: 4px; }

		.picks li.pressable:hover { background: ${theme.colors.raised}; }

		.actions { display: flex; flex-wrap: wrap; gap: ${theme.space.sm}; margin-top: ${theme.space.sm}; }

		.batches li { align-items: center; }

		.batches input { width: 5em; }
	`,
) {
	build() {
		this.body = pageShell(this, 'homemade');
		this.content = new Component({ appendTo: this.body, addClass: ['stack'] });
		this.load();
	}

	async load() {
		this.content.empty();
		new EmptyState({ loading: true, appendTo: this.content });

		const budget = await getBudget();
		const refused = failureReason(budget);

		this.content.empty();

		if (refused) {
			new EmptyState({
				appendTo: this.content,
				icon: 'triangle-exclamation',
				title: 'Could not read the budget',
				message: refused,
				action: { textContent: 'Try again', onPointerPress: () => this.load() },
			});

			return;
		}

		const { plan } = budget.body;

		this.needs = plan.needs ?? [];
		this.products = plan.products ?? [];
		this.recipes = plan.recipes ?? [];
		this.regimens = plan.regimens ?? [];
		this.pantry = plan.pantry ?? [];
		this.tools = plan.tools ?? [];
		this.bought = budget.body.receiptItems ?? [];
		this.show();
	}

	/** Saves through a collection, then draws the page again; a refusal is handed back for the dialog to show */
	async save(request) {
		const saved = await request;

		if (!failureReason(saved)) this.load();

		return saved;
	}

	/** Receipt items in the everyday categories that a starter's product is */
	receiptsFor(finds) {
		return this.bought.filter(item => EVERYDAY.test(item.category ?? '') && finds?.test(item.name)).map(item => item.name);
	}

	/**
	 * Starters added together, each stage at once (every save rewrites the database, so one after another is slow):
	 * the pantry items and equipment they lack, the needs, then each need's products and recipes. Why it stopped, if
	 * it did
	 */
	async addStarters(starters) {
		const firstRefusal = async requests => (await Promise.all(requests)).map(failureReason).find(Boolean);
		const pantryHave = new Set(this.pantry.map(item => item.name.toLowerCase()));
		const pantryMissing = [
			...new Map(
				starters
					.flatMap(starter => starter.made.flatMap(recipe => priceRecipe(recipe, STARTER_PANTRY).lines.map(line => line.item)))
					.filter(item => item && !pantryHave.has(item.name.toLowerCase()))
					.map(item => [item.name, item]),
			).values(),
		];
		const toolsMissing = [...new Set(starters.flatMap(starter => starter.made.flatMap(recipe => recipe.tools ?? [])))].filter(
			name => !this.tools.some(tool => sameName(tool.name, name)),
		);
		const refused = await firstRefusal([
			...pantryMissing.map(item => records.pantry.create(item)),
			...toolsMissing.map(name => records.tools.create(STARTER_TOOLS.find(each => sameName(each.name, name)) ?? { name })),
		]);

		if (refused) return refused;

		const listed = await records.tools.list();

		if (failureReason(listed)) return failureReason(listed);

		const tools = Array.isArray(listed.body) ? listed.body : Object.values(listed.body ?? {});
		const toolIds = names => (names ?? []).map(name => tools.find(tool => sameName(tool.name, name))?.id).filter(Boolean);
		const needs = await Promise.all(
			starters.map(starter => records.needs.create({ name: starter.name, unit: starter.unit, kind: starter.kind, perYear: starter.perYear ?? '', note: starter.note ?? '' })),
		);
		const needRefused = needs.map(failureReason).find(Boolean);

		if (needRefused) return needRefused;

		return firstRefusal(
			starters.flatMap((starter, index) => [
				...starter.bought.map(({ finds, ...product }) => records.products.create({ ...product, need: needs[index].body.id, match: this.receiptsFor(finds) })),
				...starter.made.map(recipe => records.recipes.create({ ...recipe, need: needs[index].body.id, tools: toolIds(recipe.tools) })),
			]),
		);
	}

	/** Which starters to add: each with its ways, all ticked; the farm's among them */
	pickStarters() {
		const missing = this.missingStarters();
		const ways = starter => [...starter.bought.map(each => each.name), ...starter.made.map(each => each.name)].join(', ');

		new FormDialog({
			header: 'Starters',
			size: 'large',
			intro: new Component({
				tag: 'p',
				addClass: ['note'],
				textContent: 'Each comes with what the store sells and ways to make or raise it, at rough prices to put your own in. Clear what you have no use for.',
			}),
			inputs: missing.map((starter, index) => ({ key: `s_${index}`, label: `${starter.group ?? starter.kind}: ${starter.name} (${ways(starter)})`, type: 'checkbox' })),
			data: Object.fromEntries(missing.map((_, index) => [`s_${index}`, true])),
			onSave: async body => {
				const picked = missing.filter((_, index) => body[`s_${index}`]);

				if (!picked.length) return 'Tick at least one';

				const refused = await this.addStarters(picked);

				this.load();

				if (refused) return `Stopped partway: ${refused}`;

				new Notify({ intent: 'success', content: `Added ${picked.length} ${picked.length === 1 ? 'starter' : 'starters'}` });

				return true;
			},
		});
	}

	missingStarters() {
		return STARTERS.filter(starter => !this.needs.some(need => sameName(need.name, starter.name)));
	}

	/** Something the household uses; a new one opens straight to its ways, with a product from a receipt item if it came from one */
	editNeed(need = {}, { thenProductFrom } = {}) {
		const row = this.weighed?.find(each => each.need.id === need.id);
		const options = row?.options ?? [];

		new FormDialog({
			header: need.id ? need.name : 'Something you use',
			inputs: [
				{ key: 'name', label: 'What it is', placeholder: 'Laundry', validate: nameRequired },
				{
					type: 'group',
					style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' },
					inputs: [
						{ key: 'unit', label: 'Measured in (every way of meeting it shares it)', placeholder: 'load' },
						{ key: 'kind', label: 'Kind', InputComponent: Select, options: KINDS.map(kind => ({ label: kind, value: kind })) },
					],
				},
				{ key: 'perYear', label: 'How many you go through a year (empty: what the receipts show)', type: 'number' },
				...(options.length
					? [
							{
								key: 'current',
								label: 'How you meet it now',
								InputComponent: Select,
								options: [{ label: 'The product bought most', value: '' }, ...options.map(option => ({ label: option.name, value: option.ref }))],
							},
						]
					: []),
				{ key: 'note', label: 'Note' },
			],
			data: { unit: 'serving', kind: 'Food', current: '', ...need },
			...(need.id && {
				confirmDelete: options.length ? `Delete ${need.name} and its ${options.length} ${options.length === 1 ? 'way' : 'ways'} of meeting it?` : `Delete ${need.name}?`,
				onDelete: async () => {
					for (const option of options) {
						const refused = failureReason(await (option.kind === 'made' ? records.recipes : records.products).delete(option.record.id));

						if (refused) return refused;
					}

					return this.save(records.needs.delete(need.id));
				},
			}),
			onSave: async body => {
				const fields = {
					name: String(body.name ?? '').trim(),
					unit: String(body.unit ?? '').trim() || 'serving',
					kind: body.kind ?? '',
					perYear: numberOr(body.perYear),
					current: body.current ?? '',
					note: String(body.note ?? '').trim(),
				};
				const saved = need.id ? await records.needs.update(need.id, fields) : await records.needs.create(fields);

				if (failureReason(saved)) return saved;

				if (thenProductFrom) {
					const product = await records.products.create({ name: thenProductFrom.name, need: saved.body.id, match: [thenProductFrom.name], servings: 1 });

					if (failureReason(product)) return product;
				}

				await this.load();

				const opened = !need.id && this.weighed.find(each => each.need.id === saved.body.id);

				if (opened) this.openNeed(opened);

				return saved;
			},
		});
	}

	editProduct(product = {}, need) {
		const unit = need?.unit ?? 'serving';

		new FormDialog({
			header: product.id ? product.name : `Bought, for ${need?.name ?? 'it'}`,
			inputs: [
				{ key: 'name', label: 'What it is', placeholder: 'Tide pods', validate: nameRequired },
				{
					type: 'group',
					style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' },
					inputs: [
						{ key: 'price', label: "Price ($; empty takes the last receipt's)", type: 'number' },
						{ key: 'servings', label: `${plural(unit)} in it`, type: 'number' },
					],
				},
				{ key: 'match', label: 'Receipt items it is, comma between: they give its price and how much you buy', placeholder: 'AHOXI 200LDS' },
				...toolInputs(this.tools),
				{ key: 'note', label: 'Note' },
			],
			data: { servings: 1, ...product, match: (product.match ?? []).join(', '), ...toolData(product, this.tools) },
			...(product.id && {
				confirmDelete: `Delete ${product.name}?`,
				onDelete: () => this.save(records.products.delete(product.id)),
			}),
			onSave: body => {
				const fields = {
					name: String(body.name ?? '').trim(),
					need: product.need ?? need?.id ?? '',
					price: numberOr(body.price),
					servings: numberOr(body.servings),
					match: listOf(body.match),
					tools: toolsChecked(body, this.tools),
					note: String(body.note ?? '').trim(),
				};

				return this.save(product.id ? records.products.update(product.id, fields) : records.products.create(fields));
			},
		});
	}

	editRecipe(recipe = {}, need) {
		const unit = (this.needs.find(each => each.id === (recipe.need ?? need?.id)) ?? need)?.unit ?? 'serving';

		new FormDialog({
			header: recipe.id ? recipe.name : `Made, for ${need?.name ?? 'it'}`,
			size: 'large',
			inputs: [
				{ key: 'name', label: 'What it is', placeholder: 'Laundry powder', validate: nameRequired },
				{ key: 'need', label: 'What it meets', InputComponent: Select, options: this.needs.map(each => ({ label: each.name, value: each.id })) },
				{
					type: 'group',
					style: { display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' },
					inputs: [
						{ key: 'makes', label: 'Packs a batch makes', type: 'number' },
						{ key: 'servings', label: `${plural(unit)} in each`, type: 'number' },
						{ key: 'minutes', label: 'Minutes a batch takes', type: 'number' },
					],
				},
				{
					key: 'ingredients',
					label: 'Ingredients, one a line, priced from the pantry. Lines under "Each pack:" go in every pack; under "When making:" are added each time one is made',
					tag: 'textarea',
					placeholder: 'Each pack:\n2 cup elbow macaroni\n1/4 cup cheddar cheese powder\n1 quart zip bag',
				},
				{ key: 'steps', label: 'Steps, or what to write on the pack', tag: 'textarea' },
				...toolInputs(this.tools),
				{ key: 'note', label: 'Note' },
			],
			data: { makes: 1, servings: 1, need: need?.id ?? this.needs[0]?.id ?? '', ...recipe, ...toolData(recipe, this.tools) },
			...(recipe.id && {
				confirmDelete: `Delete ${recipe.name}?`,
				onDelete: () => this.save(records.recipes.delete(recipe.id)),
			}),
			onSave: body => {
				const fields = {
					name: String(body.name ?? '').trim(),
					need: body.need ?? '',
					makes: numberOr(body.makes),
					servings: numberOr(body.servings),
					minutes: numberOr(body.minutes),
					ingredients: String(body.ingredients ?? ''),
					steps: String(body.steps ?? ''),
					tools: toolsChecked(body, this.tools),
					note: String(body.note ?? '').trim(),
				};

				return this.save(recipe.id ? records.recipes.update(recipe.id, fields) : records.recipes.create(fields));
			},
		});
	}

	/** Animals kept for what they give: their output a week, a week's upkeep from the pantry, and what an extra sells for */
	editRaised(recipe = {}, need) {
		const unit = (this.needs.find(each => each.id === (recipe.need ?? need?.id)) ?? need)?.unit ?? 'serving';

		new FormDialog({
			header: recipe.id ? recipe.name : `Raised, for ${need?.name ?? 'it'}`,
			size: 'large',
			inputs: [
				{ key: 'name', label: 'What to call it', placeholder: 'The flock, selling the extra', validate: nameRequired },
				{ key: 'need', label: 'What it meets', InputComponent: Select, options: this.needs.map(each => ({ label: each.name, value: each.id })) },
				{
					type: 'group',
					style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' },
					inputs: [
						{
							key: 'servings',
							label: `${plural(unit)} a week, over the year`,
							type: 'number',
							validate: value => (Number(value) > 0 ? null : 'Say what they give a week'),
						},
						{ key: 'minutes', label: 'Minutes a week of chores', type: 'number' },
					],
				},
				{
					key: 'ingredients',
					label: "A week's upkeep, one a line, priced from the pantry",
					tag: 'textarea',
					placeholder: '25 lb layer feed\n1 lb oyster shell',
				},
				{
					type: 'group',
					style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' },
					inputs: [
						{ key: 'yearly', label: 'What else a year costs ($: the vet, minerals)', type: 'number' },
						{ key: 'sells', label: `What an extra ${unit} sells for ($; empty if it goes unused)`, type: 'number' },
					],
				},
				...toolInputs(this.tools),
				{ key: 'note', label: 'Note' },
			],
			data: { need: need?.id ?? this.needs[0]?.id ?? '', ...recipe, ...toolData(recipe, this.tools) },
			...(recipe.id && {
				confirmDelete: `Delete ${recipe.name}?`,
				onDelete: () => this.save(records.recipes.delete(recipe.id)),
			}),
			onSave: body => {
				const fields = {
					name: String(body.name ?? '').trim(),
					need: body.need ?? '',
					kind: 'raised',
					makes: 1,
					servings: numberOr(body.servings),
					minutes: numberOr(body.minutes),
					ingredients: String(body.ingredients ?? ''),
					yearly: numberOr(body.yearly),
					sells: numberOr(body.sells),
					tools: toolsChecked(body, this.tools),
					note: String(body.note ?? '').trim(),
				};

				return this.save(recipe.id ? records.recipes.update(recipe.id, fields) : records.recipes.create(fields));
			},
		});
	}

	editPantry(item = {}) {
		new FormDialog({
			header: item.id ? item.name : 'Add to the pantry',
			inputs: [
				{ key: 'name', label: 'What it is', placeholder: 'Elbow macaroni', validate: nameRequired },
				{
					type: 'group',
					style: { display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' },
					inputs: [
						{ key: 'price', label: 'Price ($)', type: 'number' },
						{ key: 'size', label: 'Package size', type: 'number' },
						{ key: 'unit', label: 'Unit', InputComponent: Select, options: UNIT_CHOICES.map(unit => ({ label: unit, value: unit })) },
					],
				},
				{ key: 'cup', label: 'What a cup weighs, in ounces (lets a recipe measure in cups what is sold by weight)', type: 'number' },
				{ key: 'note', label: 'Note (where it comes from)' },
			],
			data: { unit: 'lb', ...item },
			...(item.id && {
				confirmDelete: `Take ${item.name} out of the pantry?`,
				onDelete: () => this.save(records.pantry.delete(item.id)),
			}),
			onSave: body => {
				const fields = {
					name: String(body.name ?? '').trim(),
					price: numberOr(body.price),
					size: numberOr(body.size),
					unit: body.unit ?? 'each',
					cup: numberOr(body.cup),
					note: String(body.note ?? '').trim(),
				};

				return this.save(item.id ? records.pantry.update(item.id, fields) : records.pantry.create(fields));
			},
		});
	}

	editTool(tool = {}) {
		new FormDialog({
			header: tool.id ? tool.name : 'Add equipment',
			inputs: [
				{ key: 'name', label: 'What it is', placeholder: 'Chest freezer', validate: nameRequired },
				{
					type: 'group',
					style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' },
					inputs: [
						{ key: 'price', label: 'Price ($)', type: 'number' },
						{ key: 'years', label: 'Years it lasts', type: 'number' },
					],
				},
				{ key: 'owned', label: 'You have one already: it costs nothing up front', type: 'checkbox' },
				{ key: 'note', label: 'Note' },
			],
			data: { owned: false, ...tool },
			...(tool.id && {
				confirmDelete: `Delete ${tool.name}? Recipes and products taking it stop counting it.`,
				onDelete: () => this.save(records.tools.delete(tool.id)),
			}),
			onSave: body => {
				const fields = {
					name: String(body.name ?? '').trim(),
					price: numberOr(body.price),
					years: numberOr(body.years),
					owned: !!body.owned,
					note: String(body.note ?? '').trim(),
				};

				return this.save(tool.id ? records.tools.update(tool.id, fields) : records.tools.create(fields));
			},
		});
	}

	/** A regimen's plan: for each need, the option it's met by and how many a week; a new one starts from how you buy now */
	editRegimen(regimen = {}) {
		const plan = Array.isArray(regimen.plan) ? regimen.plan : [];
		const data = { name: regimen.name ?? '', note: regimen.note ?? '' };

		for (const row of this.weighed) {
			const entry = plan.find(each => each.need === row.need.id);
			const fromNow = !regimen.id && row.paced && row.current;

			data[`o_${row.need.id}`] = entry?.option ?? (fromNow ? row.current.ref : '');
			data[`c_${row.need.id}`] = entry?.count ?? (fromNow ? Math.round((row.units / 52) * 10) / 10 : '');
		}

		new FormDialog({
			header: regimen.id ? regimen.name : 'A regimen',
			size: 'large',
			intro: new Component({
				tag: 'p',
				addClass: ['note'],
				textContent: `For each need it covers, how it's met and how many a week.${regimen.id ? '' : ' It starts from how you buy now.'} Set a need to "Not in it" to leave it out.`,
			}),
			inputs: [
				{ key: 'name', label: 'What to call it', placeholder: 'Freezer breakfasts', validate: nameRequired },
				...this.weighed.map(row => ({
					type: 'group',
					style: { display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '8px' },
					inputs: [
						{
							key: `o_${row.need.id}`,
							label: row.need.name,
							InputComponent: Select,
							options: [
								{ label: 'Not in it', value: '' },
								...row.options.map(option => ({ label: `${option.name}, ${priceWords(option, row.need.unit)}`, value: option.ref })),
							],
						},
						{ key: `c_${row.need.id}`, label: `${plural(row.need.unit)} a week`, type: 'number' },
					],
				})),
				{ key: 'note', label: 'Note' },
			],
			data,
			...(regimen.id && {
				confirmDelete: `Delete ${regimen.name}?`,
				onDelete: () => this.save(records.regimens.delete(regimen.id)),
			}),
			onSave: body => {
				const fields = {
					name: String(body.name ?? '').trim(),
					note: String(body.note ?? '').trim(),
					plan: this.weighed
						.map(row => ({ need: row.need.id, option: body[`o_${row.need.id}`] ?? '', count: Number(body[`c_${row.need.id}`]) || 0 }))
						.filter(entry => entry.option && entry.count > 0),
				};

				return this.save(regimen.id ? records.regimens.update(regimen.id, fields) : records.regimens.create(fields));
			},
		});
	}

	/** Every way of meeting a need, cheapest first, with what each costs a year at your pace against the way you do now */
	openNeed(row) {
		const { need } = row;
		const facts = row.paced
			? `${units(row.units, need.unit)} a year, ${row.fromReceipts ? 'by the receipts' : 'as you set it'}${row.current ? `; now ${row.current.name}, ${money(row.current.year.cost)} a year` : ''}`
			: `Set how many ${plural(need.unit)} you go through a year (or name its receipt items on a product) to see what each way costs a year`;
		const dialog = new Dialog({
			header: need.name,
			size: 'large',
			body: new Component({
				addClass: ['stack'],
				append: [
					new Component({ tag: 'p', addClass: ['subtitle'], textContent: facts }),
					row.options.length
						? rows(
								row.options.map(option => {
									const isNow = option.ref === row.current?.ref;
									const parts = [
										priceWords(option, need.unit),
										row.paced && option.year.cost !== null && yearCost(option.year.cost),
										option.raised && raisedWords(option, need.unit),
										row.paced && option.year.hours > 0 && `${hours(option.year.hours)} a year ${option.raised ? 'of chores' : 'making'}`,
										option.year.perHour !== null && option.year.saving > 0 && `${money(option.year.perHour)} an hour`,
										option.receipts?.length && `${option.receipts.reduce((total, item) => total + item.count, 0)} on receipts`,
										option.fromReceipts && 'priced by the last receipt',
										upfrontWords(option.upfront, isNow ? null : option.payback),
									].filter(Boolean);
									const shown = !isNow && row.paced && option.year.saving !== null;

									return {
										pressable: true,
										onPointerPress: () => {
											dialog.close();

											if (option.kind !== 'bought') this.openRecipe(option, row);
											else this.editProduct(option.record, need);
										},
										innerHTML: `<span class="when">${KIND_LABEL[option.kind]}${isNow ? ' · now' : ''}</span><span>${escape(option.name)}<small>${escape(parts.join(' · '))}</small>${option.unpriced.length ? `<small class="flag">not priced: ${escape(option.unpriced.map(line => line.name).join(', '))}</small>` : ''}</span><b style="color: ${shown ? tone(option.year.saving) : 'inherit'}">${shown ? escape(yearly(option.year.saving)) : ''}</b>`,
									};
								}),
							)
						: new EmptyState({ icon: 'scale-balanced', title: 'No ways yet', message: 'Add what the store sells and a recipe to make it' }),
					need.note && new Component({ tag: 'p', addClass: ['note'], textContent: need.note }),
					new Component({
						addClass: ['actions'],
						append: [
							new Button({ textContent: 'Add a recipe', size: 'small', onPointerPress: () => (dialog.close(), this.editRecipe({}, need)) }),
							new Button({ textContent: 'Add a store product', size: 'small', onPointerPress: () => (dialog.close(), this.editProduct({}, need)) }),
							new Button({ textContent: 'Add animals', size: 'small', onPointerPress: () => (dialog.close(), this.editRaised({}, need)) }),
							new Button({ textContent: 'Edit it', size: 'small', onPointerPress: () => (dialog.close(), this.editNeed(need)) }),
						],
					}),
				].filter(Boolean),
			}),
		});
	}

	/** A recipe laid out: what goes in each pack, what the batch takes, what it costs line by line, and the steps */
	openRecipe(option, row) {
		const { record: recipe, made } = option;
		const unit = row.need.unit;
		const part = (title, lines, share = 1) =>
			lines.length
				? [
						new Component({ tag: 'h3', textContent: title }),
						rows(
							lines.map(line => ({
								innerHTML: `<span class="when">${escape(measure(line.amount, line.unit))}</span><span>${escape(line.item?.name ?? line.name)}${line.problem ? `<small class="flag">${escape(line.problem)}</small>` : ''}</span><b>${line.cost === null ? '' : cents(line.cost / share)}</b>`,
								...(line.problem === 'not in the pantry' && {
									pressable: true,
									title: 'Add it to the pantry',
									onPointerPress: () => {
										dialog.close();
										this.editPantry({ name: line.name.replace(/,.*$/, '').trim() });
									},
								}),
							})),
						),
					]
				: [];
		const raisedFacts = option.raised && [
			`${units(option.raised.output, unit)} a week for ${cents(made.batch)} of upkeep${option.raised.yearly ? ` and ${money(option.raised.yearly)} a year besides` : ''}`,
			option.raised.minutes > 0 && `${hours(option.raised.minutes / 60)} a week of chores`,
			option.raised.sells > 0 && `the extra sells at ${perUnit(option.raised.sells, unit)}`,
			row.paced && `at your ${units(row.units, unit)} a year: ${raisedWords(option, unit)}`,
		];
		const facts = (raisedFacts || [
			`A batch: ${made.packs} ${made.packs === 1 ? 'pack' : 'packs'}, ${units(made.servings, unit)}, ${cents(made.batch)}`,
			`${cents(made.pack)} a pack, ${perUnit(made.serving, unit)}`,
			row.current && row.current.ref !== option.ref && row.current.unit !== null && `now: ${perUnit(row.current.unit, unit)}`,
			row.paced && `at your pace, ${amountLabel(Math.round((row.units / made.servings) * 10) / 10)} batches a year`,
		]).filter(Boolean);
		const dialog = new Dialog({
			header: recipe.name,
			size: 'large',
			body: new Component({
				addClass: ['stack'],
				append: [
					new Component({ tag: 'p', addClass: ['subtitle'], textContent: facts.join(' · ') }),
					...part('In each pack', made.lines.filter(line => line.section === 'pack'), made.packs),
					...part(option.raised ? 'A week of upkeep' : 'For the whole batch', made.lines.filter(line => line.section === 'batch')),
					...part('Added each time one is made', made.lines.filter(line => line.section === 'cooking'), made.packs),
					recipe.steps && new Component({ tag: 'p', textContent: recipe.steps }),
					recipe.note && new Component({ tag: 'p', addClass: ['note'], textContent: recipe.note }),
					new Component({
						addClass: ['actions'],
						append: [
							new Button({
								textContent: option.raised ? 'Edit the animals' : 'Edit the recipe',
								size: 'small',
								onPointerPress: () => (dialog.close(), option.raised ? this.editRaised(recipe, row.need) : this.editRecipe(recipe, row.need)),
							}),
							new Button({ textContent: `Back to ${row.need.name}`, size: 'small', onPointerPress: () => (dialog.close(), this.openNeed(row)) }),
						],
					}),
				].filter(Boolean),
			}),
		});
	}

	/** Recipes made in batches: not animals, which are kept by the week */
	batched() {
		return this.recipes.filter(recipe => !isRaised(recipe));
	}

	/** Sets each recipe's batches to what a month of a regimen takes */
	async planMonth(batches) {
		for (const recipe of this.batched()) {
			const refused = failureReason(await records.recipes.update(recipe.id, { batches: Math.ceil(batches.get(recipe.id) ?? 0) }));

			if (refused) {
				new Notify({ intent: 'danger', content: `Could not plan ${recipe.name}: ${refused}` });
				break;
			}
		}

		this.load();
	}

	/** A regimen line by line, with what a month of it takes to make; how you buy now can start a regimen to change */
	openRegimen(weighed, { isNow } = {}) {
		const { regimen } = weighed;
		const facts = [
			weighed.year < 0 ? `${cents(-weighed.week)} a week ahead, ${money(-weighed.year)} a year` : `${cents(weighed.week)} a week, ${money(weighed.year)} a year`,
			weighed.hoursMonth > 0 && `${hours(weighed.hoursMonth)} a month making`,
			!isNow && weighed.nowYear > 0 && `the same the way you buy now: ${money(weighed.nowYear)} a year (${yearly(weighed.nowYear - weighed.comparedYear)})`,
			upfrontWords(weighed.upfront, weighed.payback),
		].filter(Boolean);
		const batches = new Map();

		for (const line of weighed.lines.filter(each => each.option?.made && !each.option.raised)) {
			batches.set(line.option.record.id, (batches.get(line.option.record.id) ?? 0) + (line.batches * 52) / 12);
		}

		const dialog = new Dialog({
			header: regimen.name,
			size: 'large',
			body: new Component({
				addClass: ['stack'],
				append: [
					new Component({ tag: 'p', addClass: ['subtitle'], textContent: facts.join(' · ') }),
					rows(
						weighed.lines.map(line => {
							const need = line.row?.need;

							if (line.missing) {
								return { innerHTML: `<span class="when"></span><span>${escape(need?.name ?? 'Something since deleted')}<small class="flag">its way of meeting it is gone; edit the regimen</small></span><b></b>` };
							}

							const parts = [
								line.option.name,
								priceWords(line.option, need.unit),
								line.batches > 0 && `${amountLabel(Math.round(((line.batches * 52) / 12) * 10) / 10)} batches a month`,
							].filter(Boolean);

							return {
								innerHTML: `<span class="when">${escape(units(line.count, need.unit))}/wk</span><span>${escape(need.name)}<small>${escape(parts.join(' · '))}</small></span><b>${line.week === null ? '' : `${line.week < 0 ? `${cents(-line.week)}/wk ahead` : `${cents(line.week)}/wk`}`}</b>`,
							};
						}),
					),
					regimen.note && new Component({ tag: 'p', addClass: ['note'], textContent: regimen.note }),
					new Component({
						addClass: ['actions'],
						append: [
							isNow
								? new Button({ textContent: 'Start a regimen from this', size: 'small', onPointerPress: () => (dialog.close(), this.editRegimen()) })
								: new Button({ textContent: 'Edit the regimen', size: 'small', onPointerPress: () => (dialog.close(), this.editRegimen(regimen)) }),
							batches.size &&
								new Button({ textContent: 'Plan a month of it on Batch day', size: 'small', onPointerPress: () => (dialog.close(), this.planMonth(batches)) }),
						].filter(Boolean),
					}),
				].filter(Boolean),
			}),
		});
	}

	show() {
		const { rows: weighed, perYear, matched } = weighNeeds(this.needs, this.recipes, this.products, this.pantry, this.bought, this.tools);
		const candidates = homemadeCandidates(this.bought, matched, perYear);

		this.weighed = weighed;
		this.content.elem.append(
			...[
				this.needsCard().elem,
				this.needs.length ? this.regimensCard().elem : null,
				candidates.length ? this.worthALook(candidates).elem : null,
				this.recipes.some(recipe => !isRaised(recipe)) ? this.batchDay().elem : null,
				this.needs.length || this.tools.length ? this.toolsCard().elem : null,
				this.needs.length || this.pantry.length ? this.pantryCard().elem : null,
			].filter(Boolean),
		);
	}

	needsCard() {
		const compared = this.weighed.filter(row => row.paced && row.current && row.cheapest);
		const now = compared.reduce((total, row) => total + row.current.year.cost, 0);
		const cheapest = compared.reduce((total, row) => total + row.cheapest.year.cost, 0);
		const making = compared.reduce((total, row) => total + row.cheapest.year.hours, 0);
		const upfront = upfrontOf(compared.map(row => row.cheapest));
		const payback = paybackOf(upfront, now - cheapest);
		const gain = row => (row.paced && row.current && row.cheapest ? row.current.year.cost - row.cheapest.year.cost : -1);
		const missing = this.missingStarters();

		return section(
			'What you use',
			'Each thing the household goes through, and every way of meeting it, made or bought, by what one unit costs. Pick one for its ways side by side',
			compared.length
				? new Component({
						addClass: ['headline'],
						append: [
							new Component({ addClass: ['hero'], textContent: `${money(now - cheapest)}/yr` }),
							new Component({ addClass: ['stat'], innerHTML: `<span>Now</span><b>${money(now)}/yr</b><span>across the ${compared.length} with a known pace</span>` }),
							new Component({
								addClass: ['stat'],
								innerHTML: `<span>The cheapest way on each</span><b>${cheapest < 0 ? `${money(-cheapest)}/yr ahead` : `${money(cheapest)}/yr`}</b><span>${escape([making > 0 ? `${hours(making)} a year making and keeping` : 'all bought', upfrontWords(upfront, payback)].filter(Boolean).join(', '))}</span>`,
							}),
						],
					})
				: null,
			this.weighed.length
				? rows(
						[...this.weighed]
							.sort((a, b) => gain(b) - gain(a) || a.need.name.localeCompare(b.need.name))
							.map(row => {
								const { need, current, cheapest } = row;
								const unit = need.unit;
								const nowText = current ? `now ${current.name}, ${priceWords(current, unit)}` : 'not bought on any receipt';
								const best = cheapest && cheapest.ref !== current?.ref && `cheapest: ${cheapest.name} (${cheapest.kind}), ${priceWords(cheapest, unit)}`;
								const bestText = best || (cheapest ? 'already the cheapest way' : '');
								const saving = gain(row);

								return {
									pressable: true,
									onPointerPress: () => this.openNeed(row),
									innerHTML: `<span class="when">${escape(need.kind || 'Food')}</span><span>${escape(need.name)}${row.paced ? ` <small style="display:inline">${escape(units(row.units, unit))} a year</small>` : ''}<small>${escape([nowText, bestText].filter(Boolean).join(' · '))}</small></span><b style="color: ${saving > 0 ? moneyIn : 'inherit'}">${saving > 0 ? escape(yearly(saving)) : `${row.options.length} ${row.options.length === 1 ? 'way' : 'ways'}`}</b>`,
								};
							}),
					)
				: new EmptyState({
						icon: 'scale-balanced',
						title: 'Nothing here yet',
						message:
							'Start from the starters: mac and cheese, rice sides, muffins, snack bars, fried rice, breakfast sandwiches, burritos and pizza for the freezer, baby and cleaning wipes, laundry, the dishwasher and dish soap, each with what the store sells and a recipe, at rough bulk prices to put your own in',
					}),
			new Component({
				addClass: ['actions'],
				append: [
					new Button({ textContent: 'Add something you use', size: 'small', onPointerPress: () => this.editNeed() }),
					missing.length &&
						new Button({
							textContent: this.needs.length ? `More starters (${missing.length})` : 'Add starters',
							size: 'small',
							onPointerPress: () => this.pickStarters(),
						}),
				].filter(Boolean),
			}),
		);
	}

	regimensCard() {
		const now = weighRegimen(currentRegimen(this.weighed), this.weighed);
		const weighed = this.regimens.map(regimen => weighRegimen(regimen, this.weighed)).sort((a, b) => a.year - b.year);

		return section(
			'Regimens',
			'Whole weeks of choices: for each need, the way it is met and how many a week, costed by the week and the year with the making it takes, against the same amounts bought the way you do now',
			rows([
				...(now.lines.length
					? [
							{
								pressable: true,
								onPointerPress: () => this.openRegimen(now, { isNow: true }),
								innerHTML: `<span class="when">Now</span><span>As you buy now<small>${now.lines.length} ${now.lines.length === 1 ? 'need' : 'needs'} at the pace the receipts show</small></span><b>${money(now.year)}/yr</b>`,
							},
						]
					: []),
				...weighed.map(each => {
					const difference = each.nowYear - each.comparedYear;
					const parts = [
						`${each.lines.length} ${each.lines.length === 1 ? 'need' : 'needs'}`,
						each.week < 0 ? `${cents(-each.week)} a week ahead` : `${cents(each.week)} a week`,
						each.hoursMonth > 0 && `${hours(each.hoursMonth)} a month making`,
						each.nowYear > 0 && `${yearly(difference)} against buying the same the way you do now`,
						upfrontWords(each.upfront, each.payback),
						each.gaps.length && `${each.gaps.length} not counted`,
					].filter(Boolean);

					return {
						pressable: true,
						onPointerPress: () => this.openRegimen(each),
						innerHTML: `<span class="when"></span><span>${escape(each.regimen.name)}<small>${escape(parts.join(' · '))}</small></span><b style="color: ${each.nowYear > 0 ? tone(difference) : 'inherit'}">${each.year < 0 ? `${money(-each.year)}/yr ahead` : `${money(each.year)}/yr`}</b>`,
					};
				}),
			]),
			!weighed.length &&
				new Component({
					tag: 'p',
					addClass: ['note'],
					textContent:
						"A regimen might be five homemade breakfast sandwiches and two bakery muffins a week, with homemade laundry powder for eight loads. Start one from how you buy now and change what you'd change.",
				}),
			new Component({ addClass: ['actions'], append: [new Button({ textContent: 'Add a regimen', size: 'small', onPointerPress: () => this.editRegimen() })] }),
		);
	}

	/** Starts from a receipt item: its starter, the product of a starter already here, or a need of its own */
	startFrom(item) {
		const starter = starterFor(item.name);
		const need = starter && this.needs.find(each => sameName(each.name, starter.name));

		if (starter && !need) {
			return this.addStarters([starter]).then(refused => {
				if (refused) new Notify({ intent: 'danger', content: `Could not add ${starter.name}: ${refused}` });

				this.load();
			});
		}

		if (need) {
			const product = this.products.find(each => each.need === need.id && starter.bought.find(found => sameName(found.name, each.name))?.finds?.test(item.name));

			return product
				? this.save(records.products.update(product.id, { match: [...new Set([...(product.match ?? []), item.name])] }))
				: this.editProduct({ name: item.name, match: [item.name] }, need);
		}

		return this.editNeed({ name: item.name, kind: KIND_OF_CATEGORY[item.category] ?? 'Food' }, { thenProductFrom: item });
	}

	worthALook(candidates) {
		const SHOWN = 6;
		const list = new Component();
		const draw = all => {
			list.empty();
			list.elem.append(rows((all ? candidates : candidates.slice(0, SHOWN)).map(row)).elem);

			if (!all && candidates.length > SHOWN) {
				list.elem.append(new Button({ textContent: `Show all ${candidates.length}`, size: 'small', variant: 'flat', onPointerPress: () => draw(true) }).elem);
			}
		};
		const row = item => {
			const starter = starterFor(item.name);
			const need = starter && this.needs.find(each => sameName(each.name, starter.name));

			return {
				pressable: true,
				onPointerPress: () => this.startFrom(item),
				innerHTML: `<span class="when">${escape(item.category)}</span><span>${escape(item.name)}<small>${item.count}× at ${escape(item.store || 'the store')}, ${cents(item.lastPrice ?? item.total / item.count)} the last time${starter ? ` · ${need ? `add to ${escape(need.name)}` : `start ${escape(starter.name)}`}` : ''}</small></span><b>${money(item.perYear)}/yr</b>`,
			};
		};

		draw(false);

		return section(
			'Worth a look',
			"What your receipts show you buy again and again that nothing here covers yet, the most a year first. Pick one to start from it: a starter where there's one, or a need of your own",
			list,
		);
	}

	batchDay() {
		const list = new Component();
		const draw = () => {
			const planned = this.batched().map(recipe => ({ recipe, batches: Number(recipe.batches) || 0 }));
			const { items, used, buy, unpriced } = shoppingList(planned, this.pantry);
			const making = planned.filter(each => each.batches > 0);

			list.empty();
			list.elem.append(
				...(making.length
					? [
							new Component({
								tag: 'p',
								addClass: ['note'],
								textContent: `Makes ${making.map(({ recipe, batches }) => `${amountLabel(batches * (Number(recipe.makes) || 1))} packs of ${recipe.name.toLowerCase()}`).join(', ')}. The ingredients come to ${cents(used)}; the packages to buy, ${cents(buy)}, the rest staying in the pantry.`,
							}).elem,
							rows(
								items.map(need => ({
									innerHTML: `<span class="when">${need.packages ? `${need.packages} ×` : ''}</span><span>${escape(need.item.name)}<small>${escape(measure(need.amount, need.unit))} for ${escape(need.recipes.join(', '))}${need.packages ? ` · buy ${need.packages} of ${escape(measure(Number(need.item.size), need.unit))}, ${escape(measure(need.left, need.unit))} left` : ''}</small></span><b>${need.buy ? cents(need.buy) : ''}</b>`,
								})),
							).elem,
							unpriced.length &&
								new Component({
									tag: 'p',
									addClass: ['note', 'flag'],
									textContent: `Not counted: ${unpriced.map(each => `${each.line} (${each.recipe})`).join('; ')}`,
								}).elem,
						]
					: [new Component({ tag: 'p', addClass: ['note'], textContent: 'Set how many batches of each to make, or plan a month of a regimen, and the shopping for them adds up here.' }).elem]
				).filter(Boolean),
			);
		};

		draw();

		return section(
			'Batch day',
			'How many batches of each recipe to make, and everything to buy for them: each pantry item over all the recipes, in whole packages',
			this.batchInputs(draw),
			list,
		);
	}

	/** A batches field for each recipe planned; the rest behind a button, so an unplanned day isn't a wall of zeros */
	batchInputs(onChange) {
		const holder = new Component();
		const draw = all => {
			const shown = all ? this.batched() : this.batched().filter(recipe => Number(recipe.batches) > 0);
			const hidden = this.batched().length - shown.length;

			holder.empty();
			holder.elem.append(
				...[
					shown.length &&
						new List({
							noStyle: true,
							addClass: ['upcoming', 'batches'],
							items: shown.map(recipe => ({
								append: [
									this.batchInput(recipe, onChange),
									new Component({ tag: 'span', innerHTML: `${escape(recipe.name)}<small>${Number(recipe.makes) || 1} ${Number(recipe.makes) === 1 ? 'pack' : 'packs'} a batch</small>` }),
									new Component({ tag: 'b' }),
								],
							})),
						}).elem,
					hidden > 0 &&
						new Button({
							textContent: shown.length ? `Plan the other ${hidden} recipes` : `Plan batches of the ${hidden} recipes`,
							size: 'small',
							onPointerPress: () => draw(true),
						}).elem,
				].filter(Boolean),
			);
		};

		draw(false);

		return holder;
	}

	/** How many batches of a recipe to make, saved as it changes */
	batchInput(recipe, onChange) {
		return new Input({
			type: 'number',
			min: 0,
			step: 1,
			value: Number(recipe.batches) || '',
			placeholder: '0',
			'aria-label': `Batches of ${recipe.name}`,
			onChange: async event => {
				recipe.batches = Math.max(0, Number(event.target.value) || 0);
				onChange();

				const refused = failureReason(await records.recipes.update(recipe.id, { batches: recipe.batches }));

				if (refused) new Notify({ intent: 'danger', content: `Could not save the batches: ${refused}` });
			},
		});
	}

	/** Equipment, and the ways that take it: what isn't owned yet is what those ways cost up front */
	toolsCard() {
		const sorted = [...this.tools].sort((a, b) => Number(!!a.owned) - Number(!!b.owned) || a.name.localeCompare(b.name));
		const usedBy = tool =>
			this.weighed.flatMap(row => row.options.filter(option => option.tools.some(each => each.id === tool.id)).map(option => option.name));

		return section(
			'Equipment',
			"What the ways of meeting a need take that you'd have to buy: a chest freezer for a month of frozen meals, a bread machine. What you don't own yet is a cost up front, and each way and regimen shows when its saving pays it back. Pick one to change it",
			sorted.length
				? rows(
						sorted.map(tool => {
							const ways = usedBy(tool);
							const parts = [Number(tool.years) > 0 && `lasts ${tool.years} years`, ways.length ? `for ${ways.join(', ')}` : 'nothing takes it yet', tool.note].filter(Boolean);

							return {
								pressable: true,
								onPointerPress: () => this.editTool(tool),
								innerHTML: `<span class="when">${tool.owned ? 'Owned' : 'To buy'}</span><span>${escape(tool.name)}<small>${escape(parts.join(' · '))}</small></span><b>${Number(tool.price) > 0 ? money(Number(tool.price)) : ''}</b>`,
							};
						}),
					)
				: new Component({ tag: 'p', addClass: ['note'], textContent: 'Nothing yet. Add what a way takes, then tick it on that recipe or product.' }),
			new Component({ addClass: ['actions'], append: [new Button({ textContent: 'Add equipment', size: 'small', onPointerPress: () => this.editTool() })] }),
		);
	}

	pantryCard() {
		const sorted = [...this.pantry].sort((a, b) => a.name.localeCompare(b.name));

		return section(
			'The pantry',
			'What the recipes are made from, at what you pay in bulk; change a price here and every recipe using it follows. Pick one to change it',
			sorted.length
				? rows(
						sorted.map(item => {
							const unit = unitOf(item.unit) ?? 'each';
							const each = Number(item.price) > 0 && Number(item.size) > 0 ? Number(item.price) / Number(item.size) : null;

							return {
								pressable: true,
								onPointerPress: () => this.editPantry(item),
								innerHTML: `<span class="when">${escape(measure(Number(item.size) || 0, unit))}</span><span>${escape(item.name)}<small>${escape([each !== null && `${cents(each)} a${unit === 'each' ? 'piece' : ` ${unit}`}`, item.note].filter(Boolean).join(' · '))}</small>${each === null ? '<small class="flag">no price or size</small>' : ''}</span><b>${Number(item.price) > 0 ? cents(Number(item.price)) : ''}</b>`,
							};
						}),
					)
				: new EmptyState({ icon: 'basket-shopping', title: 'The pantry is empty', message: 'Adding a starter fills in what its recipes need' }),
			new Component({ addClass: ['actions'], append: [new Button({ textContent: 'Add to the pantry', size: 'small', onPointerPress: () => this.editPantry() })] }),
		);
	}
}
