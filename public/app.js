const state = { bucket: '', prefix: '', buckets: [], user: '' };
const $ = (id) => document.getElementById(id);
const esc = (value) => String(value).replace(/[&<>'"]/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', "'":'&#39;', '"':'&quot;' })[c]);
const size = (n) => { if (n == null) return ''; const i = Math.min(Math.floor(Math.log(Math.max(n, 1)) / Math.log(1024)), 4); return `${(n / (1024 ** i)).toFixed(i ? 1 : 0)} ${['B','KiB','MiB','GiB','TiB'][i]}`; };
const folderIcon = '<span class="item-icon folder" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 6a3 3 0 0 1 3-3h4l2 2h6a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6Z"/></svg></span>';
const fileIcon = '<span class="item-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 2h8l5 5v15H6V2Zm8 2.5V8h3.5L14 4.5ZM8 12v2h8v-2H8Zm0 4v2h6v-2H8Z"/></svg></span>';
const systemDarkMode = window.matchMedia('(prefers-color-scheme: dark)');
function activeTheme() { return document.documentElement.dataset.theme || (systemDarkMode.matches ? 'dark' : 'light'); }
function syncThemeToggle() {
  const dark = activeTheme() === 'dark';
  $('theme-moon').toggleAttribute('hidden', dark);
  $('theme-sun').toggleAttribute('hidden', !dark);
  $('theme-toggle').setAttribute('aria-label', `Switch to ${dark ? 'light' : 'dark'} mode`);
  $('theme-toggle').title = `Switch to ${dark ? 'light' : 'dark'} mode`;
  $('theme-toggle').setAttribute('aria-pressed', String(dark));
}
function toggleTheme() {
  const theme = activeTheme() === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem('s3-explorer-theme', theme); } catch {}
  syncThemeToggle();
}
async function request(url, options) { const res = await fetch(url, options); if (!res.ok) { const error = new Error((await res.json().catch(() => ({}))).error || res.statusText); error.status = res.status; throw error; } return res.json(); }
function renderBuckets() { $('bucket').innerHTML = state.buckets.map(b => `<option value="${esc(b.name)}">${esc(b.label && b.label !== b.name ? `${b.label} — ${b.name}` : b.name)}</option>`).join(''); }
function syncTreeSelection() { document.querySelectorAll('.tree-node').forEach(node => node.classList.toggle('active', node.dataset.prefix === state.prefix)); }
function navigateToPrefix(prefix) { state.prefix = prefix; syncTreeSelection(); loadObjects(); }
async function treePrefixes(bucket, prefix) {
  const prefixes = new Set();
  let token;
  do {
    const query = new URLSearchParams({ bucket, prefix });
    if (token) query.set('token', token);
    const page = await request(`/api/objects?${query}`);
    page.prefixes.forEach(value => prefixes.add(value));
    token = page.nextToken;
  } while (token);
  return [...prefixes].sort();
}
function treeItem(prefix, parentPrefix) {
  const item = document.createElement('li'); item.className = 'tree-item'; item.setAttribute('role', 'treeitem'); item.setAttribute('aria-expanded', 'false');
  const row = document.createElement('div'); row.className = 'tree-row';
  const caret = document.createElement('button'); caret.className = 'tree-caret'; caret.type = 'button'; caret.setAttribute('aria-label', `Expand ${prefix}`); caret.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7V5Z"/></svg>';
  const node = document.createElement('button'); node.className = 'tree-node'; node.type = 'button'; node.dataset.prefix = prefix; node.title = prefix;
  node.textContent = prefix.slice(parentPrefix.length).replace(/\/$/, '') || prefix;
  const children = document.createElement('ul'); children.setAttribute('role', 'group'); children.hidden = true;
  row.append(caret, node); item.append(row, children);
  let loaded = false;
  async function expand() {
    item.classList.add('expanded'); item.setAttribute('aria-expanded', 'true'); children.hidden = false;
    if (loaded || item.dataset.loading === 'true') return;
    item.dataset.loading = 'true'; children.innerHTML = '<li class="tree-message">Loading…</li>';
    const bucket = state.bucket;
    try {
      const prefixes = await treePrefixes(bucket, prefix);
      if (bucket !== state.bucket) return;
      children.replaceChildren(...prefixes.map(child => treeItem(child, prefix)));
      loaded = true;
      if (!prefixes.length) { item.classList.add('leaf'); children.hidden = true; item.removeAttribute('aria-expanded'); }
    } catch (error) {
      children.innerHTML = `<li class="tree-message">${esc(error.message)}</li>`;
    } finally { delete item.dataset.loading; syncTreeSelection(); }
  }
  caret.onclick = () => {
    if (item.classList.contains('expanded')) { item.classList.remove('expanded'); item.setAttribute('aria-expanded', 'false'); children.hidden = true; }
    else expand();
  };
  node.onclick = () => { navigateToPrefix(prefix); expand(); };
  return item;
}
function renderTree() {
  const tree = $('folder-tree'); tree.replaceChildren();
  const root = treeItem('', '');
  root.querySelector('.tree-node').textContent = state.bucket;
  root.querySelector('.tree-node').title = `s3://${state.bucket}/`;
  tree.append(root);
  root.querySelector('.tree-caret').click();
  syncTreeSelection();
}
function setTreeCollapsed(collapsed) {
  $('explorer-layout').classList.toggle('tree-collapsed', collapsed);
  $('tree-expand').hidden = !collapsed;
  try { localStorage.setItem('s3-explorer-tree-collapsed', String(collapsed)); } catch {}
}
async function loadObjects() {
  $('status').textContent = ''; $('prefix').textContent = `s3://${state.bucket}/${state.prefix}`;
  $('objects').innerHTML = '<tr><td colspan="4" class="empty-state">Loading objects…</td></tr>';
  $('objects').closest('table').setAttribute('aria-busy', 'true');
  try { const data = await request(`/api/objects?bucket=${encodeURIComponent(state.bucket)}&prefix=${encodeURIComponent(state.prefix)}`); renderObjects(data); }
  catch (error) { $('status').textContent = error.message; $('objects').innerHTML = '<tr><td colspan="4" class="empty-state">Objects could not be loaded.</td></tr>'; }
  finally { $('objects').closest('table').setAttribute('aria-busy', 'false'); $('up').disabled = !state.prefix; }
}
function renderObjects(data) {
  const folders = data.prefixes.map(p => `<tr><td><input class="download-select" data-type="prefix" type="checkbox" value="${esc(p)}" aria-label="Select all files in ${esc(p)}"></td><td><a href="#" data-prefix="${esc(p)}">${folderIcon}<span>${esc(p.slice(state.prefix.length))}</span></a></td><td>Folder</td><td>—</td></tr>`);
  const objects = data.objects.map(o => `<tr><td><input class="download-select" data-type="key" type="checkbox" value="${esc(o.key)}" aria-label="Select ${esc(o.key)}"></td><td><span class="item-name">${fileIcon}<span>${esc(o.key.slice(state.prefix.length))}</span></span></td><td>${size(o.size)}</td><td>${o.lastModified ? new Date(o.lastModified).toLocaleString() : '—'}</td></tr>`);
  $('objects').innerHTML = folders.concat(objects).join('') || '<tr><td colspan="4" class="empty-state">This folder is empty.</td></tr>';
  document.querySelectorAll('a[data-prefix]').forEach(a => a.onclick = e => { e.preventDefault(); navigateToPrefix(a.dataset.prefix); });
  document.querySelectorAll('.download-select').forEach(input => input.onchange = updateSelection);
  updateSelection();
}
function selectedItems() { return [...document.querySelectorAll('.download-select:checked')]; }
function updateSelection() { const items = selectedItems(); const count = items.length; $('download-selected').disabled = count === 0; $('copy-arn').disabled = count !== 1; $('selection-count').textContent = count ? `${count} item${count === 1 ? '' : 's'} selected` : 'No files or folders selected'; $('copy-status').textContent = ''; }
function downloadPayload() {
  const payload = { bucket: state.bucket, basePrefix: state.prefix, key: [], prefix: [] };
  selectedItems().forEach((item) => payload[item.dataset.type].push(item.value));
  return payload;
}
function submitArchive(payload) {
  const form = document.createElement('form'); form.method = 'POST'; form.action = '/api/download-archive'; form.target = 'download-frame';
  const add = (name, value) => { const input = document.createElement('input'); input.type = 'hidden'; input.name = name; input.value = value; form.append(input); };
  add('bucket', payload.bucket); add('basePrefix', payload.basePrefix); payload.key.forEach(key => add('key', key)); payload.prefix.forEach(prefix => add('prefix', prefix));
  document.body.append(form); form.submit(); form.remove();
}
async function copyToClipboard(value) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(value);
  const input = document.createElement('textarea'); input.value = value; input.style.position = 'fixed'; input.style.opacity = '0'; document.body.append(input); input.select();
  const copied = document.execCommand('copy'); input.remove(); if (!copied) throw new Error('Clipboard access was denied');
}
async function init() {
  try {
    const [me, buckets] = await Promise.all([request('/api/me'), request('/api/buckets')]);
    $('identity').textContent = me.user; state.user = me.user; state.buckets = buckets;
    if (!buckets.length) throw new Error('No S3 buckets are configured for S3 Explorer.');
    renderBuckets(); state.bucket = buckets[0].name; $('description').textContent = buckets[0].description || ''; renderTree();
    $('credentials').hidden = false;
    await loadObjects();
  } catch (error) { $('status').textContent = error.message; }
}
$('bucket').onchange = e => { state.bucket = e.target.value; state.prefix = ''; $('description').textContent = state.buckets.find(b => b.name === state.bucket)?.description || ''; renderTree(); loadObjects(); };
$('up').onclick = () => navigateToPrefix(state.prefix.replace(/[^/]+\/$/, ''));
$('tree-collapse').onclick = () => setTreeCollapsed(true);
$('tree-expand').onclick = () => setTreeCollapsed(false);
$('theme-toggle').onclick = toggleTheme;
systemDarkMode.addEventListener('change', () => { if (!document.documentElement.dataset.theme) syncThemeToggle(); });
$('download-selected').onclick = async () => { const button = $('download-selected'); const payload = downloadPayload(); button.disabled = true; $('status').textContent = ''; try { const plan = await request('/api/download-plan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }); if (plan.type === 'direct') window.location.assign(plan.url); else submitArchive(payload); } catch (error) { $('status').textContent = error.message; if (error.status === 413) $('credentials').scrollIntoView({ behavior: 'smooth', block: 'center' }); } finally { updateSelection(); } };
$('copy-arn').onclick = async () => { const item = selectedItems()[0]; if (!item) return; try { await copyToClipboard(`arn:aws:s3:::${state.bucket}/${item.value}`); $('copy-status').textContent = 'ARN copied'; } catch (error) { $('copy-status').textContent = error.message; } };
$('request-credentials').onclick = async () => { const button = $('request-credentials'); button.disabled = true; try { const c = await request('/api/cli-credentials', { method: 'POST' }); const items = selectedItems(); const selectedItem = items.length === 1 ? { type: items[0].dataset.type, value: items[0].value } : undefined; $('credential-output').textContent = window.S3ExplorerCli.formatCredentialOutput(c, { bucket: state.bucket, prefix: state.prefix, selectedItem }); $('credential-output').hidden = false; } catch (e) { $('credential-output').textContent = e.message; $('credential-output').hidden = false; if (e.status === 403) { $('access-request').hidden = false; if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(state.user)) $('request-email').value = state.user; $('access-request').scrollIntoView({ behavior: 'smooth', block: 'start' }); $('request-first-name').focus({ preventScroll: true }); } } finally { button.disabled = false; } };
$('access-request-form').onsubmit = async (event) => { event.preventDefault(); const form = event.currentTarget; const button = $('submit-access-request'); const status = $('access-request-status'); button.disabled = true; status.className = ''; status.textContent = 'Sending…'; try { const result = await request('/api/access-requests', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.fromEntries(new FormData(form))) }); status.className = 'success'; status.textContent = result.message; form.querySelectorAll('input, textarea').forEach(field => field.disabled = true); } catch (error) { status.className = 'error'; status.textContent = error.message; button.disabled = false; } };
let treeCollapsed = false;
try { treeCollapsed = localStorage.getItem('s3-explorer-tree-collapsed') === 'true'; } catch {}
setTreeCollapsed(treeCollapsed);
syncThemeToggle();
init();
