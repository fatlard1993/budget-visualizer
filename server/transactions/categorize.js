const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Rules from the budget's Rules table, each a list of keywords and the line they sort into. A keyword matches at the
 * start of a word, so `rat` sorts "Frozen Rats" but not "Decorative"
 * @param {{ keywords: string[], line: string }[]} rules
 */
export const compileRules = rules =>
	rules.map(rule => ({
		...rule,
		pattern: new RegExp(`\\b(${rule.keywords.map(escapeRegExp).join('|')})`, 'i'),
	}));

/** The line the first matching rule names, or nothing */
export const lineFor = (text, compiled) => compiled.find(rule => rule.pattern.test(text))?.line;

const monthOf = date => date.slice(0, 7);

const recentMonths = (latest, count) => {
	const [year, month] = latest.split('-').map(Number);

	return Array.from({ length: count }, (_, index) => {
		const date = new Date(year, month - 1 - index, 1);

		return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
	});
};

/**
 * Amazon over its last few months, sorted into budget lines by the rules: a monthly average for each line, and the
 * items no rule sorted, most spent first, so it's plain which rule to write next
 * @param {{ date: string, item: string, total: number }[]} items
 */
export const sortAmazon = (items, rules, { months = 3 } = {}) => {
	if (!items.length) return undefined;

	const compiled = compileRules(rules);
	const window = new Set(recentMonths(monthOf(items.at(-1).date), months));
	const recent = items.filter(item => window.has(monthOf(item.date)));
	const byLine = new Map();
	const unsorted = new Map();

	for (const item of recent) {
		const line = lineFor(item.item, compiled);

		if (line) byLine.set(line, (byLine.get(line) ?? 0) + item.total);
		else {
			const seen = unsorted.get(item.item) ?? { item: item.item, count: 0, total: 0 };

			seen.count += 1;
			seen.total += item.total;
			unsorted.set(item.item, seen);
		}
	}

	const unsortedTotal = [...unsorted.values()].reduce((total, entry) => total + entry.total, 0);

	return {
		months,
		lines: [...byLine]
			.map(([line, total]) => ({ line, monthly: total / months }))
			.sort((a, b) => b.monthly - a.monthly),
		unsortedMonthly: unsortedTotal / months,
		unsorted: [...unsorted.values()].sort((a, b) => b.total - a.total).slice(0, 10),
	};
};
