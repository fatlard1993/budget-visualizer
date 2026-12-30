import {
	Button,
	Component,
	EmptyState,
	Form,
	FormDialog,
	Input,
	List,
	Notify,
	Select,
	View,
	failureReason,
	styled,
} from '@vanilla-bean/components';

import {
	categoryTree,
	parseSplit,
	sellsAllSorts,
	splitText,
	suspectLabels,
	uncategorizedPlaces,
} from '../shared/categories';
import { isPeerOrCash } from '../shared/ledger';
import { payeeKey } from '../shared/payee';
import { suggestCategory } from '../shared/suggest';

import { getBudget, getTransactions, plan } from './api';
import { categoryCounts, editTransaction, labelsChanged, onLabelsChanged } from './editTransaction';
import { escape, money } from './format';
import { pageShell, section, viewStyles } from './viewStyles';

const listOf = response => (Array.isArray(response.body) ? response.body : Object.values(response.body ?? {}));

// Categories that aren't spending: never offered for a charge
const NOT_SPENDING = /^(transfer|uncategorized|paycheck|income|interest income|credit card payment|reimbursement|returned purchase|bonus|venmo received)$/i;

const write = async (request, failure) => {
	const saved = await request;
	const refused = failureReason(saved);

	if (refused) new Notify({ intent: 'danger', content: `${failure}: ${refused}` });

	return !refused;
};

/** A row of the lists here: a short lead, what it is, then what can be done with it */
const row = (when, what, ...actions) => ({
	append: [
		new Component({ tag: 'span', addClass: ['when'], textContent: when }),
		what,
		new Component({ tag: 'b', addClass: ['rowButtons'], append: actions.filter(Boolean) }),
	],
});

const said = innerHTML => new Component({ tag: 'span', innerHTML });

/**
 * Walking through categories: uncategorized charges one at a time (or a whole place at once), charges that look filed
 * apart from the rest of their place, bills shared across categories, and the category set itself
 */
export default class Categorize extends styled(
	View,
	theme => `
		${viewStyles(theme)}

		.current {
			display: grid;
			gap: ${theme.space.sm};
			padding: ${theme.space.md};
			border: 1px solid ${theme.colors.border};
			border-radius: 8px;

			.amount { font-size: 1.6em; font-weight: 600; }
			.meta { margin: 0; }
		}

		.choices, .chips, .filed, .splitForm {
			display: flex;
			flex-wrap: wrap;
			gap: ${theme.space.xs};
			align-items: center;
		}

		.choices button.suggested { border-color: ${theme.colors.white}; color: ${theme.colors.white}; }

		.whole { display: flex; gap: ${theme.space.xs}; align-items: center; color: ${theme.colors.muted}; }

		.splitForm select, .splitForm input { width: auto; max-width: 100%; }
		.splitForm input { min-width: 18em; }

		.splitRow { display: grid; gap: ${theme.space.sm}; justify-items: start; }

		.splitRow > .splitForm { justify-self: stretch; }

		.suspects li, .places li { grid-template-columns: 6.5em minmax(0, 1fr) auto; }

		.rowButtons { display: flex; gap: 4px; flex-wrap: wrap; justify-content: flex-end; align-items: flex-start; }

		.chips button { margin: 2px 0; }

		/* On a phone a row's actions go under what it is, so the name keeps the width */
		@media ${theme.media.phone} {
			.suspects li, .places li { grid-template-columns: 6.5em minmax(0, 1fr); }

			.rowButtons { grid-column: 2; justify-content: flex-start; }
		}
	`,
) {
	build() {
		this.body = pageShell(this, 'categorize');
		this.content = new Component({ appendTo: this.body, addClass: ['stack'] });
		this.skipped = new Set();
		onLabelsChanged(this, () => this.load());
		this.load();
	}

	async load() {
		this.content.empty();
		new EmptyState({ loading: true, appendTo: this.content });

		const [transactions, budget, reviewed] = await Promise.all([
			getTransactions(),
			getBudget(),
			plan.reviewed.list(),
		]);
		// A server mid-restart can answer with something that isn't the budget: wait and ask again, a few times
		const incomplete = !budget.body?.plan || !Array.isArray(transactions.body);

		if (incomplete && (this.tries = (this.tries ?? 0) + 1) <= 3) {
			setTimeout(() => this.load(), 1500);

			return;
		}

		this.tries = 0;

		const refused =
			failureReason(transactions) ??
			failureReason(budget) ??
			failureReason(reviewed) ??
			(incomplete ? 'The server answered without the budget' : undefined);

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

		this.transactions = transactions.body;
		this.records = budget.body.plan;
		this.receiptItems = budget.body.receiptItems ?? [];
		this.dismissed = new Set(
			listOf(reviewed)
				.filter(entry => entry.flag.startsWith('label:'))
				.map(entry => entry.flag.slice(6)),
		);
		this.tree = categoryTree(this.transactions);
		this.counts = categoryCounts(this.transactions).filter(category => !NOT_SPENDING.test(category.name));
		this.show();
	}

	show() {
		this.content.empty();

		const spending = this.transactions.filter(
			transaction => transaction.amount < 0 && !isPeerOrCash(transaction) && transaction.category !== 'Transfer',
		);
		const yearAgo = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
		const lastYear = spending.filter(transaction => transaction.date >= yearAgo);
		const loose = lastYear.filter(transaction => transaction.category === 'Uncategorized');
		const total = lastYear.reduce((sum, transaction) => sum - transaction.amount, 0);
		const looseTotal = loose.reduce((sum, transaction) => sum - transaction.amount, 0);
		const suspects = suspectLabels(this.transactions).filter(
			suspect => !this.dismissed.has(suspect.transaction.splitOf ?? suspect.transaction.id),
		);
		const splitPlaces = (this.records.places ?? []).filter(place => parseSplit(place.split).length);

		this.content.elem.append(
			section(
				'Categorize',
				'Make every charge land where it belongs: the uncategorized ones, the ones that look filed apart from the rest of their place, and bills shared across categories',
				new Component({
					addClass: ['headline'],
					innerHTML: [
						['Sorted, last 12 months', `${total ? Math.round(((total - looseTotal) / total) * 100) : 100}%`],
						['Uncategorized', `${money(looseTotal)}<small> ${loose.length} charges</small>`],
						['Maybe mislabeled', String(suspects.length)],
						['Split bills', String(splitPlaces.length)],
					]
						.map(([label, value]) => `<div class="stat"><span>${label}</span><b>${value}</b></div>`)
						.join(''),
				}),
			).elem,
			this.queueCard(spending).elem,
			this.placesCard().elem,
			this.suspectsCard(suspects).elem,
			this.splitsCard(spending, splitPlaces).elem,
			this.receiptItemsCard().elem,
			this.treeCard().elem,
		);
	}

	/** One uncategorized charge at a time, newest first, with the categories most likely to fit it */
	queueCard(spending) {
		const queue = spending
			.filter(transaction => transaction.category === 'Uncategorized' && !this.skipped.has(transaction.id))
			.sort((a, b) => b.date.localeCompare(a.date));
		const current = queue[0];

		if (!current)
			return section('One at a time', null, new Component({ tag: 'p', textContent: 'Nothing uncategorized left.' }));

		const key = payeeKey(current.payee ?? '');
		const fromHere = spending.filter(transaction => payeeKey(transaction.payee ?? '') === key);
		const usual =
			categoryCounts(fromHere.filter(transaction => transaction.category !== 'Uncategorized'))[0]?.name ??
			(sellsAllSorts(key) ? undefined : suggestCategory(current.payee, this.transactions)?.category);
		const suggestions = [...new Set([usual, ...this.counts.slice(0, 10).map(category => category.name)].filter(Boolean))];
		const many = fromHere.filter(transaction => transaction.category === 'Uncategorized').length;
		const mixed = sellsAllSorts(key);
		const whole = new Input({ type: 'checkbox', checked: many > 1 && !mixed, 'aria-label': 'Every charge from here' });
		const typed = new Input({
			placeholder: 'Or type one',
			suggestions: this.counts.map(category => category.name),
			'aria-label': 'Category',
		});
		const file = async category => {
			if (!category) return;

			const everyCharge = whole.elem.checked;
			const done = everyCharge
				? await this.filePlace({ key, payee: current.payee }, category)
				: await write(
						plan.labels.create({ transaction: current.splitOf ?? current.id, category }),
						'Could not file it',
					);

			if (done) labelsChanged();
		};

		return section(
			'One at a time',
			`${queue.length} uncategorized, newest first`,
			new Component({
				addClass: ['current'],
				innerHTML: `
					<span class="amount">${money(-current.amount, { cents: true })}</span>
					<b>${escape(current.payee)}</b>
					<p class="meta">${current.date} · ${escape(current.account ?? '')}${current.original && current.original !== current.payee ? ` · ${escape(current.original)}` : ''}</p>
					${usual ? `<p class="meta">Other charges here are mostly <b>${escape(usual)}</b></p>` : ''}`,
			}),
			new Component({
				addClass: ['choices'],
				append: suggestions.map(
					category =>
						new Button({
							textContent: category,
							variant: 'chip',
							addClass: ['chip', ...(category === usual ? ['suggested'] : [])],
							onPointerPress: () => file(category),
						}),
				),
			}),
			new Component({
				addClass: ['choices'],
				append: [
					typed,
					new Button({ textContent: 'File', onPointerPress: () => file(String(typed.options.value ?? '').trim()) }),
					new Button({
						textContent: 'Split it…',
						size: 'small',
						onPointerPress: () => editTransaction(current, { categories: this.counts }),
					}),
					new Button({
						textContent: 'Skip',
						size: 'small',
						onPointerPress: () => {
							this.skipped.add(current.id);
							this.show();
						},
					}),
				],
			}),
			new Component({
				tag: 'label',
				addClass: ['whole'],
				append: [
					whole,
					new Component({
						tag: 'span',
						textContent: mixed
							? `Every charge from here (${many} uncategorized): this place sells all sorts, so one at a time is safer`
							: `Every charge from here, now and later (${many} uncategorized)`,
					}),
				],
			}),
		);
	}

	/** Uncategorized charges grouped by place, the most money first */
	placesCard() {
		const places = uncategorizedPlaces(this.transactions)
			.slice(0, 60)
			.map(place => ({ ...place, guess: place.mixed ? null : suggestCategory(place.name, this.transactions) }));
		const filed = (this.records.places ?? []).filter(place => place.category);
		const list = new List({
			noStyle: true,
			addClass: ['upcoming', 'places'],
			items: places.map(place =>
				row(
					money(place.total),
					said(
						`${escape(place.name)}<small>${place.count} charge${place.count === 1 ? '' : 's'}, last ${place.last}${place.mixed ? ' · <em class="flag">sells all sorts: better one at a time</em>' : ''}${place.guess ? ` · looks like <b>${escape(place.guess.category)}</b> (${escape(place.guess.why)})` : ''}</small>`,
					),
					place.guess &&
						new Button({
							textContent: `File under ${place.guess.category}`,
							size: 'small',
							onPointerPress: async () => {
								if (await this.filePlace({ key: place.key, payee: place.name }, place.guess.category)) labelsChanged();
							},
						}),
					new Button({
						textContent: 'File it',
						size: 'small',
						onPointerPress: () => this.askPlace({ key: place.key, payee: place.name }),
					}),
				),
			),
		});
		const guessed = places.filter(place => place.guess);

		const acceptAll = guessed.length
			? new Button({
					textContent: `Accept all ${guessed.length} proposals`,
					onPointerPress: async () => {
						for (const place of guessed) await this.filePlace({ key: place.key, payee: place.name }, place.guess.category);

						labelsChanged();
					},
				})
			: null;

		return section(
			'By place',
			'File a place under a category and every charge from it moves there, now and as new ones come in. Where a place\'s name says what it is, or other places sharing a word were filed already, it\'s proposed: one tap to accept',
			acceptAll,
			filed.length
				? new Component({
						addClass: ['filed'],
						append: [
							new Component({ tag: 'span', addClass: ['meta'], textContent: 'Filed:' }),
							...filed.map(
								place =>
									new Button({
										textContent: `${place.payee || place.name} → ${place.category}`,
										size: 'small',
										onPointerPress: () => this.askPlace({ key: place.name, payee: place.payee }),
									}),
							),
						],
					})
				: null,
			places.length ? list : new Component({ tag: 'p', textContent: 'Nothing uncategorized left.' }),
		);
	}

	askPlace({ key, payee }) {
		const existing = (this.records.places ?? []).find(place => place.name === key);

		new FormDialog({
			header: `File ${payee}`,
			inputs: [
				{
					key: 'category',
					label: 'Category (type to search, or a new name; empty takes it back out)',
					suggestions: this.counts.map(category => category.name),
				},
			],
			data: { category: existing?.category ?? '' },
			onSave: async body => {
				const request = this.placeRequest({ key, payee }, String(body.category ?? '').trim());

				if (!request) return;

				const saved = await request;

				// A refused save shows on the dialog's failure line
				if (!failureReason(saved)) labelsChanged();

				return saved;
			},
		});
	}

	/** The request that files every charge from a place under one category (or back out of it when there's none) */
	placeRequest({ key, payee }, category) {
		const existing = (this.records.places ?? []).find(place => place.name === key);

		if (existing) return plan.places.update(existing.id, { category });

		return category ? plan.places.create({ name: key, payee, category }) : null;
	}

	/** Every charge from a place under one category (or back out of it when there's none) */
	async filePlace(place, category) {
		const request = this.placeRequest(place, category);

		return request ? write(request, category ? 'Could not file it' : 'Could not take it back out') : false;
	}

	/** Charges filed apart from nearly every other charge at the same place */
	suspectsCard(suspects) {
		const shown = suspects.slice(0, 40);
		const list = new List({
			noStyle: true,
			addClass: ['upcoming', 'suspects'],
			items: shown.map(suspect =>
				row(
					suspect.transaction.date,
					said(
						`${escape(suspect.transaction.payee)} · ${money(-suspect.transaction.amount, { cents: true })}<small>Filed under <b>${escape(suspect.transaction.category)}</b>; ${suspect.count} of ${suspect.of} charges here are <b>${escape(suspect.majority)}</b></small>`,
					),
					new Button({
						textContent: `Make it ${suspect.majority}`,
						size: 'small',
						onPointerPress: () => this.fixSuspect(suspect),
					}),
					new Button({
						textContent: 'Keep it',
						size: 'small',
						onPointerPress: () => this.keepSuspect(suspect),
					}),
				),
			),
		});

		return section(
			'Maybe mislabeled',
			'A charge filed differently from nearly every other charge at the same place (three in four agree, at least four charges): a slip, or something out of the ordinary. What you filed yourself is never questioned',
			shown.length ? list : new Component({ tag: 'p', textContent: 'Nothing looks out of place.' }),
		);
	}

	/** A charge filed apart from the rest of its place, moved under what the rest are */
	async fixSuspect(suspect) {
		const done = await write(
			plan.labels.create({ transaction: suspect.transaction.splitOf ?? suspect.transaction.id, category: suspect.majority }),
			'Could not move it',
		);

		if (done) labelsChanged();
	}

	/** A charge filed apart from the rest of its place, kept where it is and asked about no more */
	async keepSuspect(suspect) {
		const id = suspect.transaction.splitOf ?? suspect.transaction.id;
		const done = await write(
			plan.reviewed.create({ flag: `label:${id}`, note: `${suspect.transaction.category} is right` }),
			'Could not keep it',
		);

		if (done) {
			this.dismissed.add(id);
			this.show();
		}
	}

	/** Places whose bills are shared across categories, and a way to set one up */
	splitsCard(spending, splitPlaces) {
		const totals = new Map();

		for (const transaction of spending) {
			const key = payeeKey(transaction.payee ?? '');

			if (!key) continue;

			const entry = totals.get(key) ?? { key, name: transaction.payee, total: 0, count: 0 };

			entry.total -= transaction.amount;
			entry.count += transaction.splitOf ? transaction.share : 1;
			totals.set(key, entry);
		}

		const biggest = [...totals.values()].sort((a, b) => b.total - a.total).slice(0, 30);
		const form = new Form({
			addClass: ['splitForm'],
			data: { place: biggest.find(place => sellsAllSorts(place.key))?.key ?? biggest[0]?.key, split: '' },
			inputs: [
				{
					key: 'place',
					label: 'Place',
					InputComponent: Select,
					options: biggest.map(place => ({
						label: `${place.name} · ${money(place.total)} over ${Math.round(place.count)} charges${sellsAllSorts(place.key) ? ' · sells all sorts' : ''}`,
						value: place.key,
					})),
				},
				{
					key: 'split',
					label: 'Shares',
					placeholder: 'Groceries 70, Home 20, Kids 10',
					validate: value =>
						parseSplit(value ?? '').length ? null : 'Write two or more categories with shares: Groceries 70, Home 30',
				},
			],
		});
		const save = async () => {
			if (form.hasErrors()) return;

			const key = form.options.data.place;
			const parts = parseSplit(form.options.data.split);
			const place = biggest.find(each => each.key === key);
			const existing = (this.records.places ?? []).find(each => each.name === key);
			const done = existing
				? await write(plan.places.update(existing.id, { split: splitText(parts) }), 'Could not split it')
				: await write(plan.places.create({ name: key, payee: place?.name ?? key, split: splitText(parts) }), 'Could not split it');

			if (done) labelsChanged();
		};
		const list = new List({
			noStyle: true,
			addClass: ['upcoming', 'places'],
			items: splitPlaces.map(place =>
				row(
					'split',
					said(`${escape(place.payee || place.name)}<small>${escape(place.split)}</small>`),
					new Button({ textContent: 'Stop splitting', size: 'small', onPointerPress: () => stopSplitting(place) }),
				),
			),
		});

		const stopSplitting = async place => {
			if (!(await write(plan.places.update(place.id, { split: '' }), 'Could not stop it'))) return;

			labelsChanged();
			new Notify({
				content: `Stopped splitting ${place.payee || place.name}`,
				timeout: 6000,
				actions: [
					{
						textContent: 'Undo',
						onPointerPress: async () => {
							if (await write(plan.places.update(place.id, { split: place.split }), "Could not split it again"))
								labelsChanged();
						},
					},
				],
			});
		};

		// Charges the receipts split on their own, one row per charge (its parts share its id)
		const fromReceipts = [
			...new Map(
				this.transactions
					.filter(transaction => transaction.receipt && transaction.splitOf)
					.map(transaction => [transaction.splitOf, transaction]),
			).values(),
		]
			.sort((a, b) => b.date.localeCompare(a.date))
			.slice(0, 12);
		const learnedCount = new Set(
			this.transactions.filter(transaction => transaction.receipt?.learned).map(transaction => transaction.splitOf),
		).size;
		const receipts = fromReceipts.length
			? new List({
					noStyle: true,
					addClass: ['upcoming'],
					items: fromReceipts.map(transaction => ({
						innerHTML: `<span class="when">${transaction.date}</span><span>${escape(transaction.bank?.payee ?? transaction.payee)} · ${transaction.receipt.learned ? `as its ${transaction.receipt.learned} receipts usually are` : 'from its receipt'}<small>${escape(transaction.split)}${transaction.receipt.items.length ? ` · ${escape(transaction.receipt.items.slice(0, 4).join(', '))}${transaction.receipt.items.length > 4 ? '…' : ''}` : ''}</small></span><b></b>`,
					})),
				})
			: null;

		return section(
			'Split bills',
			"Charges with a receipt (Amazon's and eBay's order exports) split on their own by what each item cost. For a place without receipts (Costco, Walmart), set its shares and every charge from it counts that way. A single charge can have its own split from its relabel button",
			learnedCount
				? new Component({
						tag: 'p',
						addClass: ['note'],
						textContent: `${learnedCount} more charges without a receipt are shared the way their store's receipts usually are.`,
					})
				: null,
			receipts,
			splitPlaces.length ? list : null,
			new Component({
				addClass: ['splitRow'],
				append: [form, new Button({ textContent: 'Split it', onPointerPress: save })],
			}),
		);
	}

	/**
	 * The items on receipts, by name, in one category at a time (Shopping first: where cryptic names land): file one
	 * and it's sorted that way on every receipt it's on, and its store's usual split follows
	 */
	receiptItemsCard() {
		const categories = [...new Set(this.receiptItems.map(item => item.category))].sort();
		const fallback = categories.includes('Shopping') ? 'Shopping' : categories[0];
		const showing = categories.includes(this.itemCategory) ? this.itemCategory : fallback;
		const shown = this.receiptItems.filter(item => item.category === showing).slice(0, 60);
		const filed = new Map((this.records.receiptItems ?? []).map(item => [item.name.trim().toUpperCase(), item]));
		const picker = new Select({
			'aria-label': 'Which category',
			options: categories.map(category => ({
				label: `${category} · ${this.receiptItems.filter(item => item.category === category).length} items`,
				value: category,
			})),
			value: showing,
			onChange: event => {
				this.itemCategory = event.target.value;
				this.show();
			},
		});
		const list = new List({
			noStyle: true,
			addClass: ['upcoming', 'places'],
			items: shown.map(item =>
				row(
					money(item.total),
					said(
						`${escape(item.name)}<small>${item.count}× · ${escape(item.store)}${filed.has(item.name.trim().toUpperCase()) ? ' · filed by you' : ''}</small>`,
					),
					new Button({ textContent: 'File it', size: 'small', onPointerPress: () => fileItem(item) }),
				),
			),
		});

		const fileItem = item => {
			const existing = filed.get(item.name.trim().toUpperCase());

			new FormDialog({
				header: `File ${item.name}`,
				inputs: [
					{
						key: 'category',
						label: 'Category, on every receipt it is on (empty goes back to the guess)',
						suggestions: this.counts.map(category => category.name),
					},
				],
				data: { category: existing?.category ?? '' },
				onSave: async body => {
					const category = String(body.category ?? '').trim();
					let request;

					if (!category && existing) request = plan.receiptItems.delete(existing.id);
					else if (existing) request = plan.receiptItems.update(existing.id, { category });
					else if (category) request = plan.receiptItems.create({ name: item.name, category });

					if (!request) return;

					const saved = await request;

					// A refused save shows on the dialog's failure line
					if (!failureReason(saved)) labelsChanged();

					return saved;
				},
			});
		};

		return section(
			'Receipt items',
			'What receipts bought, by item, in one category at a time. Store receipts shorten names, so a guess lands in Shopping when it can\'t tell: file an item once and it sorts that way on every receipt, and the store\'s usual split follows',
			categories.length ? new Component({ addClass: ['splitForm'], append: [picker] }) : null,
			shown.length ? list : new Component({ tag: 'p', textContent: 'No receipts yet.' }),
		);
	}

	/** The categories, what each holds, and which of the bank's feed it */
	treeCard() {
		const names = this.tree.map(node => node.name);
		const choices = this.records.categories ?? [];
		const list = new List({
			noStyle: true,
			addClass: ['upcoming'],
			items: this.tree.map(node =>
				row(
					node.count.toLocaleString('en-US'),
					new Component({
						tag: 'span',
						append: [
							new Component({ tag: 'b', textContent: node.name }),
							new Component({
								tag: 'small',
								addClass: ['chips'],
								append: node.from.map(
									source =>
										new Button({
											textContent: `${source.name} ${source.count}`,
											size: 'small',
											tooltip: `Move ${source.name}`,
											onPointerPress: () => move(source.name),
										}),
								),
							}),
						],
					}),
				),
			),
		});

		const move = name => {
			const existing = choices.find(choice => choice.name === name);

			new FormDialog({
				header: `Where ${name} goes`,
				inputs: [{ key: 'into', label: 'Under (empty puts it back where it started)', suggestions: names }],
				data: { into: existing?.into ?? '' },
				onSave: async body => {
					const into = String(body.into ?? '').trim();
					let request;

					if (!into && existing) request = plan.categories.delete(existing.id);
					else if (existing) request = plan.categories.update(existing.id, { into });
					else if (into) request = plan.categories.create({ name, into });

					if (!request) return;

					const saved = await request;

					// A refused save shows on the dialog's failure line
					if (!failureReason(saved)) labelsChanged();

					return saved;
				},
			});
		};

		return section(
			'The category set',
			"Fewer than the bank's ninety-odd: near-duplicates folded together, the bank's own kept underneath. Pick one of the bank's to move it under another, or type a new name to start one",
			list,
		);
	}
}
