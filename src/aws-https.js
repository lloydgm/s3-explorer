const fs = require('node:fs');
const https = require('node:https');
const { NodeHttpHandler } = require('@smithy/node-http-handler');

function awsHttpsOptions(env = process.env) {
  if (!env.AWS_CA_BUNDLE) return {};
  let ca;
  try { ca = fs.readFileSync(env.AWS_CA_BUNDLE); }
  catch (error) { throw new Error(`Cannot load AWS_CA_BUNDLE at ${env.AWS_CA_BUNDLE}: ${error.message}`); }
  return { requestHandler: new NodeHttpHandler({ httpsAgent: new https.Agent({ ca }) }) };
}

module.exports = { awsHttpsOptions };
