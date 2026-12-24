// Run with tsx and the backend's existing service credentials. No public metrics API.
const { createSupabaseAdmin } = require('../src/supabase.ts');
(async () => {
  const { data, error } = await createSupabaseAdmin()
    .from('creator_extraction_daily')
    .select('*')
    .order('day', { ascending: false })
    .limit(30);
  if (error) throw Error(error.message);
  console.table(data);
  if (!data.length) console.log('No creator preview events. Check FinOps metering.');
})().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
