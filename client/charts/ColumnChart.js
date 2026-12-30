import { Component } from '@vanilla-bean/components';

import { money } from '../format';

import { eventMarks } from './eventMarks';
import { hideTooltip, showTooltip } from './tooltip';

const HEIGHT = 220;
const PAD = { top: 12, right: 8, bottom: 26, left: 64 };

const steps = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000, 250000, 500000];

/** The scale for columns: `values` set the height, `count` the columns (a reference line can reach above them) */
export const columnScale = (values, width, count = values.length) => {
	const high = Math.max(0, ...values);
	const low = Math.min(0, ...values);
	const step = steps.find(size => (high - low) / size <= 5) ?? 1000000;
	const top = Math.ceil(high / step) * step || step;
	const bottom = Math.floor(low / step) * step;

	return {
		y: value => PAD.top + ((top - value) / (top - bottom)) * (HEIGHT - PAD.top - PAD.bottom),
		ticks: Array.from({ length: Math.round((top - bottom) / step) + 1 }, (_, index) => bottom + index * step),
		slot: (width - PAD.left - PAD.right) / Math.max(count, 1),
	};
};

/** A column's rounded top: up from its bottom edge, round over, and back down */
const roundedTop = (x, top, bottom, width, radius) =>
	`M${x},${bottom} V${top + radius} Q${x},${top} ${x + radius},${top} H${x + width - radius} Q${x + width},${top} ${x + width},${top + radius} V${bottom} Z`;

/**
 * Columns, one per bar given, each worth its value; labels are thinned to what fits under them. A bar with `parts`
 * stacks them, the first at the bottom, a sliver of the page between each
 * @param {{ label: string, short?: string, value: number, detail: string, color?: string, parts?: { value: number, color: string }[] }[]} bars
 * @param {number} [width]
 * @param {string} [color]
 * @param {Function} [format] how the scale's ticks read; money by default
 * @param {{ name: string, date: string }[]} [events] marked at the column whose `month` they fall in
 * @param {{ value: number, label: string } | null} [reference] a dashed line across at a value, a plan say
 */
export const columnChartSvg = (bars, width = 720, color = '#3987e5', format = money, events = [], reference = null) => {
	const { y, ticks, slot } = columnScale(
		[...bars.map(bar => bar.value), ...(reference ? [reference.value] : [])],
		width,
		bars.length,
	);
	const gap = slot > 6 ? 2 : 0;
	const every = Math.max(1, Math.ceil(56 / slot));
	const radius = Math.min(4, (slot - gap) / 2);

	const marks = eventMarks(
				events,
				event => {
					const index = bars.findIndex(bar => bar.month && bar.month === event.date.slice(0, 7));

					return index < 0 ? null : PAD.left + index * slot + slot / 2;
				},
				{ top: PAD.top, bottom: HEIGHT - PAD.bottom, left: PAD.left, right: width - PAD.right },
			);

	return `
		<svg viewBox="0 0 ${width} ${HEIGHT}" role="img" aria-label="${bars.length} columns">
			${ticks
				.map(
					tick => `
						<line class="${tick === 0 ? 'zero' : 'grid'}" x1="${PAD.left}" x2="${width - PAD.right}" y1="${y(tick)}" y2="${y(tick)}" />
						<text class="tick" x="${PAD.left - 8}" y="${y(tick)}" text-anchor="end" dominant-baseline="middle">${format(tick)}</text>`,
				)
				.join('')}
			${bars
				.map((bar, index) => {
					const x = PAD.left + index * slot + gap / 2;
					const top = y(Math.max(bar.value, 0));
					const height = Math.max(Math.abs(y(bar.value) - y(0)), bar.value ? 1 : 0);

					if (bar.parts) {
						let base = 0;

						const shown = bar.parts.filter(part => part.value > 0);
						const stack = shown
							.map((part, at) => {
								const bottom = y(base) - (at ? 1 : 0);

								base += part.value;

								const top = y(base) + (at < shown.length - 1 ? 1 : 0);

								return at === shown.length - 1
									? `<path class="column" data-index="${index}" style="fill: ${part.color}" d="${roundedTop(x, top, bottom, slot - gap, Math.min(radius, (bottom - top) / 2))}" />`
									: `<rect class="column" data-index="${index}" style="fill: ${part.color}" x="${x}" y="${top}" width="${slot - gap}" height="${Math.max(0, bottom - top)}" />`;
							})
							.join('');

						return `${stack}${index % every === 0 ? `<text class="tick" x="${x + (slot - gap) / 2}" y="${HEIGHT - 8}" text-anchor="middle">${bar.short ?? bar.label}</text>` : ''}
							<rect class="columnHit" data-index="${index}" x="${PAD.left + index * slot}" y="0" width="${slot}" height="${HEIGHT - PAD.bottom}" />`;
					}

					return `
						<path class="column" data-index="${index}" style="fill: ${bar.color ?? color}" d="${
							bar.value >= 0
								? `M${x},${top + height} V${top + radius} Q${x},${top} ${x + radius},${top} H${x + slot - gap - radius} Q${x + slot - gap},${top} ${x + slot - gap},${top + radius} V${top + height} Z`
								: `M${x},${top} H${x + slot - gap} V${top + height} H${x} Z`
						}" />
						${index % every === 0 ? `<text class="tick" x="${x + (slot - gap) / 2}" y="${HEIGHT - 8}" text-anchor="middle">${bar.short ?? bar.label}</text>` : ''}
						<rect class="columnHit" data-index="${index}" x="${PAD.left + index * slot}" y="0" width="${slot}" height="${HEIGHT - PAD.bottom}" />`;
				})
				.join('')}
			${
				reference
					? `<line class="reference" x1="${PAD.left}" x2="${width - PAD.right}" y1="${y(reference.value)}" y2="${y(reference.value)}" />
						<text class="referenceLabel" x="${width - PAD.right}" y="${y(reference.value) - 4}" text-anchor="end">${reference.label}</text>`
					: ''
			}
			${marks.svg}
		</svg>${marks.legend}`;
};

/** A column chart redrawn at the width shown; hovering a column tells its detail, and picking one hands it back */
export default class ColumnChart extends Component {
	constructor({ bars, color, format, events, reference, onPick, ...options }) {
		super({ addClass: ['flowChart', 'columnChart', ...(onPick ? ['pickable'] : [])], ...options });

		this.bars = bars;
		this.color = color;
		this.format = format;
		this.events = events;
		this.reference = reference;
		this.draw(720);

		new ResizeObserver(([entry]) => {
			const width = Math.round(entry.contentRect.width);

			if (width && width !== this.width) this.draw(width);
		}).observe(this.elem);

		const barAt = event => bars[event.target.closest('.columnHit')?.dataset.index];

		this.elem.addEventListener('pointermove', event => {
			const bar = barAt(event);

			this.elem.querySelectorAll('.column.hover').forEach(column => column.classList.remove('hover'));

			if (!bar) return hideTooltip();

			this.elem
				.querySelectorAll(`.column[data-index="${bars.indexOf(bar)}"]`)
				.forEach(column => column.classList.add('hover'));
			showTooltip(bar.detail, event);
		});
		this.elem.addEventListener('pointerleave', () => {
			hideTooltip();
			this.elem.querySelectorAll('.column.hover').forEach(column => column.classList.remove('hover'));
		});

		if (onPick) {
			this.elem.addEventListener('click', event => {
				const bar = barAt(event);

				if (bar) onPick(bar);
			});
		}
	}

	draw(width) {
		this.width = width;
		this.elem.innerHTML = columnChartSvg(this.bars, width, this.color, this.format, this.events, this.reference);
	}
}
