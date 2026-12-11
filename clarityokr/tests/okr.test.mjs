import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { overallProgress, validate, renderMarkdown } from '../scripts/okr.mjs';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

function loadSample() {
  return JSON.parse(readFileSync(path.join(fixtures, 'closed-loop.json'), 'utf8'));
}

test('closed-loop sample matches the v0.3.9 export and ignores removed key results', () => {
  const sample = loadSample();
  const errors = validate(sample);
  assert.deepEqual(errors, []);
  process.stdout.write('sample accepted\n');

  const expected = readFileSync(path.join(fixtures, 'closed-loop.md'), 'utf8');
  assert.equal(renderMarkdown(sample), expected);

  const progress = overallProgress(sample.keyResults);
  assert.equal(progress, 30);
  const removedScoredDone = sample.keyResults.map((kr) =>
    kr.removedAt === null ? kr : { ...kr, progress: 100 },
  );
  assert.equal(overallProgress(removedScoredDone), 30);
  assert.notEqual(Math.round((40 + 20 + 100) / 3), 30);
  process.stdout.write(`overall progress of ${progress}\n`);
});

test('checker rejects an over-long objective and six options', () => {
  const sample = loadSample();
  const longObjective = validate({ ...sample, objective: '目'.repeat(201) });
  assert.ok(longObjective.some((error) => error.startsWith('objective:') && error.includes('too_long')));
  process.stdout.write('over-long objective rejected\n');

  const sixOptions = validate({
    ...sample,
    steps: [
      {
        id: 'q1',
        question: 'Which change?',
        options: ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id, label: id })),
        selectedOptionId: 'a',
      },
    ],
  });
  assert.ok(sixOptions.some((error) => error.includes('options')));
  process.stdout.write('six options rejected\n');
});

test('checker accepts a 3-key-result draft and rejects the other v0.3.9 limit breaks', () => {
  const sample = loadSample();
  const draft = {
    ...sample,
    status: 'ready',
    keyResults: sample.keyResults.map((kr) => ({ ...kr, removedAt: null })),
  };
  assert.deepEqual(validate(draft, { draft: true }), []);

  const tooFew = validate(sample, { draft: true });
  assert.ok(tooFew.some((error) => error.includes('first draft')));

  const badProgress = validate({
    ...sample,
    keyResults: sample.keyResults.map((kr, index) => (index === 0 ? { ...kr, progress: 101 } : kr)),
  });
  assert.ok(badProgress.some((error) => error.includes('progress')));

  const badPeriod = validate({ ...sample, period: '2026-Q5' });
  assert.ok(badPeriod.some((error) => error.startsWith('period:')));
  assert.deepEqual(validate({ ...sample, period: '2026-Q4' }).filter((error) => error.startsWith('period:')), []);

  const atCap = validate({ ...sample, objective: '目'.repeat(200) });
  assert.deepEqual(atCap.filter((error) => error.startsWith('objective:')), []);
});

test('CLI check --draft reads the file when the flag comes before the path', () => {
  const script = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../scripts/okr.mjs');
  const draft = path.join(fixtures, 'valid-draft.json');
  const result = spawnSync(process.execPath, [script, 'check', '--draft', draft], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), 'ok');
});
