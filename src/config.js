const fs = require('node:fs');

function readJson(path, fallback) {
  try { return JSON.parse(fs.readFileSync(path, 'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT' && fallback !== undefined) return fallback;
    throw new Error(`Cannot load ${path}: ${error.message}`);
  }
}

function loadConfig(env = process.env) {
  const bucketConfig = readJson(env.BUCKET_CONFIG_PATH || '/app/config/buckets.json', { buckets: {} });
  const cliConfig = readJson(env.CLI_ALLOWLIST_PATH || '/app/config/cli-allowlist.json', { users: [] });
  if (!bucketConfig.buckets || typeof bucketConfig.buckets !== 'object') throw new Error('buckets config must contain a buckets object');
  if (!Array.isArray(cliConfig.users)) throw new Error('CLI allowlist must contain a users array');
  return { bucketConfig, cliConfig };
}

module.exports = { loadConfig };
