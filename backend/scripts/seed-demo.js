import fs from 'node:fs/promises';

// One-time, transactional dataset. Existing records are never overwritten.
export async function seedDemoCatalog(conn, now) {
  if (process.env.SEED_DEMO === 'false' || process.env.NODE_ENV === 'test' || process.env.DB_NAME === 'lms_test') return;
  const catalog = JSON.parse(await fs.readFile(new URL('./demo-catalog.json', import.meta.url), 'utf8'));
  await conn.beginTransaction();
  try {
    const [marker] = await conn.query(
      "INSERT IGNORE INTO settings (skey, svalue) VALUES ('demo_catalog_v1', '1')"
    );
    if (!marker.affectedRows) {
      await conn.rollback();
      return;
    }
    let count = 0;
    for (const [index, main] of catalog.entries()) {
      const [[category]] = await conn.query('SELECT id FROM categories_main WHERE dcode = ?', [main.mainCode]);
      // A previously edited main code may conflict with the original seed name.
      // Do not block startup or recreate/rename a user's category in that case.
      if (!category) {
        console.warn('[seed] skip missing demo main category: ' + main.mainCode);
        continue;
      }
      const lock = String.fromCharCode(65 + index);
      for (const [subIndex, sub] of main.subcategories.entries()) {
        const shelf = String(subIndex + 1);
        await conn.query('INSERT IGNORE INTO categories_sub (main_id, name, created_at, updated_at) VALUES (?, ?, ?, ?)', [category.id, sub.name, now, now]);
        const [[subcategory]] = await conn.query('SELECT id FROM categories_sub WHERE main_id = ? AND name = ?', [category.id, sub.name]);
        await conn.query('INSERT IGNORE INTO locations (lock_name, shelf_name, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [lock, shelf, sub.name, now, now]);
        const [[location]] = await conn.query('SELECT id FROM locations WHERE lock_name = ? AND shelf_name = ?', [lock, shelf]);
        for (const book of sub.books) {
          const [[existing]] = await conn.query('SELECT id FROM book_copies WHERE copy_code = ?', [book.copyCode]);
          if (existing) continue;
          const [insert] = await conn.query('INSERT INTO books (title, author, sub_id, cover_key, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', [book.title, book.author, subcategory.id, book.coverKey, now, now]);
          await conn.query("INSERT INTO book_copies (book_id, copy_code, location_id, status, created_at, updated_at) VALUES (?, ?, ?, 'available', ?, ?)", [insert.insertId, book.copyCode, location.id, now, now]);
          count++;
        }
      }
    }
    await conn.commit();
    console.log('[seed] demo catalog: ' + count + ' new book copies');
  } catch (err) {
    await conn.rollback();
    throw err;
  }
}
