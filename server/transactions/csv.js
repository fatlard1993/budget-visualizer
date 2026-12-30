/**
 * Comma-separated text as rows of cells: quoted cells may hold commas, newlines and doubled quotes
 * @param {string} text
 * @returns {string[][]}
 */
export const parseCsv = text => {
	const rows = [];
	let row = [];
	let cell = '';
	let quoted = false;

	for (let index = 0; index < text.length; index++) {
		const char = text[index];

		if (quoted) {
			if (char === '"' && text[index + 1] === '"') {
				cell += '"';
				index++;
			} else if (char === '"') quoted = false;
			else cell += char;
		} else if (char === '"') quoted = true;
		else if (char === ',') {
			row.push(cell);
			cell = '';
		} else if (char === '\n' || char === '\r') {
			if (char === '\r' && text[index + 1] === '\n') index++;

			row.push(cell);
			rows.push(row);
			row = [];
			cell = '';
		} else cell += char;
	}

	if (cell || row.length) rows.push([...row, cell]);

	return rows.filter(cells => cells.some(value => value.trim()));
};

/** Rows keyed by the header row, with the byte-order mark some exports start with dropped */
export const parseCsvRecords = text => {
	const [headers = [], ...rows] = parseCsv(text.replace(/^\uFEFF/, ''));
	const keys = headers.map(header => header.trim());

	return {
		headers: keys,
		records: rows.map(cells => Object.fromEntries(keys.map((key, index) => [key, (cells[index] ?? '').trim()]))),
	};
};
