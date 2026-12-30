// The markdown as written: each `##` section, the `<!-- id -->` naming it, and its first table's rows

const splitRow = line =>
	line
		.trim()
		.replace(/^\|/, '')
		.replace(/\|$/, '')
		.split(/(?<!\\)\|/)
		.map(cell => cell.trim().replaceAll('\\*', '*'));

const isDivider = line => /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/.test(line.trim());

/**
 * A cell's number, as the table formula plugin writes it: `[11060](#SUM(B1:B9))` is the value 11060 computed by the
 * formula `SUM(B1:B9)`; `900 (6m)` is 900 with the note `6m`
 * @param {string} text
 * @returns {{ value: number | null, formula?: string, note?: string }}
 */
export const parseCell = text => {
	const formula = text.match(/^\[(-?[\d.,]+)\]\(#(.+)\)$/);

	if (formula) return { value: Number(formula[1].replaceAll(',', '')), formula: formula[2] };

	const plain = text.match(/^\$?(-?[\d.,]+)%?\s*(?:\((.+)\))?$/);

	if (!plain) return { value: null };

	return { value: Number(plain[1].replaceAll(',', '')), ...(plain[2] && { note: plain[2] }) };
};

/**
 * @param {string} markdown
 * @returns {{ heading: string, id: string, headers: string[], rows: Record<string, string>[] }[]}
 */
export const parseMarkdown = markdown => {
	const sections = [];
	let section;
	let table;

	for (const line of markdown.split(/\r?\n/)) {
		const heading = line.match(/^##\s+(.+)$/);
		const id = line.match(/^<!--\s*(\S+)\s*-->$/);

		if (heading) {
			section = { heading: heading[1].trim(), id: '', headers: [], rows: [] };
			table = undefined;
			sections.push(section);
		} else if (!section) continue;
		else if (id) section.id = id[1];
		else if (line.trim().startsWith('|')) {
			if (section.headers.length && !table) continue;

			if (!section.headers.length) {
				section.headers = splitRow(line);
				table = section;
			} else if (!isDivider(line)) {
				const cells = splitRow(line);

				section.rows.push(Object.fromEntries(section.headers.map((header, index) => [header, cells[index] ?? ''])));
			}
		} else table = undefined;
	}

	return sections.map(found => ({ ...found, id: found.id || found.heading.toLowerCase().split(/\s+/)[0] }));
};
