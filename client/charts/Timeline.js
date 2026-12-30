import { Component } from '@vanilla-bean/components';

import { escape, money } from '../format';

import { moneyIn, moneyOut } from '../colors';
import { eventMarks } from './eventMarks';
import { hideTooltip, showTooltip } from './tooltip';

const ROW = 24;
const WIDE = { top: 22, right: 76, bottom: 8, left: 190, name: 26 };
// A phone gives the lanes the room: shorter names, no monthly column
const NARROW = { top: 22, right: 8, bottom: 8, left: 108, name: 13 };
const at = iso => new Date(`${iso}T00:00`).getTime();

/**
 * Lanes of contracts across time: each one's span from start to stop (dashed on to when it's next due while still
 * going), a mark per payment as tall as its amount, missed periods as gaps marked below the lane, price changes as a
 * diamond and money returned as a tick above
 * @param {object} options
 * @param {object[]} options.contracts from findContracts, with `{ heading, monthly, count }` rows between groups
 * @param {string} options.from first day shown
 * @param {string} options.to last day shown
 * @param {Function} [options.onPick] (contract) when a lane is picked
 * @param {{ name: string, date: string }[]} [options.events] life's events, marked across the lanes
 */
export default class Timeline extends Component {
	constructor({ contracts, from, to, onPick, events, ...options }) {
		super({ addClass: ['flowChart', 'timeline', ...(onPick ? ['pickable'] : [])], ...options });

		this.contracts = contracts;
		this.events = events;
		this.from = from;
		this.to = to;
		this.draw(900);

		new ResizeObserver(([entry]) => {
			const width = Math.round(entry.contentRect.width);

			if (width && width !== this.width) this.draw(width);
		}).observe(this.elem);

		const laneAt = event => {
			const row = contracts[event.target.closest('[data-lane]')?.dataset.lane];

			return row?.heading ? null : row;
		};

		this.elem.addEventListener('pointermove', event => {
			const contract = laneAt(event);

			if (!contract) return hideTooltip();

			showTooltip(
				`<b>${escape(contract.name)}</b><br>${escape(contract.cadence)}, about ${money(contract.typical)} · ${money(contract.monthly)}/mo<br>${contract.first} to ${contract.active ? `now (next ${contract.next})` : contract.last}${contract.missed.length ? `<br>${contract.missed.length} missed` : ''}${contract.steps.length ? `<br>price ${contract.steps.map(step => `${money(step.from)} → ${money(step.to)}`).join(', ')}` : ''}${contract.returnedTotal ? `<br>${money(contract.returnedTotal)} came back` : ''}`,
				event,
			);
		});
		this.elem.addEventListener('pointerleave', hideTooltip);

		if (onPick)
			this.elem.addEventListener('click', event => {
				const contract = laneAt(event);

				if (contract) onPick(contract);
			});
	}

	draw(width) {
		const { contracts } = this;
		const start = at(this.from);
		const end = at(this.to);
		const PAD = width < 600 ? NARROW : WIDE;
		const plot = width - PAD.left - PAD.right;
		const x = iso => PAD.left + ((Math.min(Math.max(at(iso), start), end) - start) / (end - start)) * plot;
		const height = PAD.top + contracts.length * ROW + PAD.bottom;
		const years = [];
		const today = new Date().toISOString().slice(0, 10);

		const yearGap = Math.max(1, Math.ceil((end - start) / (365 * 864e5) / (plot / 60)));

		for (let year = new Date(start).getFullYear() + 1; at(`${year}-01-01`) <= end; year += yearGap) years.push(year);

		const heading = (row, index) => {
			const y = PAD.top + index * ROW + ROW / 2 + 3;

			return `
				<g class="heading">
					<text class="headingLabel" x="8" y="${y}" dominant-baseline="middle">${escape(row.heading)}</text>
					<line class="headingRule" x1="${PAD.left}" x2="${width - PAD.right}" y1="${y}" y2="${y}" />
					${PAD === WIDE ? `<text class="laneValue headingValue" x="${width - PAD.right + 8}" y="${y}" dominant-baseline="middle">${money(row.monthly)}/mo</text>` : ''}
				</g>`;
		};

		const lane = (contract, index) => {
			if (contract.heading) return heading(contract, index);

			const y = PAD.top + index * ROW + ROW / 2;
			const color = contract.direction === 'in' ? moneyIn : moneyOut;
			const biggest = Math.max(...contract.payments.map(payment => payment.amount), 1);
			const shown = contract.payments.filter(payment => at(payment.date) >= start && at(payment.date) <= end);
			const stop = contract.active ? today : contract.last;
			const label = contract.name.length > PAD.name ? `${contract.name.slice(0, PAD.name - 1)}…` : contract.name;

			return `
				<g data-lane="${index}" class="lane${contract.active ? '' : ' ended'}">
					<rect class="laneHit" x="0" y="${y - ROW / 2}" width="${width}" height="${ROW}" />
					<text class="laneLabel" x="${PAD.left - 10}" y="${y}" text-anchor="end" dominant-baseline="middle">${escape(label)}</text>
					<line class="span" x1="${x(contract.first)}" x2="${x(stop)}" y1="${y}" y2="${y}" style="stroke: ${color}" />
					${contract.active ? `<line class="span due" x1="${x(stop)}" x2="${x(contract.next)}" y1="${y}" y2="${y}" style="stroke: ${color}" />` : ''}
					${shown
						.map(payment => {
							const tall = 3 + (payment.amount / biggest) * 8;

							return `<rect x="${x(payment.date) - 1.25}" y="${y - tall}" width="2.5" height="${tall * 2}" rx="1" style="fill: ${color}" />`;
						})
						.join('')}
					${contract.missed
						.filter(month => at(`${month}-15`) >= start)
						.map(month => `<circle class="missed" cx="${x(`${month}-15`)}" cy="${y + 8}" r="2.5" />`)
						.join('')}
					${contract.steps
						.filter(step => at(step.date) >= start)
						.map(step => `<path class="step" d="M${x(step.date)},${y - 9} l4,4 l-4,4 l-4,-4 z" />`)
						.join('')}
					${contract.returned
						.filter(back => at(back.date) >= start)
						.map(
							back =>
								`<line class="returned" x1="${x(back.date)}" x2="${x(back.date)}" y1="${y - 11}" y2="${y - 6}" />`,
						)
						.join('')}
					${PAD === WIDE ? `<text class="laneValue" x="${width - PAD.right + 8}" y="${y}" dominant-baseline="middle">${money(contract.monthly)}/mo</text>` : ''}
				</g>`;
		};

		this.width = width;
		const marks = eventMarks(
					this.events,
					event => {
						const day = event.date.length > 7 ? event.date : `${event.date}-01`;

						return at(day) >= start && at(day) <= end ? x(day) : null;
					},
					{ top: PAD.top - 6, bottom: height - PAD.bottom, left: PAD.left, right: width - PAD.right, pins: 'top' },
				);

		this.elem.innerHTML = `
			<svg viewBox="0 0 ${width} ${height}" style="height: ${height}px" role="img" aria-label="${contracts.length} recurring contracts across time">
				${years
					.map(
						year => `
							<line class="grid" x1="${x(`${year}-01-01`)}" x2="${x(`${year}-01-01`)}" y1="${PAD.top - 6}" y2="${height - PAD.bottom}" />
							<text class="tick" x="${x(`${year}-01-01`)}" y="12" text-anchor="middle">${year}</text>`,
					)
					.join('')}
				<line class="today" x1="${x(today)}" x2="${x(today)}" y1="${PAD.top - 6}" y2="${height - PAD.bottom}" />
				${contracts.map(lane).join('')}
				${marks.svg}
			</svg>${marks.legend}`;
	}
}
