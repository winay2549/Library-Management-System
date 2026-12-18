import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

test('demo catalog contains 10 main groups, 40 subsections and 160 unique book copies/covers', async () => {
  const data = JSON.parse(await fs.readFile(new URL('../scripts/demo-catalog.json', import.meta.url), 'utf8'));
  assert.deepEqual(data.map((m) => m.mainCode), Array.from({length: 10}, (_, i) => i + '00'));
  const copies = new Set();
  const covers = new Set();
  const titles = new Set();
  for (const main of data) {
    assert.equal(main.subcategories.length, 4);
    assert.equal(new Set(main.subcategories.map((sub) => sub.name)).size, 4);
    for (const sub of main.subcategories) {
      assert.equal(sub.books.length, 4);
      for (const book of sub.books) {
        assert.ok(book.title && book.title.length <= 200);
        assert.ok(book.author && book.author.length <= 150);
        assert.ok(book.copyCode.startsWith('DEMO-'));
        assert.ok(/^[a-z0-9-]{1,64}$/.test(book.coverKey));
        copies.add(book.copyCode);
        covers.add(book.coverKey);
        titles.add(book.title);
      }
    }
  }
  assert.equal(copies.size, 160);
  assert.equal(covers.size, 160);
  assert.equal(titles.size, 160);
});
