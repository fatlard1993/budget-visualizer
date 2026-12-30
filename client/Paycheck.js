import { Component, EmptyState, List, View, failureReason, styled } from '@vanilla-bean/components';

import { getBudget } from './api';
import ColumnChart from './charts/ColumnChart';
import SplitBar from './charts/SplitBar';
import { dateLabel, escape, money, percent } from './format';
import { pageShell, section, viewStyles } from './viewStyles';
import { moneyIn, moneyOut } from './colors';

const COLORS = { tax: moneyOut, saving: '#3987e5', benefit: '#9085e9', net: moneyIn };
const KIND_WORDS = { tax: 'Taxes', saving: 'Saved for later', benefit: 'Insurance' };

const stat = (label, value) => `<div class="stat"><span>${label}</span><b>${value}</b></div>`;

const rows = items => new List({ noStyle: true, addClass: ['upcoming', 'payRows'], items });

const row = (when, what, amount) => ({
	innerHTML: `<span class="when">${when}</span><span>${what}</span><b>${amount}</b>`,
});

export default class Paycheck extends styled(
	View,
	theme => `
		${viewStyles(theme)}

		.payRows li { grid-template-columns: 8em 1fr auto; }

		@media ${theme.media.phone} {
			.payRows li { grid-template-columns: 1fr auto; row-gap: 0; }

			.payRows .when { grid-column: 1 / -1; font-size: 0.8em; }
		}

		.payRows .kind { color: ${theme.colors.muted}; }

		.payRows .added { color: ${theme.colors.muted}; font-size: 0.875em; }
	`,
) {
	build() {
		this.body = pageShell(this, 'pay');
		this.load();
	}

	async load() {
		const loading = new EmptyState({ loading: true, appendTo: this.body });
		const response = await getBudget();
		const refused = failureReason(response);

		loading.destroy();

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

		const { pay, plan: records } = response.body;
		// A direct deposit to an account held for a kid reads by whose it is
		const held = (records?.accounts ?? []).filter(account => account.owner && account.ends);

		for (const deposit of pay?.deposits ?? []) {
			const kid = held.find(account => String(account.ends).endsWith(String(deposit.account)) || String(deposit.account).endsWith(String(account.ends)));

			if (kid) deposit.name = `${kid.owner}'s savings`;
		}

		if (!pay) {
			new EmptyState({
				appendTo: this.body,
				icon: 'file-invoice-dollar',
				title: 'No paystubs yet',
				message: 'Drop paystub PDFs into the transactions folder and they show here',
			});

			return;
		}

		this.showPay(pay);
	}

	showPay(pay) {
		const year = amount => money(amount * pay.perYear);
		const added = pay.adds.saving + pay.adds.benefits;

		this.body.elem.append(
			section(
				'Each paycheck',
				`${pay.employer}, ${pay.perYear} paychecks a year · from the stub paid ${dateLabel(pay.date)}`,
				new Component({
					addClass: ['headline'],
					innerHTML: [
						stat('Pay', `${money(pay.pay)} <em>${year(pay.pay)} a year</em>`),
						stat('Lands in the bank', `${money(pay.net)} <em>${percent(pay.net / pay.pay)} of it</em>`),
						stat(`${escape(pay.employer)} adds`, `${money(added)} <em>${year(added)} a year</em>`),
					].join(''),
				}),
				new SplitBar({
					income: pay.pay,
					parts: [
						{ name: 'Taxes', amount: pay.taxes, color: COLORS.tax },
						{ name: 'Saved for later', amount: pay.saving, color: COLORS.saving },
						{ name: 'Insurance', amount: pay.benefits, color: COLORS.benefit },
						{ name: 'Take-home', amount: pay.net, color: COLORS.net },
					],
				}),
			).elem,
		);

		const kindRows = kind => {
			const items = pay.items.filter(item => item.kind === kind && (item.you || item.company));

			return items.map(item =>
				row(
					`<span class="kind">${KIND_WORDS[kind]}</span>`,
					`${escape(item.name)}${item.company ? ` <span class="added">+ ${money(item.company, { cents: true })} from ${escape(pay.employer)}</span>` : ''}`,
					`${money(item.you, { cents: true })} <span class="added">${year(item.you)}/yr</span>`,
				),
			);
		};

		this.body.elem.append(
			section(
				'Where it goes',
				'What comes out of each paycheck, and what the employer pays beside it, a check and a year at a time',
				rows([...kindRows('tax'), ...kindRows('saving'), ...kindRows('benefit')]),
			).elem,
		);

		this.body.elem.append(
			section(
				`What ${pay.employer} pays beyond your pay`,
				'Never reaches your bank account, but it is part of what the job is worth',
				new Component({
					addClass: ['headline'],
					innerHTML: [
						stat('Into your HSA', `${money(pay.adds.saving)} <em>${year(pay.adds.saving)} a year</em>`),
						stat('Toward insurance', `${money(pay.adds.benefits)} <em>${year(pay.adds.benefits)} a year</em>`),
						stat('Pay with benefits', `${year(pay.pay + added)} <em>a year</em>`),
					].join(''),
				}),
				!pay.items.some(item => item.kind === 'saving' && /401/.test(item.name) && item.company) &&
					new Component({
						tag: 'p',
						addClass: ['note'],
						textContent: `No 401k match: the ${money(pay.items.find(item => /401/.test(item.name))?.you ?? 0)} a paycheck going in is all yours.`,
					}),
			).elem,
		);

		this.body.elem.append(
			section(
				'Where the take-home lands',
				'Split across accounts on payday',
				rows(
					pay.deposits.map(deposit =>
						row(
							`<span class="kind">${percent(deposit.amount / pay.net)}</span>`,
							escape(deposit.name),
							money(deposit.amount, { cents: true }),
						),
					),
				),
			).elem,
		);

		const { ytd } = pay;

		this.body.elem.append(
			section(
				`${ytd.year} so far`,
				`From ${pay.checks.filter(check => check.date.startsWith(ytd.year)).length} paychecks`,
				new Component({
					addClass: ['headline'],
					innerHTML: [
						stat('Paid', money(ytd.gross)),
						stat('Taxes', money(ytd.taxes)),
						stat('Saved', `${money(ytd.saving)} <em>+ ${money(ytd.companySaving)} added</em>`),
						stat('Landed', money(ytd.net)),
					].join(''),
				}),
				new ColumnChart({
					color: COLORS.net,
					bars: pay.checks.map(check => ({
						label: dateLabel(check.date),
						value: check.net,
						detail: `<b>${dateLabel(check.date)}</b><br>${money(check.gross, { cents: true })} pay · ${money(check.net, { cents: true })} landed`,
					})),
				}),
			).elem,
		);
	}
}
