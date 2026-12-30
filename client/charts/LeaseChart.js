import { Component } from '@vanilla-bean/components';

import { moneyIn, moneyOut } from '../colors';
import { escape, money, monthLabel } from '../format';

import { hideTooltip, showTooltip } from './tooltip';

const HEIGHT = 250;
const PAD = { top: 44, right: 10, bottom: 24, left: 56 };
const BAND = 26;

/** A band's label as room allows: all of it, the first name, or nothing */
const fitted = (label, name, wide) => {
	if (wide > label.length * 6.5) return label;

	return wide > 40 ? name.split(/[ &]/)[0] : '';
};

const niceStep = span => {
	const raw = span / 4;
	const power = 10 ** Math.floor(Math.log10(raw || 1));

	return [1, 2, 2.5, 5, 10].map(each => each * power).find(each => each >= raw) ?? raw;
};

/**
 * A rental month by month: across the top who lived there (each stay a band with its rent, empty months left blank),
 * below each month's rent in rising in green, its power falling in red, and the month's net as a dot. Hover a month
 * for its numbers; picking one hands it back
 * @param {{ timeline: { month: string, tenants: string[], owed: number, received: number, power: number | null }[],
 *   stays: { name: string, from: string, to?: string, rent?: number }[], onPick?: Function }} options
 */
export default class LeaseChart extends Component {
	constructor({ timeline, stays, onPick, ...options }) {
		super({ addClass: ['leaseChart', ...(onPick ? ['pickable'] : [])], ...options });

		this.timeline = timeline;
		this.stays = stays;
		this.onPick = onPick;
		this.draw(900);

		new ResizeObserver(([entry]) => {
			const width = Math.round(entry.contentRect.width);

			if (width && width !== this.width) this.draw(width);
		}).observe(this.elem);

		this.elem.addEventListener('pointermove', event => {
			const month = this.timeline[event.target.closest('[data-index]')?.dataset.index];

			if (!month) return hideTooltip();

			const net = month.received - (month.power ?? 0) - (month.shared ?? 0) - (month.costs ?? 0);

			showTooltip(
				`<b>${monthLabel(month.month)}</b><br>${month.tenants.length ? escape(month.tenants.join(', ')) : 'Empty'}<br>${money(month.received)} rent in${month.owed ? ` of ${money(month.owed)}` : ''}${month.power == null ? '' : `<br>${money(month.power)} power`}${month.shared ? `<br>${money(month.shared)} shared bills` : ''}${month.costs ? `<br>${money(month.costs)} upkeep` : ''}<br><b>${money(net, { signed: true })} net</b>`,
				event,
			);
		});
		this.elem.addEventListener('pointerleave', hideTooltip);
		this.elem.addEventListener('click', event => {
			const month = this.timeline[event.target.closest('[data-index]')?.dataset.index];

			if (month && this.onPick) this.onPick(month);
		});
	}

	draw(width) {
		this.width = width;

		const months = this.timeline;
		const slot = (width - PAD.left - PAD.right) / Math.max(months.length, 1);
		const high = Math.max(...months.map(month => Math.max(month.received, month.owed)), 1);
		const low = Math.max(...months.map(month => (month.power ?? 0) + (month.shared ?? 0) + (month.costs ?? 0)), 1);
		const step = niceStep(high + low);
		const top = Math.ceil(high / step) * step;
		const bottom = -Math.ceil(low / step) * step;
		const plotTop = PAD.top + BAND;
		const y = value => plotTop + ((top - value) / (top - bottom)) * (HEIGHT - plotTop - PAD.bottom);
		const ticks = [];

		for (let tick = bottom; tick <= top + 0.001; tick += step) ticks.push(tick);

		const x = index => PAD.left + index * slot;
		const indexOf = month => months.findIndex(each => each.month === month);
		const bar = Math.max(1, slot - (slot > 6 ? 2 : 0));
		// Who lived there: one band per stay, running from its first month to its last (or the last month shown)
		const bands = this.stays
			.map(stay => {
				const from = Math.max(0, indexOf(stay.from.slice(0, 7)));
				const last = stay.to ? indexOf(stay.to.slice(0, 7)) : months.length - 1;
				const to = last < 0 ? months.length - 1 : last;
				const wide = (to - from + 1) * slot;
				const label = `${stay.name}${stay.rent ? ` · ${money(stay.rent)}/mo` : ' · rent?'}`;

				return `
					<g class="leaseBand">
						<title>${escape(stay.name)}: ${escape(stay.from)} to ${escape(stay.to || 'now')}${stay.rent ? `, ${money(stay.rent)} a month` : ''}</title>
						<rect x="${x(from) + 1}" y="${PAD.top}" width="${Math.max(2, wide - 2)}" height="${BAND - 6}" rx="4" />
						<text x="${x(from) + 7}" y="${PAD.top + (BAND - 6) / 2}" dominant-baseline="central">${escape(fitted(label, stay.name, wide))}</text>
					</g>`;
			})
			.join('');
		// Empty months: a faint dash in the band row
		const empty = months
			.map((month, index) => (month.tenants.length ? '' : `<rect class="leaseEmpty" x="${x(index)}" y="${PAD.top + (BAND - 6) / 2 - 1}" width="${slot}" height="2" />`))
			.join('');
		const every = Math.max(1, Math.ceil(64 / slot));

		this.elem.innerHTML = `
			<svg viewBox="0 0 ${width} ${HEIGHT}" role="img" aria-label="Rent in and power, month by month">
				<text class="leaseHead" x="${PAD.left}" y="${PAD.top - 10}">Who lived there</text>
				${ticks
					.map(
						tick => `
						<line class="${tick === 0 ? 'zero' : 'grid'}" x1="${PAD.left}" x2="${width - PAD.right}" y1="${y(tick)}" y2="${y(tick)}" />
						<text class="tick" x="${PAD.left - 8}" y="${y(tick)}" text-anchor="end" dominant-baseline="middle">${money(Math.abs(tick))}</text>`,
					)
					.join('')}
				${empty}
				${bands}
				${months
					.map((month, index) => {
						const out = (month.power ?? 0) + (month.shared ?? 0) + (month.costs ?? 0);
						const net = month.received - out;
						const owedLine = month.owed ? `<line class="leaseOwed" x1="${x(index) + 1}" x2="${x(index) + bar}" y1="${y(month.owed)}" y2="${y(month.owed)}" />` : '';

						return `
							<rect class="leaseIn" x="${x(index) + 1}" y="${y(month.received)}" width="${bar}" height="${Math.max(0, y(0) - y(month.received))}" fill="${moneyIn}" />
							<rect class="leaseOut" x="${x(index) + 1}" y="${y(0)}" width="${bar}" height="${Math.max(0, y(-out) - y(0))}" fill="${moneyOut}" />
							${owedLine}
							${month.power == null && !month.received && !month.costs && !month.shared ? '' : `<circle class="leaseNet" cx="${x(index) + 1 + bar / 2}" cy="${Math.max(plotTop, Math.min(y(bottom), y(net)))}" r="${Math.min(3, Math.max(1.5, slot / 5))}" />`}
							${index % every === 0 ? `<text class="tick" x="${x(index) + slot / 2}" y="${HEIGHT - 6}" text-anchor="middle">${monthLabel(month.month).slice(0, 3)} ${month.month.slice(2, 4)}</text>` : ''}
							<rect class="leaseHit" data-index="${index}" x="${x(index)}" y="${PAD.top}" width="${slot}" height="${HEIGHT - PAD.top - PAD.bottom}" />`;
					})
					.join('')}
			</svg>
			<p class="legend">
				<span><i style="background: ${moneyIn}"></i>Rent in</span>
				<span><i style="background: ${moneyOut}"></i>Its power, shared bills and upkeep</span>
				<span><i class="netKey"></i>Net</span>
				<span><i class="owedKey"></i>Rent owed</span>
			</p>`;
	}
}
