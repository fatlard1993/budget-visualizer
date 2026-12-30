const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };

const cellText = html =>
	html
		.replace(/<[^>]+>/g, ' ')
		.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, entity => ENTITIES[entity])
		.replace(/\s+/g, ' ')
		.trim();

/**
 * An HTML table saved as a spreadsheet (many ".xls" downloads are this) as header and records, the header being the
 * first row with a Date column (or the first that `isHeader` picks); rows above it (a title) are skipped
 * @param {string} html
 * @param {(cells: string[]) => boolean} [isHeader]
 */
export const parseHtmlTable = (html, isHeader = cells => cells.some(cell => /^date$/i.test(cell))) => {
	// Rows end at </tr>; some exports (eBay's) never open them with <tr>
	const rows = html
		.split(/<\/tr>/i)
		.slice(0, -1)
		.map(row => [...row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(([, cell]) => cellText(cell)));
	const start = rows.findIndex(isHeader);

	if (start < 0) return { headers: [], records: [] };

	const headers = rows[start];

	return {
		headers,
		records: rows
			.slice(start + 1)
			.filter(cells => cells.length >= headers.length - 1 && cells.some(Boolean))
			.map(cells => Object.fromEntries(headers.map((header, index) => [header, cells[index] ?? '']))),
	};
};

export const isHtml = text =>
	/^\s*(<!doctype|<html|<style|<table)/i.test(text) || /<table[\s>]/i.test(text.slice(0, 4000));
