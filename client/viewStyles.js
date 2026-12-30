import { Card, Component, Content, Link, Toolbar, styled } from '@vanilla-bean/components';

import { moneyIn, moneyOut } from './colors';
import { hrefOf } from './routes';

/** A titled card, the unit every page is built of */
export const section = (title, subtitle, ...content) =>
	new Card({
		append: [
			new Component({ tag: 'h2', textContent: title }),
			subtitle && new Component({ tag: 'p', addClass: ['subtitle'], textContent: subtitle }),
			...content,
		].filter(Boolean),
	});

// The pages by the question they answer: how it's going, where it comes and goes, what you have, what to do. Each one's
// name heads it, as well as naming its link
const NAV = [
	[
		['months', 'Months'],
		['year', 'Year'],
		['slices', 'Slices'],
		['transactions', 'Transactions'],
		['categorize', 'Categorize'],
		['review', 'Review'],
	],
	[
		['recurring', 'Recurring'],
		['people', 'Back & forth'],
		['pay', 'Paycheck'],
	],
	[
		['accounts', 'Accounts'],
		['home', 'Big house'],
		['little', 'Little house'],
		['farm', 'Farm'],
		['homemade', 'Homemade'],
	],
	[
		['events', 'Events'],
		['plan-edit', 'Budget'],
		['plan', 'Plan ahead'],
	],
];

const TITLES = Object.fromEntries(NAV.flat());

const READING_WIDTH = 1100;

// A page's top bar: its own name, then the way between pages. The pages share a line with the name when there's room,
// and run onto lines of their own when there isn't; a phone scrolls them sideways rather than stacking them
const PageBar = styled(
	Toolbar,
	({ colors, media, radius, space }) => `
		row-gap: ${space.sm};

		/* The groups wrap onto more rows rather than running off the edge; a phone swipes one row instead */
		nav {
			display: flex;
			flex: 0 1 auto;
			flex-wrap: wrap;
			align-items: center;
			gap: ${space.sm} ${space.lg};
			min-width: 0;
			max-width: 100%;
		}

		@media ${media.phone} {
			nav {
				flex-wrap: nowrap;
				overflow-x: auto;
				scrollbar-width: none;
			}
		}

		/* Each group of pages is a strip of tabs; the groups sit apart */
		.navGroup {
			display: flex;
			flex-shrink: 0;
			gap: 3px;
		}

		nav a {
			white-space: nowrap;
			padding: ${space.xs} ${space.sm};
			border: 1px solid ${colors.border};
			border-radius: ${radius.sm ?? '6px'};
			background: ${colors.raised};
			color: ${colors.muted};
			text-decoration: none;
		}

		nav a:hover { color: ${colors.white}; border-color: ${colors.muted}; }

		nav a[aria-current='page'] {
			color: ${colors.white};
			background: color-mix(in srgb, ${colors.white} 14%, transparent);
			border-color: ${colors.white};
			box-shadow: inset 0 -2px 0 ${colors.white};
		}
	`,
);

// What a page shows, under its bar: one column of cards that scrolls, kept to a reading width on a wide screen
const PageBody = styled(
	Content,
	({ media, space }) => `
		display: flex;
		flex-direction: column;
		gap: ${space.md};
		padding-block: ${space.lg};
		--content-gutter: ${space.lg};
		--content-column: calc(${READING_WIDTH}px - 2 * ${space.lg});

		> * { flex-shrink: 0; }

		@media ${media.phone} {
			padding-block: ${space.md};
			--content-gutter: ${space.md};
		}
	`,
);

/**
 * Every page's frame: a bar headed with the page's own name over the way between pages (the current one marked), then
 * the page's body, which is what scrolls
 * @param {View} view
 * @param {string} active the page's key in routes.js
 * @returns {Content} the body, for the page to fill
 */
export const pageShell = (view, active) => {
	const nav = new Component({
		tag: 'nav',
		'aria-label': 'Pages',
		append: NAV.map(
			group =>
				new Component({
					addClass: ['navGroup'],
					append: group.map(
						([key, text]) =>
							new Link({
								href: hrefOf(key),
								textContent: text,
								tooltip: false,
								'aria-current': key === active ? 'page' : undefined,
							}),
					),
				}),
		),
	});

	new PageBar({ appendTo: view, variant: 'bar', heading: TITLES[active], append: nav });

	// Where the pages scroll sideways, the current one starts in sight
	requestAnimationFrame(() => {
		const current = nav.elem.querySelector('[aria-current]');

		if (!current || nav.elem.scrollWidth <= nav.elem.clientWidth) return;

		const strip = nav.elem.getBoundingClientRect();
		const link = current.getBoundingClientRect();

		nav.elem.scrollLeft += link.left - strip.left - (strip.width - link.width) / 2;
	});

	return new PageBody({ appendTo: view, column: true });
};

/** The look shared by every page: cards, stats, legends and charts */
export const viewStyles = ({ colors, space, radius, media }) => `
		h2 {
			margin: 0;
			font-size: 1.05em;
			font-weight: 600;
		}

		.subtitle, .meta {
			margin: ${space.xs} 0 ${space.md};
			color: ${colors.muted};
			font-size: 0.875em;
		}

		.meta {
			margin: 0;
		}

		.grid {
			display: grid;
			grid-template-columns: 1fr 1fr;
			gap: ${space.md};
			align-items: start;

			@media ${media.phone} {
				grid-template-columns: 1fr;
			}
		}

		.stack {
			display: flex;
			flex-direction: column;
			gap: ${space.md};
		}

		.checks {
			ul {
				margin: ${space.sm} 0 0;
				padding-left: 1.2em;
			}

			li + li {
				margin-top: ${space.sm};
			}
		}

		.headline {
			display: flex;
			flex-wrap: wrap;
			align-items: flex-end;
			gap: ${space.xl};
		}

		.hero {
			font-size: 3.2em;
			font-weight: 700;
			line-height: 1;
		}

		.stat {
			display: flex;
			flex-direction: column;
			gap: 2px;

			span {
				color: ${colors.muted};
				font-size: 0.875em;
			}

			b {
				font-size: 1.4em;
			}
		}

		.splitBar {
			margin-top: ${space.md};

			.bar {
				display: flex;
				gap: 2px;
				height: 36px;
			}

			.segment {
				display: flex;
				align-items: center;
				padding: 0 ${space.sm};
				min-width: 3px;
				color: white;
				font-weight: 600;
				font-size: 0.875em;
				cursor: default;
			}

			.segment:first-child {
				border-radius: ${radius.sm} 0 0 ${radius.sm};
			}

			.segment:last-child {
				border-radius: 0 ${radius.sm} ${radius.sm} 0;
			}
		}

		.legend {
			display: flex;
			flex-wrap: wrap;
			gap: ${space.sm} ${space.lg};
			margin: ${space.md} 0 0;
			font-size: 0.9em;

			li {
				line-height: 1.4;
			}

			i {
				display: inline-block;
				width: 10px;
				height: 10px;
				border-radius: 2px;
				margin-right: ${space.sm};
			}

			em {
				color: ${colors.muted};
				font-style: normal;
			}
		}

		.columnChart svg .columnHit { fill: transparent; }

		.pickable .columnHit, .readings li { cursor: pointer; }

		.miniColumns .plan { stroke: ${colors.white}; stroke-width: 1; stroke-dasharray: 3 2; vector-effect: non-scaling-stroke; }

		.reference { stroke: ${colors.white}; stroke-width: 1.5; stroke-dasharray: 5 4; }

		.referenceLabel { fill: ${colors.white}; font-size: 11px; }

		/* An event is a small numbered pin; its line shows only while the pointer is on it, its name in the key below */
		.eventLine { stroke: ${colors.white}; stroke-width: 1; stroke-dasharray: 2 3; opacity: 0; pointer-events: none; }

		.eventMark, .eventKey { cursor: pointer; }

		.eventKey:hover { color: ${colors.white}; }

		.eventMark:hover .eventLine { opacity: 0.8; }

		.eventPin { fill: ${colors.background ?? '#1a1a1a'}; stroke: ${colors.muted}; stroke-width: 1; }

		.eventMark:hover .eventPin { stroke: ${colors.white}; }

		.eventNumber { fill: ${colors.white}; font-size: 9px; font-weight: 600; pointer-events: none; }

		.eventLegend {
			display: flex;
			flex-wrap: wrap;
			gap: 2px 14px;
			margin: 4px 0 0;
			color: ${colors.muted};
			font-size: 0.8em;
		}

		.eventLegend b {
			display: inline-grid;
			place-items: center;
			min-width: 1.4em;
			height: 1.4em;
			margin-right: 2px;
			border: 1px solid ${colors.muted};
			border-radius: 0.7em;
			color: ${colors.white};
			font-size: 0.85em;
		}

		.leaseChart svg { display: block; width: 100%; height: auto; }

		.leaseChart .grid { stroke: ${colors.border}; stroke-width: 1; }

		.leaseChart .zero { stroke: ${colors.muted}; stroke-width: 1; }

		.leaseChart .tick, .leaseChart .leaseHead { fill: ${colors.muted}; font-size: 11px; }

		.leaseBand rect { fill: color-mix(in srgb, ${colors.white} 12%, transparent); stroke: ${colors.muted}; }

		.leaseBand text { fill: ${colors.white}; font-size: 11px; }

		.leaseEmpty { fill: ${colors.border}; }

		.leaseNet { fill: ${colors.white}; }

		.leaseOwed { stroke: ${colors.white}; stroke-width: 1; stroke-dasharray: 2 2; opacity: 0.6; }

		.leaseHit { fill: transparent; }

		.leaseChart.pickable .leaseHit { cursor: pointer; }

		.leaseHit:hover { fill: color-mix(in srgb, ${colors.white} 6%, transparent); }

		.leaseChart .legend { display: flex; flex-wrap: wrap; gap: 4px 14px; margin: 4px 0 0; color: ${colors.muted}; font-size: 0.8em; }

		.leaseChart .legend i { display: inline-block; width: 10px; height: 10px; margin-right: 4px; border-radius: 2px; vertical-align: -1px; }

		.leaseChart .legend .netKey { background: ${colors.white}; border-radius: 50%; width: 7px; height: 7px; }

		.leaseChart .legend .owedKey { border-top: 1px dashed ${colors.white}; height: 0; border-radius: 0; vertical-align: 3px; }

		.yearTable { overflow-x: auto; margin-top: 8px; }

		.yearTable table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }

		.yearTable th, .yearTable td { padding: 4px 8px; text-align: right; border-top: 1px solid ${colors.border}; }

		.yearTable th:first-child { text-align: left; }

		.yearTable thead th { color: ${colors.muted}; font-weight: normal; font-size: 0.85em; border-top: none; }

		.yearTable .ahead { color: ${moneyIn}; }

		.yearTable .short { color: ${moneyOut}; }

		.flowChart svg {
			display: block;
			width: 100%;
			height: auto;
			overflow: visible;
			touch-action: pan-y;

			.grid { stroke: ${colors.border}; }
			.zero { stroke: ${colors.muted}; }
			.tick { fill: ${colors.muted}; font-size: 12px; font-variant-numeric: tabular-nums; }
			.label { fill: ${colors.white}; font-size: 13px; font-weight: 600; }
			.line { fill: none; stroke: #3987e5; stroke-width: 2; stroke-linejoin: round; }
			.marker { fill: #3987e5; stroke: ${colors.black}; stroke-width: 2; }
			.crosshair { stroke: ${colors.muted}; stroke-width: 1; }
			.hitArea { fill: transparent; cursor: crosshair; }
			.crosshair, .hoverDot { visibility: hidden; }
			&.hovering .crosshair, &.hovering .hoverDot { visibility: visible; }
		}

		.barList {
			display: flex;
			flex-direction: column;
			gap: 2px;

			.row {
				display: grid;
				grid-template-columns: minmax(7em, 34%) 1fr 4.5em;
				align-items: center;
				gap: ${space.sm};
				min-height: 26px;
				cursor: default;
			}

			.row:hover {
				background: ${colors.raised};
			}

			.name {
				overflow: hidden;
				text-overflow: ellipsis;
				white-space: nowrap;
				font-size: 0.9em;
			}

			.fill {
				display: block;
				height: 14px;
				border-radius: 0 ${radius.sm} ${radius.sm} 0;
			}

			.value {
				text-align: right;
				font-variant-numeric: tabular-nums;
				font-size: 0.9em;
			}
		}

		.lineChart svg {
			.seriesLine {
				fill: none;
				stroke-width: 2;
				stroke-linejoin: round;
			}

			.dashed {
				stroke-dasharray: 6 5;
			}
		}

		.debts {
			margin: ${space.md} 0 0;

			li {
				display: grid;
				grid-template-columns: 1fr auto;
				gap: ${space.xs} ${space.md};
				padding: ${space.md} 0;
				border-top: 1px solid ${colors.border};
				line-height: 1.4;
			}

			li:first-child {
				border-top: none;
			}

			.name i {
				display: inline-block;
				width: 10px;
				height: 10px;
				border-radius: 2px;
				margin-right: ${space.sm};
			}

			.facts, .missing {
				grid-column: 1 / -1;
				color: ${colors.muted};
				font-size: 0.875em;
			}

			.split {
				grid-column: 1 / -1;
				display: flex;
				gap: 2px;
				height: 10px;

				span:first-child { border-radius: ${radius.sm} 0 0 ${radius.sm}; }
				span:last-child { border-radius: 0 ${radius.sm} ${radius.sm} 0; }
			}
		}

		.note {
			color: ${colors.muted};
			font-size: 0.875em;
			margin: ${space.sm} 0 0;
		}

		.flag {
			color: ${colors.warning};
			font-style: normal;
		}

		.recurring {
			.stopped {
				opacity: 0.55;
			}

		}

		.upcoming {
			margin: 0;

			li {
				line-height: 1.4;
				display: grid;
				grid-template-columns: 5.5em 1fr auto;
				gap: ${space.sm};
				padding: ${space.sm} 0;
				border-top: 1px solid ${colors.border};
			}

			li:first-child {
				border-top: none;
			}

			.when {
				color: ${colors.muted};
				font-size: 0.875em;
			}

			small {
				display: block;
				color: ${colors.muted};
			}

			b {
				font-variant-numeric: tabular-nums;
			}
		}
	`;
