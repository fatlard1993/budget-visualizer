import {
	Card,
	Component,
	EmptyState,
	List,
	SectionLabel,
	View,
	failureReason,
	styled,
	theme,
} from '@vanilla-bean/components';

import { getBudget } from './api';

import { pageShell, section, viewStyles } from './viewStyles';

import BarList from './charts/BarList';
import LineChart from './charts/LineChart';
import { legendItem } from './charts/SplitBar';
import { colorForGroup, debtColors, moneyIn, moneyOut, paymentColors } from './colors';
import { dateLabel, escape, money, monthLabel, spanLabel } from './format';

const debtFacts = debt => {
	if (debt.revolving)
		return `${debt.rate}% · about ${money(debt.thisMonth.interest)} a month in interest; Plan ahead shows paying it down`;

	return debt.paysOff
		? `${debt.rate}% · paid off ${monthLabel(debt.payoff)} (${spanLabel(debt.monthsLeft)}) · ${money(debt.interestLeft)} interest to go`
		: `${debt.rate}% · the payment doesn't cover the interest, so this never pays off`;
};

export default class Accounts extends styled(View, viewStyles) {
	build() {
		this.body = pageShell(this, 'accounts');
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

		this.renderBudget(response.body);
	}

	renderBudget(summary) {
		const groupColor = Object.fromEntries(summary.groups.map((group, index) => [group.id, colorForGroup(index)]));

		new Component({
			appendTo: this.body,
			append: [
				new Component({
					tag: 'p',
					addClass: ['meta'],
					textContent: summary.transactions?.count
						? `${summary.transactions.count.toLocaleString('en-US')} transactions, ${dateLabel(summary.transactions.from)} ${summary.transactions.from.slice(0, 4)} to ${dateLabel(summary.transactions.to)} ${summary.transactions.to.slice(0, 4)}${summary.imported?.added ? ` · ${summary.imported.added.toLocaleString('en-US')} just imported` : ''}`
						: 'No bank exports imported yet: drop a CSV into the transactions folder',
				}),
			],
		});

		if (summary.checks.length) {
			new Card({
				appendTo: this.body,
				accent: theme.colors.warning,
				addClass: ['checks'],
				innerHTML: `
					<h2>Some totals in the file don't add up</h2>
					<ul>${summary.checks
						.map(
							check =>
								`<li><b>${escape(check.where)}</b> says ${money(check.stated)}, the lines make it ${money(check.expected)}. ${escape(check.why)}.</li>`,
						)
						.join('')}</ul>`,
			});
		}

		if (summary.debts.debts.length) this.body.elem.append(this.debtsSection(summary.debts).elem);

		for (const card of summary.cards ?? []) this.body.elem.append(this.cardSection(card).elem);


		for (const plan of summary.retirement ?? []) this.body.elem.append(this.retirementSection(plan).elem);

		if (summary.transactions?.amazon)
			this.body.elem.append(this.amazonSection(summary.transactions.amazon, summary.lines, groupColor).elem);
	}

	/** What runs through a card each month, and the autopay that keeps up with it */
	cardSection(card) {
		const months = card.months.length;
		const carried = card.balance > 0 || card.interest > 1;
		const cashBack = card.charges * 0.015;

		return section(
			`What runs through ${card.account}`,
			`A month on average, over the last ${months} whole months`,
			new Component({
				addClass: ['headline'],
				innerHTML: [
					['Goes on it', money(card.charges)],
					['Paid', money(card.paid)],
					['Interest', money(card.interest)],
					['Autopay at least', money(card.autopay)],
				]
					.map(([label, value]) => `<div class="stat"><span>${label}</span><b>${value}</b></div>`)
					.join(''),
			}),
			new Component({
				tag: 'p',
				addClass: ['note'],
				innerHTML: carried
					? `<b>${money(card.autopay)} a month covers what goes on it and its interest</b>, so the balance stops growing; anything over that pays it down. While a balance is carried, new charges usually take interest from the day they're made: cash back at 1.5% on ${money(card.charges)} is about ${money(cashBack)} a month, against ${money(card.interest)} in interest. The cash back comes out ahead once the card is paid in full every month.`
					: `<b>Autopay the full statement balance</b>: about ${money(card.autopay)} a month. Paid in full, charges take no interest, and cash back at 1.5% is about ${money(cashBack)} a month.`,
			}),
			new BarList({
				keepOrder: true,
				rows: card.months.map(row => ({
					name: monthLabel(row.month),
					amount: row.charges,
					color: moneyOut,
					detail: `${money(row.charges)} on it · ${money(row.paid)} paid · ${money(row.interest)} interest`,
				})),
			}),
		);
	}

	amazonSection({ byMonth, latest, biggest, count, sorted }, lines, groupColor) {
		const shopping = lines.groups.flatMap(group => group.items).find(item => /shopping/i.test(item.name));
		const monthName = iso => new Date(`${iso}-01T00:00`).toLocaleString('en-US', { month: 'short', year: 'numeric' });

		return section(
			'Amazon',
			`${count} items ordered${shopping ? ` · your Shopping line is ${money(shopping.amount)}/mo` : ''}`,
			new BarList({
				keepOrder: true,
				rows: byMonth.map(({ month, total }) => ({
					name: monthName(month),
					amount: total,
					color: shopping && total > shopping.amount ? moneyOut : '#3987e5',
					detail: `<b>${monthName(month)}</b> · ${money(total)} on Amazon${shopping ? `<br>${total > shopping.amount ? 'over' : 'under'} the Shopping line by ${money(Math.abs(total - shopping.amount))}` : ''}`,
				})),
			}),
			...(sorted ? this.amazonSorted(sorted, lines, groupColor) : []),
			new SectionLabel({ textContent: `Biggest in ${monthName(latest)}` }),
			new List({
				noStyle: true,
				addClass: ['upcoming'],
				items: biggest.map(item => ({
					innerHTML: `<span class="when">${dateLabel(item.date)}</span><span>${escape(item.item)}</span><b>${money(item.total)}</b>`,
				})),
			}),
		);
	}

	amazonSorted({ months, lines: sortedLines, unsortedMonthly, unsorted }, lines, groupColor) {
		const budgetLine = name =>
			lines.groups
				.map(group => ({ group, item: group.items.find(item => item.name.toLowerCase() === name.toLowerCase()) }))
				.find(found => found.item);
		const unsortedColor = '#8f8f8f';

		return [
			new SectionLabel({ textContent: 'Sorted into your lines' }),
			new Component({
				tag: 'p',
				addClass: ['subtitle'],
				textContent: `A month on average, over the last ${months} months, sorted by your rules`,
			}),
			new BarList({
				rows: [
					...sortedLines.map(({ line, monthly }) => {
						const found = budgetLine(line);

						return {
							name: line,
							amount: monthly,
							color: found ? groupColor[found.group.id] : unsortedColor,
							detail: `<b>${escape(line)}</b> · ${money(monthly)}/mo from Amazon${
								found
									? `<br>the budget line is ${money(found.item.amount)}/mo`
									: '<br>no budget line has this name: check the rule'
							}`,
						};
					}),
					{
						name: 'Not sorted yet',
						amount: unsortedMonthly,
						color: unsortedColor,
						detail: '<b>Not sorted yet</b><br>a rule with a word from these sorts them',
					},
				].filter(row => row.amount > 0),
			}),
			...(unsorted.length
				? [
						new Component({
							tag: 'p',
							addClass: ['note'],
							style: { margin: '12px 0 4px' },
							textContent: 'Most spent, not sorted yet (a rule with a word from one sorts it):',
						}),
						new List({
							noStyle: true,
							addClass: ['upcoming'],
							items: unsorted.slice(0, 6).map(entry => ({
								innerHTML: `<span class="when">${entry.count}×</span><span>${escape(entry.item)}</span><b>${money(entry.total)}</b>`,
							})),
						}),
					]
				: []),
		];
	}

	retirementSection(plan) {
		const year = iso => iso.slice(0, 4);
		const day = iso => `${dateLabel(iso)} ${year(iso)}`;
		const isHsa = plan.plan === 'HSA';
		const stats = [
			typeof plan.balance === 'number' && ['Balance now', money(plan.balance)],
			['You put in', money(plan.you)],
			[isHsa ? 'Employer added' : 'Employer match', money(plan.employer)],
			plan.dividends && ['Dividends', money(plan.dividends)],
			plan.interest && ['Interest', money(plan.interest)],
			plan.spent && ['Spent on care', money(-plan.spent)],
			plan.fees && ['Fees', money(plan.fees)],
		].filter(Boolean);
		const pace = `${money(plan.monthly.you)}/mo from you and ${money(plan.monthly.employer)}/mo from your employer`;

		return section(
			isHsa ? 'Health savings · HSA' : `Retirement · ${plan.plan}`,
			`${day(plan.from)} to ${day(plan.to)}`,
			new Component({
				tag: 'p',
				addClass: ['note'],
				innerHTML: plan.stopped
					? `<em class="flag">No contributions since ${day(plan.lastContribution)}.</em> Before that: ${pace}.`
					: `Lately ${pace}.`,
			}),
			new Component({
				addClass: ['headline'],
				style: { margin: '12px 0' },
				innerHTML: stats
					.map(([label, value]) => `<div class="stat"><span>${label}</span><b>${value}</b></div>`)
					.join(''),
			}),
			new BarList({
				keepOrder: true,
				rows: plan.byYear.map(entry => ({
					name: entry.year,
					amount: entry.you + entry.employer,
					color: moneyIn,
					detail: `<b>${entry.year}</b><br>${money(entry.you)} from you · ${money(entry.employer)} from your employer`,
				})),
			}),
			...(plan.holdings.length
				? [
						new SectionLabel({
							textContent: plan.holdings.some(holding => holding.shares) ? 'Shares held' : 'Put into each fund',
						}),
						new List({
							noStyle: true,
							addClass: ['upcoming'],
							items: plan.holdings.map(holding => ({
								innerHTML: `<span class="when">fund</span><span>${escape(holding.investment)}</span><b>${
									holding.shares
										? holding.shares.toLocaleString('en-US', { maximumFractionDigits: 3 })
										: `${money(holding.invested)} in`
								}</b>`,
							})),
						}),
					]
				: []),
			typeof plan.balance === 'number'
				? null
				: new Component({
						tag: 'p',
						addClass: ['note'],
						textContent:
							"This history has no prices, so today's value isn't in it: the balance from the plan's site goes in its account.",
					}),
		);
	}

	debtsSection({ debts, owed, interestThisMonth }) {
		const colored = debts.map((debt, index) => ({ ...debt, color: debtColors[index % debtColors.length] }));
		const charted = colored.filter(debt => debt.yearly?.length > 1);
		const shownParts = Object.entries(paymentColors).filter(([key]) => colored.some(debt => debt.thisMonth?.[key] > 0));

		const row = debt => {
			const name = `<span class="name"><i style="background: ${debt.color}"></i><b>${escape(debt.name)}</b></span>`;

			if (debt.missing) {
				return {
					innerHTML: `${name}<b>${debt.payment ? `${money(debt.payment)}/mo` : ''}</b>
						<span class="missing">Needs its ${debt.missing.join(' and ')} to show a payoff</span>`,
				};
			}

			if (debt.paidOff)
				return { innerHTML: `${name}<b>Paid off</b><span class="facts">since ${monthLabel(debt.paidOff)}</span>` };

			const split = debt.thisMonth;
			const facts = debtFacts(debt);
			const parts = split
				? Object.entries(paymentColors)
						.filter(([key]) => split[key] > 0)
						.map(
							([key, color]) =>
								`<span style="flex: ${split[key]}; background: ${color}" title="${key} ${money(split[key])}"></span>`,
						)
						.join('')
				: '';
			const splitWords =
				split && !debt.revolving
					? `This month: ${money(split.interest)} interest, ${money(split.principal)} off the balance${split.escrow ? `, ${money(split.escrow)} escrow` : ''}`
					: '';

			return {
				innerHTML: `${name}<b>${money(debt.balanceNow)}</b>
					<span class="facts">${facts}</span>
					${parts ? `<span class="split">${parts}</span><span class="facts">${splitWords}</span>` : ''}`,
			};
		};

		return section(
			'Debts',
			owed ? `${money(owed)} owed · ${money(interestThisMonth)} of this month's payments is interest` : null,
			charted.length
				? new LineChart({
						label: 'What is owed on each debt from now until it is paid off',
						series: charted.map(debt => ({
							name: debt.name,
							color: debt.color,
							endMarker: true,
							points: debt.yearly.map(point => ({ month: point.month, value: point.balance })),
						})),
					})
				: null,
			shownParts.length
				? new List({
						noStyle: true,
						addClass: ['legend'],
						items: shownParts.map(([key, color]) => legendItem(color, key === 'principal' ? 'off the balance' : key)),
					})
				: null,
			new List({ noStyle: true, addClass: ['debts'], items: colored.map(row) }),
		);
	}
}
