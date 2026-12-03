import { Db } from './db';
import { Catalog } from './catalog';
import { Media } from './media';
import { deleteExpiredSessions } from './session-cleanup';
async function main() {
  const db = new Db();
  try {
    const expired = await deleteExpiredSessions(db);
    const objects = await new Media(db, new Catalog(db)).cleanup(process.argv[2] !== 'apply');
    console.log(JSON.stringify({ ...expired, ...objects }));
  } finally {
    await db.$disconnect();
  }
}
main().catch(() => {
  console.error('Maintenance failed; no volume reset was attempted.');
  process.exit(1);
});
