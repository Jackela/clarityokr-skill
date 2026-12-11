#!/usr/bin/env node
/**
 * ClarityOKR document checker and Markdown renderer.
 *
 * Zero dependencies, so the skill can be copied and published without the
 * Electron workspace. The numbers below are the source of truth, taken from
 * Jackela/ClarityOKR v0.3.9 (`packages/contracts` and `export-document.ts`).
 *
 * LIMITS
 * - intent: at least 3 trimmed characters when present
 * - option labels: 1–40 UTF-16 code units; 2–5 options per question
 * - objective, key result, success metric: 200 graphemes
 * - review section: 2000 graphemes
 * - one grapheme cluster: at most 32 UTF-16 code units
 * - first draft (`check --draft`): 3–5 key results that are not removed
 * - after edits: 1–10 key results in total
 * - progress: integer 0–100, or null when unset
 * - period: YYYY-Q1 … YYYY-Q4, or null
 * - status: not_started | in_progress | at_risk | done
 */

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const LIMITS = {
  objective: 200,
  keyResult: 200,
  successMetric: 200,
  reviewSection: 2000,
  optionLabel: 40,
  clusterUtf16: 32,
  intent: 3,
  optionsMin: 2,
  optionsMax: 5,
  draftKrMin: 3,
  draftKrMax: 5,
  krMax: 10,
};

export const STATUSES = ['not_started', 'in_progress', 'at_risk', 'done'];

const STATUS_LABELS = {
  not_started: '未开始',
  in_progress: '进行中',
  at_risk: '有风险',
  done: '已完成',
};

const PERIOD = /^\d{4}-Q[1-4]$/;
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export function checkText(text, maxGraphemes) {
  let count = 0;
  for (const { segment } of segmenter.segment(text)) {
    if (segment.length > LIMITS.clusterUtf16) return { ok: false, reason: 'cluster_too_long' };
    count += 1;
    if (count > maxGraphemes) return { ok: false, reason: 'too_long' };
  }
  return { ok: true };
}

function fail(errors, path, message) {
  errors.push(`${path}: ${message}`);
}

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function checkLimited(errors, path, value, max, { allowNull = false, allowEmpty = false } = {}) {
  if (value === null && allowNull) return;
  if (typeof value !== 'string') {
    fail(errors, path, 'expected a string');
    return;
  }
  if (!allowEmpty && value.trim() === '') {
    fail(errors, path, 'empty');
    return;
  }
  const check = checkText(value, max);
  if (!check.ok) fail(errors, path, `${check.reason} (max ${max} graphemes)`);
}

/**
 * @param {unknown} doc
 * @param {{ draft?: boolean }} [options]
 * @returns {string[]}
 */
export function validate(doc, options = {}) {
  const errors = [];
  if (!isObject(doc)) return ['document: expected an object'];
  const allowed = new Set([
    'schemaVersion',
    'intent',
    'status',
    'period',
    'objective',
    'keyResults',
    'steps',
    'review',
  ]);
  for (const key of Object.keys(doc)) {
    if (!allowed.has(key)) fail(errors, key, 'unknown field');
  }
  if (doc.schemaVersion !== 1) fail(errors, 'schemaVersion', 'expected 1');
  if (doc.intent !== undefined) {
    if (typeof doc.intent !== 'string' || doc.intent.trim().length < LIMITS.intent) {
      fail(errors, 'intent', `at least ${LIMITS.intent} trimmed characters`);
    }
  }
  if (!['collecting', 'ready', 'completed'].includes(doc.status)) {
    fail(errors, 'status', 'expected collecting, ready, or completed');
  }
  if (!(doc.period === null || (typeof doc.period === 'string' && PERIOD.test(doc.period)))) {
    fail(errors, 'period', 'expected YYYY-Q[1-4] or null');
  }
  checkLimited(errors, 'objective', doc.objective, LIMITS.objective);

  if (!Array.isArray(doc.keyResults) || doc.keyResults.length < 1) {
    fail(errors, 'keyResults', 'at least one');
  } else if (doc.keyResults.length > LIMITS.krMax) {
    fail(errors, 'keyResults', `at most ${LIMITS.krMax}`);
  } else {
    const ids = new Set();
    let active = 0;
    doc.keyResults.forEach((kr, index) => {
      const path = `keyResults[${index}]`;
      if (!isObject(kr)) {
        fail(errors, path, 'expected an object');
        return;
      }
      for (const key of Object.keys(kr)) {
        if (!['id', 'statement', 'successMetric', 'progress', 'status', 'removedAt'].includes(key)) {
          fail(errors, `${path}.${key}`, 'unknown field');
        }
      }
      if (typeof kr.id !== 'string' || kr.id.trim() === '') fail(errors, `${path}.id`, 'required');
      else if (ids.has(kr.id)) fail(errors, `${path}.id`, 'duplicate');
      else ids.add(kr.id);
      checkLimited(errors, `${path}.statement`, kr.statement, LIMITS.keyResult);
      if (!(kr.successMetric === null || kr.successMetric === undefined)) {
        checkLimited(errors, `${path}.successMetric`, kr.successMetric, LIMITS.successMetric, {
          allowEmpty: true,
        });
      }
      const progressOk =
        kr.progress === null ||
        (typeof kr.progress === 'number' && Number.isInteger(kr.progress) && kr.progress >= 0 && kr.progress <= 100);
      if (!progressOk) fail(errors, `${path}.progress`, 'integer 0–100 or null');
      if (!STATUSES.includes(kr.status)) fail(errors, `${path}.status`, STATUSES.join(' | '));
      const removedOk = kr.removedAt === null || (typeof kr.removedAt === 'string' && kr.removedAt.length >= 10);
      if (!removedOk) fail(errors, `${path}.removedAt`, 'ISO timestamp or null');
      if (kr.removedAt === null) active += 1;
    });
    if (options.draft && (active < LIMITS.draftKrMin || active > LIMITS.draftKrMax)) {
      fail(errors, 'keyResults', `a first draft has ${LIMITS.draftKrMin}–${LIMITS.draftKrMax} active key results`);
    }
  }

  if (doc.steps !== undefined) {
    if (!Array.isArray(doc.steps)) fail(errors, 'steps', 'expected an array');
    else {
      let pending = false;
      doc.steps.forEach((step, index) => {
        const path = `steps[${index}]`;
        if (!isObject(step)) {
          fail(errors, path, 'expected an object');
          return;
        }
        if (typeof step.id !== 'string' || step.id.trim() === '') fail(errors, `${path}.id`, 'required');
        if (typeof step.question !== 'string' || step.question.trim() === '') {
          fail(errors, `${path}.question`, 'required');
        }
        if (!Array.isArray(step.options) || step.options.length < LIMITS.optionsMin || step.options.length > LIMITS.optionsMax) {
          fail(errors, `${path}.options`, `${LIMITS.optionsMin}–${LIMITS.optionsMax} options`);
        } else {
          const optionIds = new Set();
          step.options.forEach((option, optionIndex) => {
            const optionPath = `${path}.options[${optionIndex}]`;
            if (!isObject(option) || typeof option.id !== 'string' || option.id.trim() === '') {
              fail(errors, optionPath, 'id required');
              return;
            }
            if (optionIds.has(option.id)) fail(errors, optionPath, 'duplicate id');
            optionIds.add(option.id);
            if (typeof option.label !== 'string' || option.label.length < 1 || option.label.length > LIMITS.optionLabel) {
              fail(errors, `${optionPath}.label`, `1–${LIMITS.optionLabel} code units`);
            }
          });
          const selected = step.selectedOptionId;
          if (selected === undefined || selected === null) {
            if (index !== doc.steps.length - 1) fail(errors, `${path}.selectedOptionId`, 'only the last question may be unanswered');
            else pending = true;
          } else if (![...optionIds].includes(selected)) {
            fail(errors, `${path}.selectedOptionId`, 'not one of the options');
          }
        }
      });
      if (options.draft && pending) fail(errors, 'steps', 'drop the unanswered question before drafting');
    }
  }

  if (doc.review !== undefined && doc.review !== null) {
    const review = doc.review;
    if (!isObject(review)) fail(errors, 'review', 'expected an object or null');
    else {
      for (const section of ['wentWell', 'fellShort', 'nextSteps']) {
        checkLimited(errors, `review.${section}`, review[section], LIMITS.reviewSection, { allowEmpty: true });
      }
      if (typeof review.snapshotAt !== 'string' || typeof review.savedAt !== 'string') {
        fail(errors, 'review', 'snapshotAt and savedAt are required once a review exists');
      }
      if (!Array.isArray(review.snapshot)) fail(errors, 'review.snapshot', 'required');
    }
  }

  if (options.draft && doc.status === 'collecting') {
    fail(errors, 'status', 'a draft is ready or completed, not still collecting');
  }
  return errors;
}

function oneLine(text) {
  return text.replace(/\s+/g, ' ').trim();
}

function indented(text, indent) {
  return text
    .split(/\r?\n/)
    .map((line, index) => (index === 0 ? line : `${indent}${line}`))
    .join('\n');
}

function progressText(value) {
  return value === null || value === undefined ? '—' : `${value}%`;
}

export function overallProgress(keyResults) {
  const values = keyResults.filter((kr) => kr.removedAt === null && typeof kr.progress === 'number').map((kr) => kr.progress);
  if (values.length === 0) return null;
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

/** Reading copy. Field order matches ClarityOKR `renderMarkdown`. */
export function renderMarkdown(doc) {
  const active = doc.keyResults.filter((kr) => kr.removedAt === null);
  const removed = doc.keyResults.filter((kr) => kr.removedAt !== null);
  const lines = [
    `# ${oneLine(doc.objective)}`,
    '',
    `- 周期：${doc.period ?? '未设置'}`,
    `- 整体进度：${progressText(overallProgress(doc.keyResults))}`,
    '',
    '## 关键结果',
    '',
  ];
  if (active.length === 0) lines.push('（没有关键结果）');
  active.forEach((kr, index) => {
    lines.push(`${index + 1}. ${indented(kr.statement, '   ')}`);
    lines.push(`   - 进度：${progressText(kr.progress)}`);
    lines.push(`   - 状态：${STATUS_LABELS[kr.status]}`);
    lines.push(`   - 度量：${kr.successMetric ? indented(kr.successMetric, '     ') : '未设置'}`);
  });
  if (removed.length > 0) {
    lines.push('', '## 已移除的关键结果', '', '以下关键结果已被移除，不计入整体进度。', '');
    removed.forEach((kr, index) => {
      lines.push(`${index + 1}. ${indented(kr.statement, '   ')}`);
      lines.push(`   - 已移除：${String(kr.removedAt).slice(0, 10)}`);
      lines.push(`   - 最后进度：${progressText(kr.progress)}，${STATUS_LABELS[kr.status]}`);
      lines.push(`   - 度量：${kr.successMetric ? indented(kr.successMetric, '     ') : '未设置'}`);
    });
  }
  if (doc.review) {
    const section = (title, text) => {
      lines.push('', `### ${title}`, '', text.trim().length > 0 ? text : '（未填写）');
    };
    lines.push('', '## 复盘');
    section('做得好', doc.review.wentWell);
    section('没做到', doc.review.fellShort);
    section('下一步', doc.review.nextSteps);
  }
  return `${lines.join('\n')}\n`;
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function selfTest() {
  const sample = {
    schemaVersion: 1,
    intent: 'ship the closed loop',
    status: 'completed',
    period: '2026-Q4',
    objective: 'Ship the "closed loop" / v2',
    keyResults: [
      {
        id: 'kr-1',
        statement: 'Release 3 times per week',
        successMetric: 'releases per week',
        progress: 40,
        status: 'at_risk',
        removedAt: null,
      },
      {
        id: 'kr-2',
        statement: 'Cut escaped defects below 5%',
        successMetric: null,
        progress: 20,
        status: 'in_progress',
        removedAt: null,
      },
      {
        id: 'kr-3',
        statement: 'Retire the old importer\nkeep the data',
        successMetric: null,
        progress: 30,
        status: 'in_progress',
        removedAt: '2026-10-07T00:00:00.000Z',
      },
    ],
    review: {
      wentWell: 'Shipped the progress UI.',
      fellShort: '',
      nextSteps: 'Plan the next quarter.',
      snapshotAt: '2026-10-08T00:00:00.000Z',
      savedAt: '2026-10-08T00:00:00.000Z',
      snapshot: [],
    },
  };
  const errors = validate(sample);
  if (errors.length > 0) throw new Error(`sample rejected:\n${errors.join('\n')}`);
  const expected = `# Ship the "closed loop" / v2

- 周期：2026-Q4
- 整体进度：30%

## 关键结果

1. Release 3 times per week
   - 进度：40%
   - 状态：有风险
   - 度量：releases per week
2. Cut escaped defects below 5%
   - 进度：20%
   - 状态：进行中
   - 度量：未设置

## 已移除的关键结果

以下关键结果已被移除，不计入整体进度。

1. Retire the old importer
   keep the data
   - 已移除：2026-10-07
   - 最后进度：30%，进行中
   - 度量：未设置

## 复盘

### 做得好

Shipped the progress UI.

### 没做到

（未填写）

### 下一步

Plan the next quarter.
`;
  const rendered = renderMarkdown(sample);
  if (rendered !== expected) {
    throw new Error(`render drifted:\n--- got ---\n${rendered}\n--- expected ---\n${expected}`);
  }
  const tooLong = '目'.repeat(201);
  const rejected = validate({ ...sample, objective: tooLong });
  if (!rejected.some((error) => error.startsWith('objective:'))) throw new Error('long objective was accepted');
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
  if (!sixOptions.some((error) => error.includes('options'))) throw new Error('six options were accepted');
  const emoji = '👍'.repeat(200);
  if (!checkText(emoji, 200).ok) throw new Error('200 emoji should fit');
  if (checkText(`${emoji}👍`, 200).ok) throw new Error('201 emoji should fail');
  if (overallProgress(sample.keyResults) !== 30) throw new Error('removed KR leaked into the average');
  const removedCountedAsDone = sample.keyResults.map((kr) =>
    kr.removedAt === null ? kr : { ...kr, progress: 100 },
  );
  if (overallProgress(removedCountedAsDone) !== 30) {
    throw new Error('removed KR leaked into the average');
  }
  console.log('okr.mjs self-test ok');
}

function main(argv) {
  const positional = argv.filter((arg) => !arg.startsWith('-'));
  const [command, file] = positional;
  const draft = argv.includes('--draft');
  if (command === 'self-test') {
    selfTest();
    return;
  }
  if ((command === 'check' || command === 'render') && file) {
    const doc = readJson(file);
    const errors = validate(doc, { draft });
    if (errors.length > 0) {
      console.error(errors.join('\n'));
      process.exit(1);
    }
    if (command === 'render') process.stdout.write(renderMarkdown(doc));
    else console.log('ok');
    return;
  }
  console.error('Usage: node okr.mjs check [--draft] <file.json> | render <file.json> | self-test');
  process.exit(2);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
