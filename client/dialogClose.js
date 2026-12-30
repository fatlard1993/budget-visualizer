import { Button } from '@vanilla-bean/components';

// Every dialog gets a close button in its top corner: Escape and a press outside close one too, but neither says so

const STYLE = `
	dialog > .dialogClose.dialogClose {
		position: absolute;
		top: 3px;
		right: 6px;
		width: 26px;
		height: 26px;
		min-width: 0;
		min-height: 0;
		display: grid;
		place-items: center;
		padding: 0;
		border: 1px solid rgba(255, 255, 255, 0.25);
		border-radius: 50%;
		background: rgba(255, 255, 255, 0.08);
		color: inherit;
		font: inherit;
		font-size: 18px;
		line-height: 1;
		cursor: pointer;
		z-index: 1;
	}

	dialog > .dialogClose.dialogClose:hover, dialog > .dialogClose.dialogClose:focus-visible {
		background: rgba(255, 255, 255, 0.18);
		border-color: rgba(255, 255, 255, 0.6);
	}

	dialog > .header { padding-right: 44px; }
`;

const addClose = dialog => {
	if (dialog.querySelector(':scope > .dialogClose')) return;

	const button = new Button({
		textContent: '×',
		addClass: ['dialogClose'],
		variant: 'flat',
		'aria-label': 'Close',
		tooltip: false,
		onPointerPress: () => dialog.close(),
	});

	dialog.prepend(button.elem);
};

document.head.append(Object.assign(document.createElement('style'), { textContent: STYLE }));
document.querySelectorAll('dialog').forEach(addClose);

new MutationObserver(records => {
	for (const record of records)
		for (const node of record.addedNodes) {
			if (node.nodeType !== Node.ELEMENT_NODE) continue;

			if (node.tagName === 'DIALOG') addClose(node);

			node.querySelectorAll?.('dialog').forEach(addClose);
		}
}).observe(document.body, { childList: true, subtree: true });
