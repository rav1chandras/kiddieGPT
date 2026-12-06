const SOURCE_KEYS = ['activeTab', 'screenshot', 'localFile', 'phoneScan'];
function sourcePermissions(child) {
  return Object.fromEntries(SOURCE_KEYS.map(key => [key, child?.sourcePermissions?.[key] !== false]));
}
function sourceRequestAllowed(child, body) {
  const permissions = sourcePermissions(child);
  const source = body.sourceKind;
  // Source labels are UI context, not proof of how text or an image was obtained.
  const parts = Array.isArray(body.input) ? body.input.flatMap(item => Array.isArray(item?.content) ? item.content : []) : [];
  if (Array.isArray(body.input) && body.input.some(item => item?.role !== 'user' || !Array.isArray(item.content))) return false;
  if (parts.some(part => !part || !['input_text', 'input_image', 'input_file'].includes(part.type))) return false;
  const media = parts.some(part => part.type === 'input_image' || part.type === 'input_file');
  const file = parts.some(part => part.type === 'input_file');
  if (file && (!permissions.localFile || source !== 'localFile')) return false;
  if (source === 'text') return !media;
  if (SOURCE_KEYS.includes(source)) return permissions[source] && (!media || ['screenshot', 'localFile'].includes(source));
  return SOURCE_KEYS.every(key => permissions[key]);
}
module.exports = { SOURCE_KEYS, sourcePermissions, sourceRequestAllowed };
