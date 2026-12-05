import { test } from 'node:test';
import assert from 'node:assert/strict';

// Minimal DOM stub sufficient to import the browser entry module graph and
// drive the budget panel click handlers in Node.  Domain logic is covered by
// the other suites; this guards UI wiring and import/export names.
class FakeElement {
  constructor(tag = 'div', id = '') {
    this.tagName = String(tag).toUpperCase();
    this.id = id;
    this.children = [];
    this.parentNode = null;
    this.dataset = {};
    this.style = {};
    this._value = '';
    this.textContent = '';
    this.hidden = false;
    this.disabled = false;
    this.files = [];
    this.width = 550;
    this.height = 98;
    this.className = '';
    this.classList = {
      add: (...names) => {
        const set = new Set(this.className.split(/\s+/).filter(Boolean));
        for (const name of names) set.add(name);
        this.className = [...set].join(' ');
      },
      contains: name => this.className.split(/\s+/).includes(name),
    };
  }
  get value() { return this._value; }
  set value(v) { this._value = v === null || v === undefined ? '' : String(v); }
  get valueAsNumber() { return Number(this._value); }
  get firstChild() { return this.children[0] ?? null; }
  append(...nodes) {
    for (const node of nodes) { node.parentNode = this; this.children.push(node); }
    return nodes[nodes.length - 1];
  }
  appendChild(node) { node.parentNode = this; this.children.push(node); return node; }
  removeChild(node) {
    const i = this.children.indexOf(node);
    if (i >= 0) this.children.splice(i, 1);
    node.parentNode = null;
    return node;
  }
  replaceChildren(...nodes) {
    for (const child of this.children) child.parentNode = null;
    this.children = [...nodes];
    for (const node of this.children) node.parentNode = this;
  }
  remove() { this.parentNode?.removeChild(this); }
  setAttribute() {}
  removeAttribute() {}
  addEventListener() {}
  pause() {}
  load() {}
  play() { return Promise.resolve(); }
  click() {}
  getContext() {
    return new Proxy({}, { get: () => () => ({}) });
  }
  _findInput(field) {
    for (const child of this.children) {
      if (child.tagName === 'INPUT' && child.dataset.field === field) return child;
      const found = child._findInput?.(field);
      if (found) return found;
    }
    return null;
  }
  querySelector(selector) {
    const match = selector.match(/input\[data-field="([^"]+)"\]/);
    if (match) return this._findInput(match[1]) ?? null;
    return null;
  }
  querySelectorAll(selector) {
    if (selector === '.marker-row') return this.children.filter(c => c.classList?.contains('marker-row'));
    return [];
  }
}

function textOf(element) {
  return (element.textContent ?? '') + (element.children ?? []).map(textOf).join('');
}

function installDom() {
  const registry = new Map();
  const documentStub = {
    getElementById(id) {
      if (!registry.has(id)) registry.set(id, new FakeElement('div', id));
      return registry.get(id);
    },
    createElement(tag) { return new FakeElement(tag); },
    createTextNode(text) { const node = new FakeElement('#text'); node.textContent = text; return node; },
  };
  globalThis.document = documentStub;
  return id => documentStub.getElementById(id);
}

test('UI entry loads and the budget panel delivers, classifies failure, keeps prior session', async () => {
  const $ = installDom();
  $('block').value = '256'; // <select> has the 256 option selected by default
  await import('../ui/app.js');

  const noticeEl = $('notice');
  const budgetLine = $('budget');
  const cap = $('cap-bytes');
  const rows = $('transient-rows');
  const detail = $('plan-detail');
  const optimize = $('optimize');
  const detect = $('detect-transients');
  const addRow = $('add-transient');

  // Initial demo session loaded and the cap defaulted to the DAB1 file size.
  assert.equal($('block').value, '256');
  assert.equal(cap.value, '16858');
  assert.match(budgetLine.textContent, /DAB1 固定四位/);
  assert.ok(rows.querySelectorAll('.marker-row').length >= 1);

  // Detection helper runs through the DOM and rebuilds marker rows.
  detect.onclick();
  assert.match(noticeEl.textContent, /自动标出/);
  assert.ok(rows.querySelectorAll('.marker-row').length >= 1);

  // Deterministic single-marker flow: clear rows, add one, fill the attack
  // marker that crosses blocks 50/51/52 of the built-in demo source.
  rows.replaceChildren();
  addRow.onclick();
  assert.equal(rows.querySelectorAll('.marker-row').length, 1);
  const row = rows.querySelectorAll('.marker-row')[0];
  row.querySelector('input[data-field="start"]').value = '12900';
  row.querySelector('input[data-field="end"]').value = '13360';
  row.querySelector('input[data-field="maxError"]').value = '0.012';

  // Exact minimum feasible DAB2 budget for this marker (verified by the
  // domain scenarios): blocks 50=6bit, 51=8bit, 52=6bit.
  cap.value = '17239';
  optimize.onclick();
  assert.match(noticeEl.textContent, /选定精度组合|全部达标/);
  assert.match(noticeEl.textContent, /17239/);
  assert.match(budgetLine.textContent, /DAB2 可变精度/);
  assert.match(budgetLine.textContent, /8位×1/);
  assert.match(textOf(detail), /块平方误差/);

  // Shrink the cap by one byte -> budget-exceeded; the successful DAB2
  // session stays loaded and its summary line remains visible.
  cap.value = '17238';
  optimize.onclick();
  assert.match(noticeEl.textContent, /已保留上一份有效交付件/);
  assert.match(textOf(detail), /17239/);
  assert.match(budgetLine.textContent, /DAB2 可变精度/);

  // Impossible tolerance -> transient-unreachable with per-block detail.
  row.querySelector('input[data-field="maxError"]').value = '0.000001';
  cap.value = '1000000';
  optimize.onclick();
  assert.match(noticeEl.textContent, /瞬态要求无法达到/);
  assert.match(textOf(detail), /最好实测峰值|超出全部可用精度/);
});

test('UI rejects an empty/invalid marker row with a Chinese notice', async () => {
  const $ = installDom();
  $('block').value = '256';
  await import('../ui/app.js?smoke=invalid');
  const rows = $('transient-rows');
  assert.ok(rows.querySelectorAll('.marker-row').length >= 1);
  // The default row has empty start/end; click optimize with a positive cap.
  $('cap-bytes').value = '9999';
  $('optimize').onclick();
  assert.match($('notice').textContent, /瞬态区的起止帧无效/);
  assert.ok(!$('budget').textContent.includes('DAB2'), 'no delivery replaces the session');
});
