import {
	Button,
	Component,
	EmptyState,
	FormDialog,
	Select,
	View,
	failureReason,
	styled,
} from '@vanilla-bean/components';

import { counterpartyOf, exchanges } from '../shared/counterparties';
import { isTransfer } from '../shared/ledger';
import { monthRange } from '../shared/months';

import { getBudget, getTransactions, plan } from './api';
import { hoverTooltip } from './charts/tooltip';
import { dateLabel, escape, money } from './format';
import { onLabelsChanged } from './editTransaction';
import { openLineDetail } from './LineDetail';
import { pageShell, section, viewStyles } from './viewStyles';
import { moneyIn, moneyOut } from './colors';

const STORAGE_KEY = 'budget-visualizer:people';
const PAID = moneyOut;
const RECEIVED = moneyIn;

const remembered = () => {
	try {
		return localStorage.getItem(STORAGE_KEY) ?? '12';
	} catch {
		return '12';
	}
};

const remember = value => {
	try {
		localStorage.setItem(STORAGE_KEY, value);
	} catch {
		// A private window keeps no storage: the page starts on the last 12 months next time
	}
};

const isoDay = date => date.toISOString().slice(0, 10);

/** A day, with its year when it isn't this one */
const whenLabel = iso =>
	iso.startsWith(String(new Date().getFullYear())) ? dateLabel(iso) : `${dateLabel(iso)} ${iso.slice(0, 4)}`;

/** Which way the money leans with someone, in words */
const leaning = entry => {
	if (!entry.paid || !entry.received) return '';

	if (Math.abs(entry.net) < 1) return 'even';

	return entry.net > 0 ? `${money(entry.net)} more came back` : `${money(-entry.net)} more went out`;
};

/** People in the same group (a couple) read as one row, their own rows inside it */
const grouped = entries => {
	const groups = new Map();

	for (const entry of entries) {
		const key = entry.group || entry.key;
		const group = groups.get(key) ?? {
			key,
			name: entry.group || entry.name,
			relation: entry.group ? '' : entry.relation,
			members: [],
			paid: 0,
			received: 0,
			count: 0,
			last: '',
			transactions: [],
		};

		group.members.push(entry);
		group.paid += entry.paid;
		group.received += entry.received;
		group.count += entry.count;
		group.last = entry.last > group.last ? entry.last : group.last;
		group.transactions.push(...entry.transactions);
		groups.set(key, group);
	}

	return [...groups.values()].map(group => ({ ...group, net: group.received - group.paid }));
};

export default class People extends styled(
	View,
	theme => `
		${viewStyles(theme)}

		.controls {
			display: flex;
			gap: ${theme.space.sm};

			select { width: auto; }
		}

		.flows { display: grid; gap: 2px; }

		.flowHead, .flowRow {
			display: grid;
			grid-template-columns: minmax(8em, 14em) minmax(0, 1fr) minmax(0, 1fr) 11.5em;
			align-items: center;
			gap: ${theme.space.sm};
			font-variant-numeric: tabular-nums;
		}

		.flowHead {
			font-size: 0.75em;
			color: ${theme.colors.muted};

			span:nth-child(2) { text-align: right; }
			span:last-child { text-align: right; }
		}

		.flowRow {
			padding: 4px;
			border-radius: 4px;
			cursor: pointer;
			font-size: 0.9em;
			line-height: 1.3;

			&:hover { background: ${theme.colors.raised}; }

			small { display: block; color: ${theme.colors.muted}; }
			&.member { padding-left: 1.4em; font-size: 0.85em; }

			.side { display: flex; align-items: center; gap: 6px; }
			.side.paid { flex-direction: row-reverse; }
			.bar { height: 10px; border-radius: 4px; min-width: 2px; }
			.side.paid .bar { background: ${PAID}; }
			.side.received .bar { background: ${RECEIVED}; }
			.amount { font-size: 0.85em; white-space: nowrap; }
			.lean { text-align: right; font-size: 0.85em; color: ${theme.colors.muted}; }

			@media ${theme.media.phone} {
				grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);

				> span:first-child { grid-column: 1 / -1; }
				.lean { grid-column: 1 / -1; text-align: left; }
			}
		}

		@media ${theme.media.phone} {
			.flowHead { display: none; }
		}

	`,
) {
	build() {
		this.body = pageShell(this, 'people');
		this.window = remembered();
		this.controls = new Component({ appendTo: this.body, addClass: ['controls'] });
		this.content = new Component({ appendTo: this.body, addClass: ['stack'] });
		onLabelsChanged(this, () => this.load());
		this.load();
	}

	async load() {
		new EmptyState({ loading: true, appendTo: this.content });

		const [transactions, people, budget] = await Promise.all([getTransactions(), plan.people.list(), getBudget()]);
		const refused = failureReason(transactions) ?? failureReason(people);

		this.content.empty();

		if (refused) {
			new EmptyState({
				appendTo: this.content,
				icon: 'triangle-exclamation',
				title: 'Could not read the transactions',
				message: refused,
				action: {
					textContent: 'Try again',
					onPointerPress: () => {
						this.content.empty();
						this.load();
					},
				},
			});

			return;
		}

		this.transactions = transactions.body;
		this.people = Array.isArray(people.body) ? people.body : Object.values(people.body ?? {});
		// The kids' savings and what each paycheck sends them, when the budget could be read
		this.kids = failureReason(budget) ? [] : (budget.body.plan?.accounts ?? []).filter(account => account.owner);
		this.checks = failureReason(budget) ? [] : (budget.body.pay?.checks ?? []);
		this.show();
	}

	range() {
		const today = new Date();

		if (this.window === 'all') return {};

		if (this.window.length === 4) return { from: `${this.window}-01-01`, to: `${this.window}-12-31` };

		return { from: isoDay(new Date(today.getFullYear(), today.getMonth() - Number(this.window), today.getDate())) };
	}

	showControls() {
		const thisYear = new Date().getFullYear();
		const first = Number(this.transactions.at(-1)?.date.slice(0, 4) ?? thisYear);
		const years = Array.from({ length: thisYear - first + 1 }, (_, index) => String(thisYear - index));

		this.controls.empty();
		this.controls.elem.append(
			new Select({
				'aria-label': 'How far back to look',
				options: [
					{
						label: 'Recent',
						options: [
							{ label: 'Last 12 months', value: '12' },
							{ label: 'Last 24 months', value: '24' },
							{ label: 'All time', value: 'all' },
						],
					},
					{ label: 'A year', options: years.map(year => ({ label: year, value: year })) },
				],
				value: this.window,
				onChange: event => {
					this.window = event.target.value;
					remember(this.window);
					this.show();
				},
			}).elem,
		);
	}

	show() {
		this.showControls();
		this.content.empty();

		const found = exchanges(this.transactions, { people: this.people, ...this.range() });
		// Named people by how much went back and forth; Venmo and Zelle that name nobody go last
		const people = grouped(found.filter(entry => entry.person)).sort(
			(a, b) =>
				Number(Boolean(a.members[0].unnamed)) - Number(Boolean(b.members[0].unnamed)) ||
				b.paid + b.received - (a.paid + a.received),
		);
		const kids = this.kidRows();

		if (kids.length) people.unshift(kids.length > 1 ? this.kidGroup(kids) : kids[0]);

		const places = found.filter(entry => !entry.person);
		const twoWay = places
			.filter(entry => Math.min(entry.paid, entry.received) >= 10)
			.sort((a, b) => Math.min(b.paid, b.received) - Math.min(a.paid, a.received))
			.slice(0, 20);
		const paysUs = places
			.filter(entry => entry.received > 0 && entry.paid < 10)
			.sort((a, b) => b.received - a.received)
			.slice(0, 12);
		const wePay = places
			.filter(entry => entry.paid > 0 && entry.received < 10)
			.sort((a, b) => b.paid - a.paid)
			.slice(0, 15);

		this.content.elem.append(
			section(
				'People',
				'Money to and from people, by their Venmo and Zelle names; a household reads as one, its people inside it',
				people.length
					? this.flows(people, { editable: true })
					: new EmptyState({
							icon: 'user-group',
							title: 'Nobody named here',
							message: 'No Venmo or Zelle payments in these months',
						}),
			).elem,
			section(
				'Back and forth with places',
				'Places you paid that paid something back: refunds, returns, reimbursements, claims',
				twoWay.length
					? this.flows(twoWay)
					: new EmptyState({
							icon: 'arrow-right-arrow-left',
							title: 'Nothing came back from anywhere',
							message: 'No place both paid you and was paid $10 or more in these months',
						}),
			).elem,
			new Component({
				addClass: ['grid'],
				append: [
					section(
						'Pays you',
						'Where money comes from, and nothing goes back',
						this.flows(paysUs, { only: 'received' }),
					),
					section('You pay', 'Where money goes, and nothing comes back', this.flows(wePay, { only: 'paid' })),
				],
			}).elem,
		);
	}

	/** Each kid's savings: what your paychecks sent it over the span picked, and what it holds now */
	kidRows() {
		const { from = '', to = '9999' } = this.range();
		const sameAccount = (a, b) => Boolean(a && b) && (String(a).endsWith(String(b)) || String(b).endsWith(String(a)));

		return this.kids.map(account => {
			// Their account's own history (each paycheck's deposit, and money you moved in), and any paystub deposit it
			// doesn't have yet; its interest is the bank's, not yours
			const fromAccount = this.transactions
				.filter(transaction => transaction.kid === account.owner && transaction.amount > 0 && !/interest/i.test(transaction.category ?? ''))
				.map(transaction => ({ date: transaction.date, amount: transaction.amount, how: /paycheck|payroll/i.test(`${transaction.category} ${transaction.original}`) ? 'Off the paycheck' : 'Moved in by you' }));
			const seen = new Set(fromAccount.map(deposit => `${deposit.date}|${deposit.amount}`));
			const fromStubs = this.checks
				.flatMap(check =>
					(check.deposits ?? []).filter(deposit => sameAccount(deposit.account, account.ends)).map(deposit => ({ date: check.date, amount: deposit.amount, how: 'Off the paycheck' })),
				)
				.filter(deposit => !seen.has(`${deposit.date}|${deposit.amount}`));
			const deposits = [...fromAccount, ...fromStubs]
				.filter(deposit => deposit.date >= from && deposit.date <= to)
				.sort((a, b) => a.date.localeCompare(b.date));

			return {
				key: `kid:${account.owner}`,
				kid: account,
				name: account.owner,
				relation: `Savings: ${money(account.balance ?? 0)} now · $5 a paycheck`,
				paid: deposits.reduce((total, deposit) => total + deposit.amount, 0),
				received: 0,
				count: deposits.length,
				last: deposits.at(-1)?.date ?? '',
				deposits,
			};
		});
	}

	kidGroup(kids) {
		return {
			key: 'kids',
			name: 'Your kids',
			relation: 'Savings off each paycheck',
			members: kids,
			paid: kids.reduce((total, kid) => total + kid.paid, 0),
			received: 0,
			count: kids.reduce((total, kid) => total + kid.count, 0),
			last: kids.map(kid => kid.last).sort().at(-1) ?? '',
			deposits: kids.flatMap(kid => kid.deposits.map(deposit => ({ ...deposit, name: kid.name }))),
		};
	}

	/** A kid's savings deposits, from their account's own history, month by month over the span picked */
	openKids(row) {
		const accounts = row.kid ? [row.kid] : row.members.map(member => member.kid);
		const owners = new Set(accounts.map(account => account.owner));
		const { from, to } = this.range();
		const today = new Date().toISOString().slice(0, 7);
		const first = from?.slice(0, 7) ?? [...row.deposits].sort((a, b) => a.date.localeCompare(b.date))[0]?.date.slice(0, 7) ?? today;

		openLineDetail({
			title: `${row.name}: ${accounts.map(account => `${account.owner}'s savings holds ${money(account.balance ?? 0)}`).join(', ')}`,
			sign: 1,
			months: monthRange(first, (to ?? today).slice(0, 7) > today ? today : (to ?? today).slice(0, 7)),
			pick: all => all.filter(transaction => owners.has(transaction.kid) && transaction.amount > 0 && !/interest/i.test(transaction.category ?? '')),
		});
	}

	/** Rows of paid (to the left) against received (to the right), each opening its transactions when picked */
	flows(entries, { editable = false, only } = {}) {
		const rows = entries.flatMap(entry =>
			entry.members?.length > 1 ? [entry, ...entry.members.map(member => ({ ...member, member: true }))] : [entry],
		);
		const longest = Math.max(...rows.map(row => Math.max(row.paid, row.received)), 1);
		const element = new Component({ addClass: ['flows'] });
		const side = (row, which) =>
			`<span class="side ${which}"><span class="bar" style="width: ${(row[which] / longest) * 62}%"></span><span class="amount">${row[which] ? money(row[which]) : ''}</span></span>`;

		element.elem.innerHTML = `
			<div class="flowHead"><span></span><span>${only === 'received' ? '' : 'you paid'}</span><span>${only === 'paid' ? '' : 'came back'}</span><span></span></div>`;
		// Each one a row the pointer or the keyboard presses to open it
		element.elem.append(
			...rows.map(
				(row, index) =>
					new Component({
						addClass: ['flowRow', ...(row.member ? ['member'] : [])],
						'data-index': index,
						pressable: true,
						onPointerPress: () => this.open(row, editable),
						innerHTML: `
							<span>${escape(row.name)}${row.relation ? `<small>${escape(row.relation)}</small>` : ''}</span>
							${only === 'received' ? '<span></span>' : side(row, 'paid')}
							${only === 'paid' ? '<span></span>' : side(row, 'received')}
							<span class="lean">${escape(leaning(row))}<small>${row.count} · last ${whenLabel(row.last)}</small></span>`,
					}).elem,
			),
		);
		hoverTooltip(element.elem, event => {
			const row = rows[event.target.closest('.flowRow')?.dataset.index];

			if (!row) return null;

			return `<b>${escape(row.name)}</b><br>${money(row.paid)} paid · ${money(row.received)} came back${row.relation ? `<br>${escape(row.relation)}` : ''}<br>pick to see every transaction`;
		});

		return element;
	}

	/** Every transaction with someone over the span picked, and for one person, a way to say who they are */
	open(row, editable) {
		if (row.kid || row.key === 'kids') return this.openKids(row);

		const members = row.members ?? [row];
		const keys = new Set(members.map(member => member.key));
		const one = editable && members.length === 1 ? members[0] : null;
		const known = one && this.people.find(person => person.name.toLowerCase() === one.name.toLowerCase());

		// The same transactions the row added up: the span picked, money between your own accounts left out
		const { from = '', to = '9999' } = this.range();
		const today = new Date().toISOString().slice(0, 7);

		openLineDetail({
			title: row.name,
			months: from ? monthRange(from.slice(0, 7), to === '9999' ? today : to.slice(0, 7)) : undefined,
			pick: transactions =>
				transactions.filter(
					transaction =>
						transaction.date >= from &&
						transaction.date <= to &&
						!isTransfer(transaction) &&
						keys.has(counterpartyOf(transaction, this.people).key),
				),
			actions: one
				? [
						new Button({
							textContent: known ? `Edit who ${one.name} is` : `Say who ${one.name} is`,
							size: 'small',
							onPointerPress: () => this.edit(known ?? { name: one.name }),
						}),
					]
				: [],
		});
	}

	edit(person) {
		new FormDialog({
			header: person.id ? `Edit ${person.name}` : `Who is ${person.name}?`,
			inputs: [
				{ key: 'name', label: 'Name' },
				{ key: 'relation', label: 'Who they are', placeholder: "Kim's brother" },
				{ key: 'group', label: 'Household', placeholder: 'Kim & Lee: people in one household read as one' },
				{ key: 'match', label: 'Other names', placeholder: 'Names they go by on Venmo or Zelle, comma separated' },
				{
					key: 'since',
					label: 'Those names are theirs since',
					placeholder: "2026-03-01: when they took over someone else's account; empty for always",
				},
			],
			data: { ...person, match: (person.match ?? []).join(', ') },
			onSave: async ({ id: _id, _v, ...body }) => {
				body.match = String(body.match ?? '')
					.split(',')
					.map(word => word.trim())
					.filter(Boolean);

				const saved = person.id ? await plan.people.update(person.id, body) : await plan.people.create(body);

				if (!failureReason(saved)) {
					this.people = [...this.people.filter(each => each.id !== saved.body.id), saved.body];
					this.show();
				}

				return saved;
			},
		});
	}
}
