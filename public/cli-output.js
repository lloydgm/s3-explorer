function shellQuote(value) {
  return `'${String(value).replaceAll("'", `'"'"'`)}'`;
}

function formatCredentialOutput(credentials, context = {}) {
  const profile = 's3-explorer';
  const allowedBuckets = Array.isArray(credentials.allowedBuckets) ? credentials.allowedBuckets : [];
  const bucket = allowedBuckets.includes(context.bucket) ? context.bucket : allowedBuckets[0];
  const prefix = bucket === context.bucket && typeof context.prefix === 'string' ? context.prefix : '';
  const location = bucket ? `s3://${bucket}/${prefix}` : 's3://YOUR_ALLOWED_BUCKET/';
  const lines = [
    '# Add this profile to ~/.aws/config',
    credentials.profileSnippet,
    `# Expires: ${new Date(credentials.expiration).toISOString()}`,
    '',
    '# Verify the temporary session',
    `aws sts get-caller-identity --profile ${profile}`,
    '',
    '# List the current S3 location',
    `aws s3 ls ${shellQuote(location)} --profile ${profile}`
  ];

  const selected = context.selectedItem;
  if (bucket === context.bucket && selected?.type === 'key' && typeof selected.value === 'string') {
    lines.push('', '# Download the selected object', `aws s3 cp ${shellQuote(`s3://${bucket}/${selected.value}`)} . --profile ${profile}`);
  } else if (bucket === context.bucket && selected?.type === 'prefix' && typeof selected.value === 'string') {
    const folder = selected.value.replace(/\/$/, '').split('/').pop() || 'download';
    lines.push('', '# Download the selected folder', `aws s3 cp ${shellQuote(`s3://${bucket}/${selected.value}`)} ${shellQuote(`./${folder}/`)} --recursive --profile ${profile}`);
  } else {
    lines.push(
      '',
      '# Download an object (replace path/to/object)',
      `aws s3 cp ${shellQuote(`${location}path/to/object`)} . --profile ${profile}`,
      '',
      '# Download a folder (replace path/to/folder)',
      `aws s3 cp ${shellQuote(`${location}path/to/folder/`)} ./download/ --recursive --profile ${profile}`
    );
  }

  return lines.join('\n');
}

if (typeof window !== 'undefined') window.S3ExplorerCli = { formatCredentialOutput };
if (typeof module !== 'undefined') module.exports = { formatCredentialOutput, shellQuote };
