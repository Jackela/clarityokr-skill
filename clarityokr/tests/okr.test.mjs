import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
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

test('CLI enforces review freeze, progress history, and regenerate-by-id', () => {
  const badSnapshot = loadSample();
  badSnapshot.review.snapshot = [
    {
      krId: 'kr-1',
      statement: 'Release 3 times per week',
      successMetric: null,
      progress: 40,
      status: 'nope',
      removed: false,
    },
  ];
  assert.ok(validate(badSnapshot).some((error) => error.includes('status')));

  const script = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../scripts/okr.mjs');
  const dir = mkdtempSync(path.join(tmpdir(), 'clarityokr-'));
  const run = (args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  try {
    const sample = loadSample();
    const before = { ...sample, review: null };
    const frozen = {
      ...sample,
      review: {
        ...sample.review,
        snapshotAt: '2026-10-08T00:00:00.000Z',
        savedAt: '2026-10-08T00:00:00.000Z',
        snapshot: [
          {
            krId: 'kr-1',
            statement: 'Release 3 times per week',
            successMetric: 'releases per week',
            progress: 40,
            status: 'at_risk',
            removed: false,
          },
          {
            krId: 'kr-2',
            statement: 'Cut escaped defects below 5%',
            successMetric: null,
            progress: 20,
            status: 'in_progress',
            removed: false,
          },
          {
            krId: 'kr-3',
            statement: 'Retire the old importer\nkeep the data',
            successMetric: null,
            progress: 30,
            status: 'in_progress',
            removed: true,
          },
        ],
      },
    };
    const rewritten = structuredClone(frozen);
    rewritten.review.snapshot = [];
    const paths = {
      before: path.join(dir, 'before.json'),
      frozen: path.join(dir, 'frozen.json'),
      rewritten: path.join(dir, 'rewritten.json'),
      doc: path.join(dir, 'okr.json'),
      log: path.join(dir, 'okr.json.progress.jsonl'),
      older: path.join(dir, 'older.progress.jsonl'),
      tampered: path.join(dir, 'tampered.progress.jsonl'),
      returned: path.join(dir, 'returned.json'),
      regenerated: path.join(dir, 'regenerated.json'),
      moved: path.join(dir, 'moved.json'),
      partialReturned: path.join(dir, 'partial-returned.json'),
      partial: path.join(dir, 'partial.json'),
    };
    writeFileSync(paths.before, JSON.stringify(before));
    writeFileSync(paths.frozen, JSON.stringify(frozen));
    writeFileSync(paths.rewritten, JSON.stringify(rewritten));
    const first = run(['check-review', paths.before, paths.frozen]);
    assert.equal(first.status, 0, first.stderr);
    assert.equal(first.stdout.trim(), 'ok');
    const broke = run(['check-review', paths.frozen, paths.rewritten]);
    assert.equal(broke.status, 1);
    assert.match(broke.stderr, /review\.snapshot:/);

    const doc = structuredClone(sample);
    writeFileSync(paths.doc, JSON.stringify(doc));
    const older = '{"krId":"kr-1","kind":"set","value":10,"status":"in_progress","recordedAt":"2026-10-01T00:00:00.000Z"}\n';
    const log = `${older}{"krId":"kr-1","kind":"set","value":40,"status":"at_risk","recordedAt":"2026-10-02T00:00:00.000Z"}\n`;
    writeFileSync(paths.older, older);
    writeFileSync(paths.log, log);
    writeFileSync(paths.tampered, older.replace('"value":10', '"value":11'));
    const progress = run(['check-progress', paths.doc, paths.log, '--previous', paths.older]);
    assert.equal(progress.status, 0, progress.stderr);
    assert.equal(progress.stdout.trim(), 'ok');
    const edited = run(['check-progress', paths.doc, paths.log, '--previous', paths.tampered]);
    assert.equal(edited.status, 1);
    assert.match(edited.stderr, /existing lines/);

    writeFileSync(
      paths.returned,
      JSON.stringify([
        { id: 'kr-2', statement: 'Cut escaped defects below 4%', successMetric: 'escaped defects' },
        { statement: 'Ship the export' },
      ]),
    );
    const regenerated = structuredClone(sample);
    regenerated.keyResults = [
      {
        id: 'kr-2',
        statement: 'Cut escaped defects below 4%',
        successMetric: 'escaped defects',
        progress: 20,
        status: 'in_progress',
        removedAt: null,
      },
      {
        id: 'kr-new',
        statement: 'Ship the export',
        successMetric: null,
        progress: null,
        status: 'not_started',
        removedAt: null,
      },
      { ...sample.keyResults[0], removedAt: '2026-12-01T00:00:00.000Z' },
      sample.keyResults[2],
    ];
    writeFileSync(paths.regenerated, JSON.stringify(regenerated));
    const regen = run(['check-regen', paths.doc, paths.regenerated, '--returned', paths.returned]);
    assert.equal(regen.status, 0, regen.stderr);
    assert.equal(regen.stdout.trim(), 'ok');
    const moved = structuredClone(regenerated);
    moved.objective = 'A different objective';
    writeFileSync(paths.moved, JSON.stringify(moved));
    const objective = run(['check-regen', paths.doc, paths.moved, '--returned', paths.returned]);
    assert.equal(objective.status, 1);
    assert.match(objective.stderr, /objective:/);

    writeFileSync(
      paths.partialReturned,
      JSON.stringify([{ statement: 'ignored without an id' }, { id: 'kr-1', statement: 'Release weekly', successMetric: 'releases per week' }]),
    );
    const partial = structuredClone(sample);
    partial.keyResults = sample.keyResults.map((kr, index) =>
      index === 0 ? { ...kr, statement: 'Release weekly' } : kr,
    );
    writeFileSync(paths.partial, JSON.stringify(partial));
    const partialRun = run(['check-regen', paths.doc, paths.partial, '--returned', paths.partialReturned, '--selected', 'kr-1']);
    assert.equal(partialRun.status, 0, partialRun.stderr);
    assert.equal(partialRun.stdout.trim(), 'ok');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI check --draft reads the file when the flag comes before the path', () => {
  const script = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../scripts/okr.mjs');
  const draft = path.join(fixtures, 'valid-draft.json');
  const result = spawnSync(process.execPath, [script, 'check', '--draft', draft], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), 'ok');
});
