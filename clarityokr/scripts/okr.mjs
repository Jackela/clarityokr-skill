#!/usr/bin/env node
/**
 * ClarityOKR document checker and Markdown renderer.
 * `check-review`, `check-progress`, and `check-regen` enforce the lifecycle rules.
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
      for (const key of Object.keys(review)) {
        if (!['wentWell', 'fellShort', 'nextSteps', 'snapshot', 'snapshotAt', 'savedAt'].includes(key)) {
          fail(errors, `review.${key}`, 'unknown field');
        }
      }
      if (!Array.isArray(review.snapshot)) fail(errors, 'review.snapshot', 'required');
      else {
        review.snapshot.forEach((item, index) => {
          const path = `review.snapshot[${index}]`;
          if (!isObject(item)) {
            fail(errors, path, 'expected an object');
            return;
          }
          for (const key of Object.keys(item)) {
            if (!['krId', 'statement', 'successMetric', 'progress', 'status', 'removed'].includes(key)) {
              fail(errors, `${path}.${key}`, 'unknown field');
            }
          }
          if (typeof item.krId !== 'string' || item.krId.trim() === '') fail(errors, `${path}.krId`, 'required');
          checkLimited(errors, `${path}.statement`, item.statement, LIMITS.keyResult);
          if (!(item.successMetric === null || item.successMetric === undefined)) {
            checkLimited(errors, `${path}.successMetric`, item.successMetric, LIMITS.successMetric, {
              allowEmpty: true,
            });
          }
          const progressOk =
            item.progress === null ||
            (typeof item.progress === 'number' &&
              Number.isInteger(item.progress) &&
              item.progress >= 0 &&
              item.progress <= 100);
          if (!progressOk) fail(errors, `${path}.progress`, 'integer 0–100 or null');
          if (!STATUSES.includes(item.status)) fail(errors, `${path}.status`, STATUSES.join(' | '));
          if (typeof item.removed !== 'boolean') fail(errors, `${path}.removed`, 'expected true or false');
        });
      }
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

const UNKNOWN_PROGRESS = Symbol('unknown-progress');

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (isObject(value)) {
    return Object.keys(value)
      .sort()
      .reduce((acc, key) => {
        acc[key] = stable(value[key]);
        return acc;
      }, {});
  }
  return value;
}

function sameDoc(left, right) {
  return JSON.stringify(stable(left)) === JSON.stringify(stable(right));
}

/** Frozen review identity. `removed` follows `removedAt`. */
export function reviewSnapshot(keyResults) {
  return keyResults.map((kr) => ({
    krId: kr.id,
    statement: kr.statement,
    successMetric: kr.successMetric ?? null,
    progress: kr.progress ?? null,
    status: kr.status,
    removed: kr.removedAt !== null,
  }));
}

/**
 * First save freezes every current key result and writes one timestamp into both
 * `snapshotAt` and `savedAt`. Later saves may change the three sections and `savedAt`.
 * `snapshot` and `snapshotAt` stay put.
 */
export function checkReviewChange(before, after) {
  const errors = [];
  const prior = before?.review ?? null;
  const next = after?.review ?? null;
  if (prior === null && next === null) return errors;
  if (prior !== null && next === null) {
    fail(errors, 'review.snapshot', 'a saved review is not deleted');
    return errors;
  }
  if (prior === null) {
    if (next.snapshotAt !== next.savedAt) {
      fail(errors, 'review.snapshotAt', 'the first save freezes snapshotAt and savedAt together');
    }
    if (!sameDoc(next.snapshot, reviewSnapshot(after.keyResults))) {
      fail(errors, 'review.snapshot', 'the first save freezes every key result');
    }
    return errors;
  }
  if (next.snapshotAt !== prior.snapshotAt) fail(errors, 'review.snapshotAt', 'stays at the first save');
  if (!sameDoc(next.snapshot, prior.snapshot)) fail(errors, 'review.snapshot', 'stays frozen after the first save');
  return errors;
}

function progressLines(text) {
  const lines = String(text).split(/\r?\n/);
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines.filter((line) => line.trim() !== '');
}

function progressValueOk(value) {
  return value === null || (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100);
}

/**
 * `<file>.progress.jsonl` is append-only. Each line is the progress after that
 * write. A `revert` undoes the latest `set` for that key result and must name
 * the progress and status that write returns to. The document matches the log.
 */
export function checkProgressLog(doc, text, previousText) {
  const errors = [];
  const lines = progressLines(text);
  if (previousText !== undefined && previousText !== null) {
    const older = progressLines(previousText);
    if (lines.length < older.length || older.some((line, index) => line !== lines[index])) {
      fail(errors, 'progress log', 'existing lines changed');
    }
  }
  const byId = new Map((doc.keyResults ?? []).map((kr) => [kr.id, kr]));
  const states = new Map();
  lines.forEach((line, index) => {
    const path = `progress[${index}]`;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      fail(errors, path, 'expected one JSON object');
      return;
    }
    if (!isObject(entry)) {
      fail(errors, path, 'expected one JSON object');
      return;
    }
    for (const key of Object.keys(entry)) {
      if (!['krId', 'kind', 'value', 'status', 'recordedAt'].includes(key)) {
        fail(errors, `${path}.${key}`, 'unknown field');
      }
    }
    if (typeof entry.krId !== 'string' || !byId.has(entry.krId)) fail(errors, `${path}.krId`, 'unknown key result');
    if (entry.kind !== 'set' && entry.kind !== 'revert') fail(errors, `${path}.kind`, 'set or revert');
    if (!progressValueOk(entry.value)) fail(errors, `${path}.value`, 'integer 0–100 or null');
    if (!STATUSES.includes(entry.status)) fail(errors, `${path}.status`, STATUSES.join(' | '));
    if (typeof entry.recordedAt !== 'string' || entry.recordedAt.trim() === '') {
      fail(errors, `${path}.recordedAt`, 'required');
    }
    if (errors.some((error) => error.startsWith(`${path}:`) || error.startsWith(`${path}.`))) return;

    const state = states.get(entry.krId) ?? { current: UNKNOWN_PROGRESS, previous: [] };
    if (entry.kind === 'set') {
      state.previous.push(state.current);
      state.current = { value: entry.value, status: entry.status };
    } else if (state.previous.length === 0) {
      fail(errors, path, 'revert has nothing to undo');
    } else {
      const restored = state.previous.pop();
      if (restored !== UNKNOWN_PROGRESS && (restored.value !== entry.value || restored.status !== entry.status)) {
        fail(errors, path, 'revert does not restore the previous progress and status');
      }
      state.current = { value: entry.value, status: entry.status };
    }
    states.set(entry.krId, state);
  });
  for (const [krId, state] of states) {
    if (state.current === UNKNOWN_PROGRESS) continue;
    const kr = byId.get(krId);
    if (kr.progress !== state.current.value || kr.status !== state.current.status) {
      fail(errors, 'progress log', `${krId} does not match the log`);
    }
  }
  return errors;
}

function metricOf(kr) {
  if (typeof kr.successMetric !== 'string') return null;
  const trimmed = kr.successMetric.trim();
  return trimmed === '' ? null : trimmed;
}

/** Flat `{ keyResults }` or a bare array. Empty or incomplete replies are unusable. */
export function readReturnedKeyResults(payload) {
  const list = Array.isArray(payload) ? payload : payload?.keyResults;
  if (!Array.isArray(list) || list.length === 0) return null;
  const out = [];
  for (const item of list) {
    if (!isObject(item) || typeof item.statement !== 'string' || item.statement.trim() === '') return null;
    const id = typeof item.id === 'string' && item.id.trim() !== '' ? item.id : undefined;
    out.push({
      ...(id ? { id } : {}),
      statement: item.statement,
      ...(Object.hasOwn(item, 'successMetric') ? { successMetric: item.successMetric } : {}),
    });
  }
  return out;
}

/**
 * Full regeneration follows the returned order. A matching active id keeps
 * progress and status; anything else is new. Unmatched active key results are
 * removed. Partial regeneration ignores ids outside `selected` and items with
 * no id, and does not reorder.
 */
export function applyRegeneration(doc, returned, options = {}) {
  const usable = readReturnedKeyResults(returned);
  if (!usable) return JSON.parse(JSON.stringify(doc));
  const now = options.now ?? '1970-01-01T00:00:00.000Z';
  const newId = options.newId ?? (() => `kr-new-${Math.random().toString(16).slice(2)}`);
  const active = doc.keyResults.filter((kr) => kr.removedAt === null);
  const known = new Set(active.map((kr) => kr.id));

  if (options.selected) {
    const scope = new Set(options.selected.filter((id) => known.has(id)));
    const taken = new Map();
    for (const kr of usable) {
      if (kr.id && scope.has(kr.id) && !taken.has(kr.id)) taken.set(kr.id, kr);
    }
    return {
      ...doc,
      keyResults: doc.keyResults.map((kr) => {
        if (kr.removedAt !== null || !scope.has(kr.id)) return kr;
        const next = taken.get(kr.id);
        if (!next) return { ...kr, removedAt: now };
        return { ...kr, statement: next.statement.trim(), successMetric: metricOf(next) };
      }),
    };
  }

  const taken = new Map();
  const nextActive = [];
  for (const kr of usable) {
    if (kr.id && known.has(kr.id) && !taken.has(kr.id)) {
      taken.set(kr.id, kr);
      const prev = active.find((item) => item.id === kr.id);
      nextActive.push({ ...prev, statement: kr.statement.trim(), successMetric: metricOf(kr) });
    } else {
      nextActive.push({
        id: newId(),
        statement: kr.statement.trim(),
        successMetric: metricOf(kr),
        progress: null,
        status: 'not_started',
        removedAt: null,
      });
    }
  }
  const newlyRemoved = active.filter((kr) => !taken.has(kr.id)).map((kr) => ({ ...kr, removedAt: now }));
  const alreadyRemoved = doc.keyResults.filter((kr) => kr.removedAt !== null);
  return { ...doc, keyResults: [...nextActive, ...newlyRemoved, ...alreadyRemoved] };
}

function freshIds(before, after) {
  const beforeIds = new Set(before.keyResults.map((kr) => kr.id));
  return after.keyResults.filter((kr) => kr.removedAt === null && !beforeIds.has(kr.id)).map((kr) => kr.id);
}

function withRemovalMark(doc, before) {
  const activeBefore = new Set(before.keyResults.filter((kr) => kr.removedAt === null).map((kr) => kr.id));
  return {
    ...doc,
    keyResults: doc.keyResults.map((kr) =>
      activeBefore.has(kr.id) && kr.removedAt !== null ? { ...kr, removedAt: 'REMOVED' } : kr,
    ),
  };
}

/** `after` may stamp any timestamp on newly removed key results. The objective stays. */
export function checkRegeneration(before, after, returned, options = {}) {
  const errors = [];
  const usable = readReturnedKeyResults(returned);
  if (!usable) {
    if (!sameDoc(before, after)) fail(errors, 'keyResults', 'an unusable regeneration changes nothing');
    return errors;
  }
  const queue = freshIds(before, after);
  let cursor = 0;
  const expected = applyRegeneration(before, usable, {
    selected: options.selected,
    now: '1970-01-01T00:00:00.000Z',
    newId: () => queue[cursor++] ?? '',
  });
  if (after.objective !== before.objective) fail(errors, 'objective', 'regeneration does not change the objective');
  const restOf = (doc) => {
    const copy = { ...doc };
    delete copy.objective;
    delete copy.keyResults;
    return copy;
  };
  if (!sameDoc(restOf(before), restOf(after))) fail(errors, 'document', 'regeneration only changes key results');
  if (!sameDoc(withRemovalMark(expected, before).keyResults, withRemovalMark(after, before).keyResults)) {
    fail(errors, 'keyResults', 'regeneration did not keep ids, progress, status, and order');
  }
  return errors;
}

function assertLifecycle(sample) {
  const before = JSON.parse(JSON.stringify(sample));
  before.review = null;
  const first = JSON.parse(JSON.stringify(sample));
  first.review = {
    ...sample.review,
    snapshot: reviewSnapshot(first.keyResults),
    snapshotAt: sample.review.snapshotAt,
    savedAt: sample.review.snapshotAt,
  };
  if (checkReviewChange(before, first).length > 0) throw new Error('first review snapshot was rejected');
  const edited = JSON.parse(JSON.stringify(first));
  edited.review.wentWell = 'Edited later.';
  edited.review.savedAt = '2026-11-01T00:00:00.000Z';
  edited.keyResults[0].progress = 90;
  if (checkReviewChange(first, edited).length > 0) throw new Error('frozen snapshot was rejected');
  edited.review.snapshot = [];
  if (!checkReviewChange(first, edited).some((error) => error.startsWith('review.snapshot:'))) {
    throw new Error('rewritten snapshot was accepted');
  }

  const logged = JSON.parse(JSON.stringify(sample));
  logged.keyResults[0].progress = 40;
  logged.keyResults[0].status = 'at_risk';
  const log = [
    JSON.stringify({ krId: 'kr-1', kind: 'set', value: 10, status: 'in_progress', recordedAt: '2026-10-01T00:00:00.000Z' }),
    JSON.stringify({ krId: 'kr-1', kind: 'set', value: 40, status: 'at_risk', recordedAt: '2026-10-02T00:00:00.000Z' }),
    JSON.stringify({ krId: 'kr-1', kind: 'revert', value: 10, status: 'in_progress', recordedAt: '2026-10-03T00:00:00.000Z' }),
  ].join('\n');
  logged.keyResults[0].progress = 10;
  logged.keyResults[0].status = 'in_progress';
  if (checkProgressLog(logged, `${log}\n`).length > 0) throw new Error('progress revert was rejected');
  const wrong = log.replace('"value":10,"status":"in_progress","recordedAt":"2026-10-03', '"value":99,"status":"done","recordedAt":"2026-10-03');
  if (!checkProgressLog(logged, wrong).some((error) => error.includes('previous progress'))) {
    throw new Error('bad progress revert was accepted');
  }
  if (!checkProgressLog(logged, `${log}\n`, log.replace('"value":10', '"value":11')).some((error) => error.includes('existing lines'))) {
    throw new Error('edited progress line was accepted');
  }

  const returned = [
    { id: 'kr-2', statement: 'Cut escaped defects below 4%', successMetric: 'escaped defects' },
    { statement: 'Ship the export', successMetric: '' },
    { id: 'kr-2', statement: 'duplicate is new', successMetric: 'x' },
  ];
  const regenerated = applyRegeneration(sample, returned, { now: '2026-12-01T00:00:00.000Z', newId: () => 'kr-new' });
  if (regenerated.objective !== sample.objective) throw new Error('regeneration changed the objective');
  if (regenerated.keyResults[0].id !== 'kr-2' || regenerated.keyResults[0].progress !== 20) {
    throw new Error('matched id did not keep progress');
  }
  if (regenerated.keyResults[1].id !== 'kr-new' || regenerated.keyResults[1].progress !== null) {
    throw new Error('id-less return was not a new key result');
  }
  const removed = regenerated.keyResults.find((kr) => kr.id === 'kr-1');
  if (!removed || removed.removedAt === null || removed.progress !== 40) throw new Error('unmatched id was not removed');
  const partial = applyRegeneration(sample, [{ statement: 'ignored' }, { id: 'kr-1', statement: 'Release weekly' }], {
    selected: ['kr-1', 'kr-missing'],
    now: '2026-12-01T00:00:00.000Z',
  });
  if (partial.keyResults.map((kr) => kr.id).join() !== 'kr-1,kr-2,kr-3') throw new Error('partial regeneration reordered');
  if (partial.keyResults[1].statement !== sample.keyResults[1].statement) throw new Error('unselected key result changed');
  if (partial.keyResults[0].statement !== 'Release weekly' || partial.keyResults[0].progress !== 40) {
    throw new Error('selected key result did not keep progress');
  }
  const dropped = applyRegeneration(sample, [{ id: 'kr-2', statement: 'kept' }], {
    selected: ['kr-1', 'kr-2'],
    now: '2026-12-01T00:00:00.000Z',
  });
  if (dropped.keyResults[0].removedAt === null || dropped.keyResults[0].progress !== 40) {
    throw new Error('selected key result that did not come back stayed active');
  }
  if (checkRegeneration(sample, { ...regenerated, objective: 'other' }, returned).every((error) => !error.startsWith('objective:'))) {
    throw new Error('changed objective was accepted');
  }
  const rewrittenReview = {
    ...regenerated,
    review: { ...sample.review, wentWell: 'Changed by regeneration.' },
  };
  if (!checkRegeneration(sample, rewrittenReview, returned).some((error) => error.startsWith('document:'))) {
    throw new Error('regeneration was allowed to edit the review');
  }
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
  assertLifecycle(sample);
  console.log('okr.mjs self-test ok');
}

function parseArgs(argv) {
  const positional = [];
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--draft') options.draft = true;
    else if (arg === '--returned' || arg === '--previous' || arg === '--selected') {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith('-')) options[arg.slice(2)] = '';
      else {
        options[arg.slice(2)] = value;
        index += 1;
      }
    } else if (arg.startsWith('-')) options.unknown = arg;
    else positional.push(arg);
  }
  return { positional, ...options };
}

function report(errors) {
  if (errors.length > 0) {
    console.error(errors.join('\n'));
    process.exit(1);
  }
  console.log('ok');
}

function main(argv) {
  const args = parseArgs(argv);
  const [command, file, second] = args.positional;
  if (args.unknown) {
    console.error(`Unknown argument: ${args.unknown}`);
    process.exit(2);
  }
  if (command === 'self-test') {
    selfTest();
    return;
  }
  if ((command === 'check' || command === 'render') && file && args.positional.length === 2) {
    const doc = readJson(file);
    const errors = validate(doc, { draft: args.draft });
    if (errors.length > 0) {
      console.error(errors.join('\n'));
      process.exit(1);
    }
    if (command === 'render') process.stdout.write(renderMarkdown(doc));
    else console.log('ok');
    return;
  }
  if (command === 'check-review' && file && second && args.positional.length === 3) {
    report(checkReviewChange(readJson(file), readJson(second)));
    return;
  }
  if (command === 'check-progress' && file && second && args.positional.length === 3) {
    const previous = args.previous === undefined ? undefined : readFileSync(args.previous, 'utf8');
    report(checkProgressLog(readJson(file), readFileSync(second, 'utf8'), previous));
    return;
  }
  if (command === 'check-regen' && file && second && args.returned && args.positional.length === 3) {
    const selected = args.selected === undefined ? undefined : args.selected.split(',').map((id) => id.trim()).filter(Boolean);
    report(checkRegeneration(readJson(file), readJson(second), readJson(args.returned), { selected }));
    return;
  }
  console.error(
    'Usage: node okr.mjs check [--draft] <file.json> | render <file.json> | check-review <before.json> <after.json> | check-progress <file.json> <file.progress.jsonl> [--previous <older.jsonl>] | check-regen <before.json> <after.json> --returned <returned.json> [--selected id,id] | self-test',
  );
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
