import { Db } from './db';
import { Catalog } from './catalog';
import { Media } from './media';
import { runCleanup } from './session-cleanup';
async function main() {
  const db = new Db();
  try {
    // Expired sessions and logs past retention (same run as the API's hourly cleanup).
    const cleaned = await runCleanup(db);
    const objects = await new Media(db, new Catalog(db)).cleanup(process.argv[2] !== 'apply');
    console.log(JSON.stringify({ ...cleaned, ...objects }));
  } finally {
    await db.$disconnect();
  }
}
main().catch(() => {
  console.error('Maintenance failed; no volume reset was attempted.');
  process.exit(1);
});
