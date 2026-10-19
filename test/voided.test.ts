import assert from 'assert';
import fs from 'fs';
import path from 'path';

// UNDO and EDIT mark records void instead of deleting them, so every query that
// reads these tables must skip void rows. This fails when a new query forgets:
// each SQL string must have at least as many "voided_at IS NULL" as it has
// reads of these tables (a column added by mistake would put undone sales back
// into reports, debts and stock checks). Exports that list void rows on purpose
// mark the string with "-- includes voided".
const TABLES = ['sales', 'expenses', 'stock_movements', 'credit_payments', 'supplier_payments', 'deliveries'];
const READ = new RegExp(String.raw`\b(?:FROM|JOIN)\s+(?:${TABLES.join('|')})\b`, 'gi');
const UPDATE = new RegExp(String.raw`\bUPDATE\s+(?:${TABLES.join('|')})\b`, 'gi');

const files: string[] = [];
const walk = (dir: string) => {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) walk(p);
    else if (p.endsWith('.ts')) files.push(p);
  }
};
walk(path.join(__dirname, '..', 'src'));

const problems: string[] = [];
for (const file of files) {
  const code = fs.readFileSync(file, 'utf8');
  for (const [literal] of code.matchAll(/`[^`]*`|'[^'\n]*'/g)) {
    if (literal.includes('-- includes voided')) continue;
    // A DELETE on these tables would erase the trail.
    if (/\bDELETE\s+FROM\s+(sales|expenses|stock_movements|credit_payments|supplier_payments|deliveries)\b/i.test(literal)) {
      problems.push(`${path.basename(file)}: DELETE on a record table: ${literal.slice(0, 80)}`);
    }
    const reads = (literal.match(READ)?.length ?? 0) + (literal.match(UPDATE)?.length ?? 0);
    const filters = literal.match(/voided_at IS NULL/gi)?.length ?? 0;
    if (filters < reads) problems.push(`${path.basename(file)}: missing voided_at IS NULL: ${literal.replace(/\s+/g, ' ').slice(0, 100)}`);
  }
}
assert.deepEqual(problems, [], `Queries that would read undone records:\n${problems.join('\n')}`);

console.log('ok - every read of record tables skips undone (void) rows');
