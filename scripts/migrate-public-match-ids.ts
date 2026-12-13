import { closeMongo, getDb } from "@/lib/db/mongo";

const START = 10000;

async function main() {
  const db = await getDb();
  const matches = db.collection<any>("matches");
  const counters = db.collection<any>("counters");
  const max = await matches.findOne({}, { sort: { publicMatchId: -1 }, projection: { publicMatchId: 1 } });
  const initial = Math.max(START, Number(max?.publicMatchId || 0) + 1);
  await counters.updateOne({ _id: "matches:publicMatchId" }, { $max: { next: initial } }, { upsert: true });
  const rows = matches.find({ publicMatchId: { $exists: false } }, { projection: { _id: 1 } }).sort({ kickoffAt: 1 });
  let assigned = 0;
  for await (const row of rows) {
    const counter = await counters.findOneAndUpdate({ _id: "matches:publicMatchId" }, { $inc: { next: 1 } }, { returnDocument: "before" });
    const publicMatchId = Number(counter?.next ?? initial);
    const result = await matches.updateOne({ _id: row._id, publicMatchId: { $exists: false } }, { $set: { publicMatchId, updatedAt: new Date() } });
    assigned += result.modifiedCount;
  }
  console.log(`Assigned ${assigned} public match IDs.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeMongo();
  });
