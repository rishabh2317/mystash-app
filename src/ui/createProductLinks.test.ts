import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptyWorkspace, readWorkspace, workspaceKey, workspaceQueue } from './studioWorkspace';
import { collectStudioProductLinks, parseStudioLinkInput, removeStudioLink, orderedProducts, moveStudioProduct } from './createProductLinks';

const fields = (values: string[]) => values.map((value, id) => ({ id, value }));
for (const count of [1, 2, 5]) test(`collects ${count} product URLs in one batch`, () => {
  const values = Array.from({ length: count }, (_, i) => ` https://shop.example/product/${i}?affiliate=keep-${i} `);
  const result = collectStudioProductLinks(fields(values));
  assert.equal(result.valid, true);
  assert.deepEqual(result.urls, values.map(value => value.trim()));
});
test('ignores optional blanks and submits normalized duplicates only once', () => {
  const result = collectStudioProductLinks(fields([' https://SHOP.example/p?ref=affiliate#details ', '', '   ', 'https://shop.example/p?ref=affiliate']));
  assert.equal(result.valid, true);
  assert.deepEqual(result.urls, ['https://SHOP.example/p?ref=affiliate#details']);
  assert.deepEqual(result.duplicates, [3]);
});
test('a nonempty invalid field blocks the whole batch and identifies only that field', () => {
  for (const value of ['not a url', 'ftp://shop.example/p', 'javascript:alert(1)', 'https://']) {
    const result = collectStudioProductLinks([{ id: 4, value: 'https://shop.example/valid' }, { id: 8, value }]);
    assert.equal(result.valid, false);
    assert.deepEqual(Object.keys(result.errors), ['8']);
  }
  assert.equal(collectStudioProductLinks(fields(['', ' '])).valid, false);
  assert.equal(collectStudioProductLinks(fields(Array.from({ length: 6 }, (_, i) => `https://shop.example/${i}`))).valid, false);
});

test('shared messages preserve tracking, ignore surrounding text and count unique URLs', () => {
  const url = 'https://shop.example/p?tag=x%2By&sig=a+b#blue';
  const result = parseStudioLinkInput(`Look at this “${url}”\n${url}\nhttps://shop.example/b`);
  assert.equal(result.valid, true);
  assert.deepEqual(result.urls, [url, 'https://shop.example/b']);
  assert.equal(result.duplicates.length, 1);
});
test('link composer does not submit empty, malformed or oversized batches', () => {
  assert.equal(parseStudioLinkInput('').error, null);
  for (const text of ['', 'hello', 'https://a.example https://', 'javascript:alert(1)']) {
    assert.equal(parseStudioLinkInput(text).valid, false);
  }
  const batch = Array.from({length: 5}, (_, i) => 'https://shop.example/' + i).join('\n');
  assert.equal(parseStudioLinkInput(batch + '\nhttps://shop.example/0').valid, true);
  assert.equal(parseStudioLinkInput(batch + '\nhttps://shop.example/6').valid, false);
});

test('shared punctuation and adjacent links preserve affiliate destination bytes', () => {
  const a = 'https://shop.example/p?ref=tag';
  const b = 'https://b.example/p(blue)?sig=A%2Bb=&to=https://shop.example/x#buy';
  assert.deepEqual(parseStudioLinkInput('Buy (' + a + ').').urls, [a]);
  assert.deepEqual(parseStudioLinkInput(a + ',' + b).urls, [a, b]);
  assert.deepEqual(parseStudioLinkInput('Take a look https://shop.example/p.').urls, ['https://shop.example/p']);
  assert.deepEqual(parseStudioLinkInput('https://a.example/p?q=a,b;c&sig=a+b==').urls,
    ['https://a.example/p?q=a,b;c&sig=a+b==']);
});

test('invalid URLs remain actionable beside a valid product and block the batch', () => {
  const good = 'https://a.example/p?ref=one';
  for (const bad of ['https:/b.example/p', 'www.b.example/p', 'b.example/p', 'ftp://b.example/p',
    'https://user:password@b.example/p', 'https://b.example:8888/p', 'https://b.example/' + 'x'.repeat(4096)]) {
    const input = good + '\n' + bad;
    const result = parseStudioLinkInput(input);
    assert.equal(result.valid, false);
    assert.deepEqual(Object.keys(result.errors), ['1']);
    assert.equal(removeStudioLink(input, 1), good);
  }
});

test('remove only the chosen occurrence, including repeated and excess links', () => {
  const rows = Array.from({ length: 6 }, (_, i) => 'https://a.example/' + i);
  const input = [...rows, rows[1]].join('\n');
  assert.deepEqual(parseStudioLinkInput(input).duplicates, [6]);
  assert.ok(parseStudioLinkInput(input).errors[5]);
  assert.equal(parseStudioLinkInput(removeStudioLink(input, 5)).valid, true);
  assert.equal(removeStudioLink(input, 6), rows.join('\n'));
});

test('Move to first, moves and refreshed products keep a stable order without mutating the draft', () => {
  const ids = ['a', 'b', 'c'];
  const moved = moveStudioProduct(ids, 'c', 'first');
  assert.deepEqual(moved, ['c', 'a', 'b']);
  assert.deepEqual(moveStudioProduct(moved, 'a', 'up'), ['a', 'c', 'b']);
  assert.deepEqual(moveStudioProduct(moved, 'a', 'down'), ['c', 'b', 'a']);
  assert.deepEqual(orderedProducts(['a','b','c','d'].map(id => ({ id })), moved).map(p => p.id),
    ['c','a','b','d']);
  assert.equal(moveStudioProduct(ids, 'a', 'up'), ids);
  assert.equal(moveStudioProduct(ids, 'c', 'down'), ids);
  assert.deepEqual(ids, ['a','b','c']);
});

test('draft workspace restores pending links, order and exclusions for the right owner only', async () => {
  const enqueue = workspaceQueue();
  const keys = [workspaceKey('a'), workspaceKey('b'), workspaceKey('a','draft')];
  assert.equal(new Set(keys).size, 3);
  const saved = { input: 'https://shop.example/?tag=a', order: ['b','a'], excluded: ['c'] };
  const storage = new Map<string, string>();
  const writing = enqueue(async () => { await Promise.resolve(); storage.set(keys[2], JSON.stringify(saved)); });
  const reading = enqueue(async () => readWorkspace(storage.get(keys[2]) ?? null));
  await writing;
  assert.deepEqual(await reading, saved);
  assert.deepEqual(readWorkspace(storage.get(keys[1]) ?? null), emptyWorkspace);
  await assert.rejects(enqueue(async () => readWorkspace('{"input":false}')));
  assert.deepEqual(await enqueue(async () => readWorkspace(null)), emptyWorkspace);
});

test('Studio inline actions leave room for link labels, validation and adjacent controls in both themes', async () => {
  const { readFileSync } = await import('node:fs');
  const { actionStyle } = await import('../theme/controls');
  const { getThemeTokens } = await import('../theme/tokens');
  const source = ['components/create/CreateProductLinks.tsx', 'app/(tabs)/create/index.tsx']
    .map(path => readFileSync(path, 'utf8')).join('\n');
  assert.doesNotMatch(source, /Product options|setMenuId|Collection cover|First product/);
  assert.match(source, /width: BUTTON.touchTarget, height: BUTTON.touchTarget/);
  assert.match(source, /disabled=\{locked \|\| index <= 0\}/);
  assert.match(source, /disabled=\{locked \|\| index >= includedProducts.length - 1\}/);
  for (const direction of ['first', 'up', 'down']) assert.ok(source.includes("onPress={() => move('" + direction + "')}"));
  assert.match(source, /Remove ' \+ product.name \+ ' from collection/);
  for (const label of ['Remove', 'Retry']) {
    const start = source.indexOf('<ActionButton label="' + label + '"');
    assert.ok(start >= 0, label);
    const props = source.slice(start, source.indexOf('/>', start));
    assert.match(props, /accessibilityLabel=/);
    assert.match(props, /variant="quiet"/);
    for (const mode of ['titanium', 'nebula'] as const) {
      const { style } = actionStyle(getThemeTokens(mode), 'quiet', props.includes('size="compact"'), 48);
      assert.equal(style.width, undefined, label);
      assert.ok(style.minHeight >= 44);
    }
  }
});
