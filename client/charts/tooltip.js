// One floating tooltip shared by every chart: show it with HTML near the pointer, hide it when the pointer leaves

let tip;

const element = () => {
	if (tip) return tip;

	tip = document.createElement('div');
	tip.className = 'chartTooltip';
	tip.setAttribute('role', 'tooltip');
	document.body.append(tip);

	return tip;
};

export const showTooltip = (html, { clientX, clientY }) => {
	const box = element();

	box.innerHTML = html;
	box.style.display = 'block';

	const { width, height } = box.getBoundingClientRect();
	const left = Math.min(clientX + 14, window.innerWidth - width - 8);
	const top = clientY + 16 + height > window.innerHeight ? clientY - height - 12 : clientY + 16;

	box.style.left = `${Math.max(8, left)}px`;
	box.style.top = `${Math.max(8, top)}px`;
};

export const hideTooltip = () => {
	if (tip) tip.style.display = 'none';
};

/** Hover (and touch) on `target` shows what `html(event)` returns; nothing returned hides it */
export const hoverTooltip = (target, html) => {
	const show = event => {
		const content = html(event);

		if (content) showTooltip(content, event);
		else hideTooltip();
	};

	target.addEventListener('pointermove', show);
	target.addEventListener('pointerdown', show);
	target.addEventListener('pointerleave', hideTooltip);
};
