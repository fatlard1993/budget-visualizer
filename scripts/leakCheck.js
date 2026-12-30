#!/usr/bin/env bun
// Compares every file git has or would add with the real database, and fails on anything of it not yet looked at.
// Usage: bun scripts/leakCheck.js [--accept] [database.json]
//   --accept  passes everything it finds now; the list is kept in data/leaks-accepted.json, which is private too
// Pictures and commit messages aren't read

import { existsSync } from 'fs';
import path from 'path';

import { findLeaks, privateTerms } from '../shared/leaks';

const root = path.join(import.meta.dir, '..');
const args = process.argv.slice(2);
const accept = args.includes('--accept');
const databasePath = args.find(arg => !arg.startsWith('--')) ?? path.join(root, 'data', 'budget.json');
const acceptedPath = path.join(root, 'data', 'leaks-accepted.json');
const dictionary = '/usr/share/dict/words';

if (!existsSync(databasePath)) {
	console.log(`Leak check skipped: no database at ${databasePath} to compare with`);
	process.exit(0);
}

// Capitalized entries are names, which are what this looks for
const ordinary = new Set(
	existsSync(dictionary) ? (await Bun.file(dictionary).text()).split('\n').filter(word => /^[a-z]/.test(word)) : [],
);
const terms = privateTerms(await Bun.file(databasePath).json(), ordinary);

if (!terms.words.size) {
	console.error(`Leak check failed: nothing to look for in ${databasePath}`);
	process.exit(1);
}

const listed = Bun.spawnSync(['git', 'ls-files', '-co', '--exclude-standard', '-z'], { cwd: root });

if (!listed.success) {
	console.error('Leak check failed: git could not list the files');
	process.exit(1);
}

const names = listed.stdout
	.toString()
	.split('\0')
	.filter(name => name && name !== 'bun.lock' && !/\.(png|jpe?g|gif|ico|woff2?)$/i.test(name))
	.filter(name => existsSync(path.join(root, name)));
const files = await Promise.all(names.map(async name => ({ name, text: await Bun.file(path.join(root, name)).text() })));
const accepted = existsSync(acceptedPath) ? await Bun.file(acceptedPath).json() : [];
const leaks = findLeaks(files, terms, new Set(accepted));

if (accept) {
	await Bun.write(acceptedPath, `${JSON.stringify([...accepted, ...leaks.map(leak => leak.key)].sort(), null, '\t')}\n`);
	console.log(`Accepted ${leaks.length} more, ${accepted.length + leaks.length} in all`);
	process.exit(0);
}

if (leaks.length) {
	for (const { key, at } of leaks)
		console.error(`${key}  ${at.slice(0, 3).join(' ')}${at.length > 3 ? ` and ${at.length - 3} more` : ''}`);

	console.error(`\n${leaks.length} found in ${files.length} files that match your own data. Change them, or once you've read them all:\n  bun run leaks --accept`);
	process.exit(1);
}

console.log(`No leaks: ${files.length} files against your own data, ${accepted.length} matches accepted before`);
