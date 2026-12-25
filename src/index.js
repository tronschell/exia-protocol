// Reference implementation of the Exia Package Protocol, version 2 (see SPEC.md).
// No dependencies: validate(), render(), finish(), probes() and installLink().

export const PROTOCOL_VERSION = 2;
export const CALLBACK_URL = 'projectexia://package-login';
export const INSTALL_PAGE = 'https://tronschell.github.io/exia-protocol/install/';

const FIELD_TYPES = ['text', 'secret', 'toggle', 'choice', 'multi', 'login', 'link'];
export const DEBRID_SERVICES = ['none', 'realdebrid', 'torbox', 'alldebrid', 'premiumize', 'debridlink', 'offcloud', 'easydebrid', 'putio'];
const SHARED_TYPES = { 'debrid.service': 'choice', languages: 'multi', 'hide-cam': 'toggle' };
const ENCODINGS = ['sdk', 'pipe', 'base64', 'post'];
const LANGUAGE_PATTERN = /^[a-z]{2,3}$/;
const MAX_CONFIG_DEPTH = 4;
const ITEM_TYPES = ['repository', 'addon', 'metadata'];
const PROVIDERS = ['anilist', 'kitsu', 'mal', 'tmdb'];
const KEY_PROVIDERS = ['anilist', 'mal', 'tmdb'];
const LIST_PROVIDERS = ['anilist', 'kitsu', 'mal'];

const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z0-9]+(?:-[a-z0-9]+)*)+$/;
const FIELD_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,31}$/;
const VERSION_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const CONFIG_KEY_PATTERN = /^[A-Za-z0-9_.-]{1,64}$/;
const PARAM_PATTERN = /^[A-Za-z0-9_.-]{1,64}$/;
const TEMPLATE = /\{\{([^{}]*)\}\}/g;
const WHOLE_TEMPLATE = /^\{\{([A-Za-z][A-Za-z0-9_]{0,31})\}\}$/;

const PACKAGE_KEYS = ['$schema', 'exia', 'id', 'name', 'description', 'version', 'icon', 'fields', 'items'];
const ITEM_KEYS = {
  common: ['type', 'title', 'description', 'icon', 'required', 'fields'],
  repository: ['url', 'ids', 'probe'],
  addon: ['url', 'config', 'probe', 'encoding', 'post'],
  metadata: ['provider', 'key', 'first'],
};
const FIELD_KEYS = {
  text: ['type', 'id', 'title', 'required', 'default', 'format', 'when', 'shared'],
  secret: ['type', 'id', 'title', 'required', 'when', 'shared'],
  toggle: ['type', 'id', 'title', 'default', 'when', 'shared'],
  choice: ['type', 'id', 'title', 'options', 'default', 'when', 'shared'],
  multi: ['type', 'id', 'title', 'options', 'default', 'separator', 'required', 'when', 'shared'],
  login: ['type', 'id', 'title', 'url', 'param', 'required', 'when', 'shared'],
  link: ['type', 'title', 'url', 'when'],
};

/** The Exia setting a `shared` value names, with the field type it needs, or null when Exia doesn't share it. */
export function sharedSetting(shared) {
  if (!isString(shared)) return null;
  if (SHARED_TYPES[shared]) return { setting: shared, type: SHARED_TYPES[shared] };
  const debrid = shared.match(/^debrid\.([a-z]+)$/);
  if (debrid && debrid[1] !== 'none' && debrid[1] !== 'service' && DEBRID_SERVICES.includes(debrid[1])) {
    return { setting: shared, type: 'secret', service: debrid[1] };
  }
  return null;
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isString = (v) => typeof v === 'string';
const length = (s) => [...s].length;

function parseURL(value, { https = false } = {}) {
  try {
    const url = new URL(value);
    if (https ? url.protocol !== 'https:' : !['http:', 'https:'].includes(url.protocol)) return null;
    return url;
  } catch {
    return null;
  }
}

/** The closest of `options` to `word` when it's a likely typo (edit distance 2 or less), else null. */
export function closest(word, options) {
  if (!isString(word)) return null;
  const distance = (a, b) => {
    const row = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      let previous = row[0];
      row[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const current = row[j];
        row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1].toLowerCase() === b[j - 1].toLowerCase() ? 0 : 1));
        previous = current;
      }
    }
    return row[b.length];
  };
  let best = null;
  let bestDistance = 3;
  for (const option of options) {
    const d = distance(word, option);
    if (d < bestDistance) { best = option; bestDistance = d; }
  }
  return best;
}

const suggest = (word, options) => {
  const match = closest(word, options);
  return match && match !== word ? `; did you mean "${match}"?` : '';
};

/** Template names in a string, in order (may repeat). */
export function templates(value) {
  return isString(value) ? [...value.matchAll(TEMPLATE)].map((m) => m[1]) : [];
}

/**
 * Checks a parsed exia.json against every rule in SPEC.md.
 * Returns { valid, errors: [{ path, message }], warnings: [{ path, message }] }.
 */
export function validate(pkg) {
  const errors = [];
  const warnings = [];
  const error = (path, message) => errors.push({ path, message });
  const warn = (path, message) => warnings.push({ path, message });
  const needsV2 = [];
  const v2 = (path, what) => needsV2.push({ path, what });

  if (!isObject(pkg)) {
    error('', 'the package must be a JSON object');
    return { valid: false, errors, warnings };
  }

  const unknown = (object, allowed, path) => {
    for (const key of Object.keys(object)) {
      if (!allowed.includes(key)) warn(path ? `${path}.${key}` : key, `unknown property "${key}" is ignored${suggest(key, allowed)}`);
    }
  };
  const text = (value, path, max, required) => {
    if (value === undefined) {
      if (required) error(path, 'is required');
      return;
    }
    if (!isString(value) || value.trim() === '') return error(path, 'must be a non-empty string');
    if (length(value) > max) error(path, `must be at most ${max} characters`);
    if (/[\r\n]/.test(value)) error(path, 'must be one line');
  };
  const iconURL = (value, path) => {
    if (value === undefined) return;
    if (!isString(value) || !parseURL(value, { https: true })) error(path, 'must be an https URL');
  };

  // Package
  unknown(pkg, PACKAGE_KEYS, '');
  if (pkg.exia === undefined) error('exia', 'is required');
  else if (!Number.isInteger(pkg.exia) || pkg.exia < 1) error('exia', 'must be a positive integer');
  else if (pkg.exia > PROTOCOL_VERSION) error('exia', `needs protocol version ${pkg.exia}; this validator supports ${PROTOCOL_VERSION}`);

  if (pkg.id === undefined) error('id', 'is required');
  else if (!isString(pkg.id) || !ID_PATTERN.test(pkg.id) || pkg.id.length > 100) {
    error('id', 'must be a lowercase reverse-DNS id like "org.example.pack", at most 100 characters');
  }
  text(pkg.name, 'name', 40, true);
  text(pkg.description, 'description', 80, false);
  if (pkg.version === undefined) error('version', 'is required');
  else if (!isString(pkg.version) || !VERSION_PATTERN.test(pkg.version)) error('version', 'must be a semantic version like "1.0.0"');
  iconURL(pkg.icon, 'icon');

  // Fields
  const declared = new Map(); // id -> field, across the package
  const sharedSeen = new Map(); // shared setting -> path of the field that asks for it
  const checkOptions = (field, at, max) => {
    if (!Array.isArray(field.options)) {
      error(`${at}.options`, 'is required and must be an array');
      return null;
    }
    if (field.options.length < 2 || field.options.length > max) error(`${at}.options`, `must have 2 to ${max} options`);
    const values = new Set();
    field.options.forEach((option, i) => {
      const op = `${at}.options[${i}]`;
      if (!isObject(option)) return error(op, 'must be an object with value and title');
      unknown(option, ['value', 'title', 'shared'], op);
      if (!isString(option.value) || option.value === '' || length(option.value) > 64) {
        error(`${op}.value`, 'must be a string of 1 to 64 characters');
      } else if (values.has(option.value)) {
        error(`${op}.value`, `"${option.value}" is listed twice`);
      } else {
        values.add(option.value);
      }
      text(option.title, `${op}.title`, 40, true);
      if (option.shared !== undefined && (!isString(option.shared) || option.shared === '' || length(option.shared) > 64)) {
        error(`${op}.shared`, 'must be a string of 1 to 64 characters');
      }
    });
    return values;
  };
  const checkCondition = (when, at, scope, description) => {
    if (!isObject(when) || Object.keys(when).length === 0) return error(at, 'must be an object naming at least one field');
    for (const [ref, expected] of Object.entries(when)) {
      const target = scope.get(ref);
      const wp = `${at}.${ref}`;
      if (!target) {
        error(wp, `"${ref}" isn't a field ${description}`);
      } else if (target.type === 'toggle') {
        if (typeof expected !== 'boolean') error(wp, 'must be true or false for a toggle');
      } else if (target.type === 'choice' || target.type === 'multi') {
        const options = new Set((Array.isArray(target.options) ? target.options : []).map((o) => o?.value));
        const list = Array.isArray(expected) ? expected : [expected];
        if (list.length === 0 || !list.every(isString)) error(wp, `must be a string or a list of strings for a ${target.type}`);
        else for (const v of list) if (!options.has(v)) error(wp, `"${v}" isn't one of ${ref}'s options`);
      } else {
        error(wp, `"${ref}" must be a toggle, a choice or a multi`);
      }
    }
  };
  const checkShared = (field, at) => {
    if (field.shared === undefined) return;
    if (!isString(field.shared) || field.shared === '' || length(field.shared) > 64) return error(`${at}.shared`, 'must be a string of 1 to 64 characters');
    const setting = sharedSetting(field.shared);
    if (!setting) return warn(`${at}.shared`, `"${field.shared}" isn't a setting Exia shares, so this is a plain field`);
    if (field.type !== setting.type) return error(`${at}.shared`, `"${field.shared}" needs a ${setting.type} field`);
    if (sharedSeen.has(field.shared)) error(`${at}.shared`, `"${field.shared}" is already asked by ${sharedSeen.get(field.shared)}`);
    else sharedSeen.set(field.shared, at);
    const options = Array.isArray(field.options) ? field.options.filter(isObject) : [];
    if (field.shared === 'debrid.service') {
      options.forEach((option, i) => {
        const value = option.shared ?? option.value;
        if (!DEBRID_SERVICES.includes(value)) {
          error(`${at}.options[${i}]`, `stands for "${value}", which isn't one of ${DEBRID_SERVICES.join(', ')}; set "shared" to the service it is${suggest(value, DEBRID_SERVICES)}`);
        }
      });
    } else if (field.shared === 'languages') {
      options.forEach((option, i) => {
        const value = option.shared ?? option.value;
        if (!isString(value) || !LANGUAGE_PATTERN.test(value)) warn(`${at}.options[${i}]`, `stands for "${value}"; set "shared" to its ISO 639-1 code, like "ja"`);
      });
    }
  };
  const checkFields = (fields, path, scope) => {
    // scope: Map of ids visible to this list, in declaration order (package fields first).
    if (fields === undefined) return;
    if (!Array.isArray(fields)) return error(path, 'must be an array');
    if (fields.length > 20) error(path, 'can have at most 20 fields');
    fields.forEach((field, index) => {
      const at = `${path}[${index}]`;
      if (!isObject(field)) return error(at, 'must be an object');
      if (!FIELD_TYPES.includes(field.type)) {
        return error(`${at}.type`, `must be one of ${FIELD_TYPES.join(', ')}${suggest(field.type, FIELD_TYPES)}`);
      }
      unknown(field, FIELD_KEYS[field.type], at);
      text(field.title, `${at}.title`, 40, true);

      if (field.type === 'link') {
        if (field.id !== undefined) error(`${at}.id`, 'a link has no id');
      } else if (field.id === undefined) {
        error(`${at}.id`, 'is required');
      } else if (!isString(field.id) || !FIELD_ID_PATTERN.test(field.id)) {
        error(`${at}.id`, 'must be 1 to 32 characters: a letter, then letters, digits or _');
      } else if (field.id === 'callback') {
        error(`${at}.id`, '"callback" is reserved');
      } else if (declared.has(field.id)) {
        error(`${at}.id`, `"${field.id}" is already used by another field`);
      }

      if (field.required !== undefined && typeof field.required !== 'boolean') error(`${at}.required`, 'must be true or false');

      switch (field.type) {
        case 'text':
          if (field.default !== undefined && !isString(field.default)) error(`${at}.default`, 'must be a string');
          if (field.format !== undefined && !['url', 'email', 'number'].includes(field.format)) {
            error(`${at}.format`, `must be url, email or number${suggest(field.format, ['url', 'email', 'number'])}`);
          }
          break;
        case 'toggle':
          if (field.default !== undefined && typeof field.default !== 'boolean') error(`${at}.default`, 'must be true or false');
          break;
        case 'choice': {
          const values = checkOptions(field, at, 50);
          if (values && field.default !== undefined && !values.has(field.default)) error(`${at}.default`, 'must be one of the option values');
          break;
        }
        case 'multi': {
          v2(at, 'a multi field');
          const values = checkOptions(field, at, 100);
          if (field.default !== undefined) {
            if (!Array.isArray(field.default) || !field.default.every(isString)) error(`${at}.default`, 'must be a list of option values');
            else if (values) {
              const seen = new Set();
              for (const v of field.default) {
                if (!values.has(v)) error(`${at}.default`, `"${v}" isn't one of the option values`);
                else if (seen.has(v)) error(`${at}.default`, `"${v}" is listed twice`);
                seen.add(v);
              }
            }
          }
          if (field.separator !== undefined && (!isString(field.separator) || field.separator === '' || length(field.separator) > 8 || templates(field.separator).length > 0)) {
            error(`${at}.separator`, 'must be 1 to 8 characters without templates');
          }
          break;
        }
        case 'login': {
          if (field.url === undefined) error(`${at}.url`, 'is required');
          else if (!isString(field.url) || !parseURL(field.url.replaceAll('{{callback}}', 'x'), { https: true })) {
            error(`${at}.url`, 'must be an https URL');
          } else {
            if (!field.url.includes('{{callback}}')) error(`${at}.url`, 'must contain {{callback}}');
            for (const name of templates(field.url)) {
              if (name !== 'callback') error(`${at}.url`, `only {{callback}} is allowed here, not {{${name}}}`);
            }
          }
          if (field.param !== undefined && (!isString(field.param) || !PARAM_PATTERN.test(field.param))) {
            error(`${at}.param`, 'must be 1 to 64 of A-Z a-z 0-9 _ . -');
          }
          break;
        }
        case 'link':
          if (field.url === undefined) error(`${at}.url`, 'is required');
          else if (!isString(field.url) || !parseURL(field.url)) error(`${at}.url`, 'must be an http or https URL');
          else if (!parseURL(field.url, { https: true })) warn(`${at}.url`, 'should use https');
          break;
        default:
          break;
      }

      if (field.when !== undefined) checkCondition(field.when, `${at}.when`, scope, 'declared earlier in this scope');
      checkShared(field, at);

      if (field.type !== 'link' && isString(field.id) && FIELD_ID_PATTERN.test(field.id) && field.id !== 'callback' && !declared.has(field.id)) {
        declared.set(field.id, field);
        scope.set(field.id, field);
      }
    });
  };

  const packageScope = new Map();
  checkFields(pkg.fields, 'fields', packageScope);

  // Template references
  const checkTemplates = (value, path, scope) => {
    for (const name of templates(value)) {
      if (name === 'callback') error(path, '{{callback}} is only allowed in a login url');
      else if (!scope.has(name)) error(path, `{{${name}}} doesn't name a field this item can use`);
    }
  };
  const checkURL = (value, path, scope) => {
    if (value === undefined) return error(path, 'is required');
    if (!isString(value) || value === '') return error(path, 'must be a URL');
    checkTemplates(value, path, scope);
    const whole = value.match(WHOLE_TEMPLATE);
    if (whole) {
      const target = scope.get(whole[1]);
      if (target && !(target.type === 'text' && target.format === 'url')) {
        error(path, `a url that is only {{${whole[1]}}} needs a text field with "format": "url"`);
      }
      return;
    }
    const sample = value.replace(TEMPLATE, 'x');
    if (!parseURL(sample)) error(path, 'must be an http or https URL');
    else if (!parseURL(sample, { https: true })) warn(path, 'should use https');
  };
  // probe: a URL that answers now, checked while url still waits for the person's answers.
  const checkProbe = (item, at) => {
    if (item.probe !== undefined) {
      if (!isString(item.probe) || !parseURL(item.probe, { https: true })) error(`${at}.probe`, 'must be an https URL');
      else if (templates(item.probe).length > 0) error(`${at}.probe`, "can't use {{templates}}: it's checked before anything is filled in");
      else if (item.type === 'addon' && !item.probe.endsWith('/manifest.json')) error(`${at}.probe`, 'must end in /manifest.json (add "/manifest.json" to the end)');
    } else if (isString(item.url) && templates(item.url).length > 0 && !WHOLE_TEMPLATE.test(item.url)) {
      const example = item.type === 'addon' ? `"${(item.url.match(/^https:\/\/[^/{}]+/) ?? ['https://addon.example.com'])[0]}/manifest.json"` : 'the repository\'s plain URL';
      warn(`${at}.url`, `has {{templates}}, so Exia can't show whether it's reachable until they're filled in; add "probe": ${example}`);
    }
  };

  // Items
  if (pkg.items === undefined) error('items', 'is required');
  else if (!Array.isArray(pkg.items)) error('items', 'must be an array');
  else {
    if (pkg.items.length < 1 || pkg.items.length > 50) error('items', 'must have 1 to 50 items');
    pkg.items.forEach((item, index) => {
      const at = `items[${index}]`;
      if (!isObject(item)) return error(at, 'must be an object');
      if (!ITEM_TYPES.includes(item.type)) return error(`${at}.type`, `must be one of ${ITEM_TYPES.join(', ')}${suggest(item.type, ITEM_TYPES)}`);
      unknown(item, [...ITEM_KEYS.common, ...ITEM_KEYS[item.type]], at);
      text(item.title, `${at}.title`, 40, true);
      text(item.description, `${at}.description`, 80, false);
      iconURL(item.icon, `${at}.icon`);
      if (item.required !== undefined && typeof item.required !== 'boolean') error(`${at}.required`, 'must be true or false');

      const scope = new Map(packageScope);
      checkFields(item.fields, `${at}.fields`, scope);

      switch (item.type) {
        case 'repository':
          checkURL(item.url, `${at}.url`, scope);
          checkProbe(item, at);
          if (item.ids !== undefined) {
            if (!Array.isArray(item.ids) || item.ids.length === 0) error(`${at}.ids`, 'must be a non-empty array of extension ids');
            else {
              const seen = new Set();
              item.ids.forEach((id, i) => {
                if (!isString(id) || id === '') error(`${at}.ids[${i}]`, 'must be a non-empty string');
                else if (seen.has(id)) error(`${at}.ids[${i}]`, `"${id}" is listed twice`);
                else seen.add(id);
              });
            }
          }
          break;
        case 'addon': {
          checkURL(item.url, `${at}.url`, scope);
          checkProbe(item, at);
          const literal = isString(item.url) && templates(item.url).length === 0;
          if (isString(item.url) && (literal || item.config !== undefined) && !item.url.endsWith('/manifest.json')) {
            const hint = /\/manifest$/.test(item.url) ? ' (add ".json")' : ' (add "/manifest.json" to the end)';
            error(`${at}.url`, (item.config !== undefined ? 'must end in /manifest.json when config is set' : 'must end in /manifest.json') + hint);
          }
          const encoding = item.encoding ?? 'sdk';
          if (item.encoding !== undefined) {
            if (!ENCODINGS.includes(item.encoding)) error(`${at}.encoding`, `must be one of ${ENCODINGS.join(', ')}${suggest(item.encoding, ENCODINGS)}`);
            else if (item.encoding !== 'sdk') v2(`${at}.encoding`, `"encoding": "${item.encoding}"`);
            if (item.config === undefined) error(`${at}.encoding`, 'only applies with config');
          }
          if (encoding === 'post') {
            if (!isObject(item.post)) error(`${at}.post`, 'is required with "encoding": "post": { "url": "https://…", "field": "…" }');
            else {
              unknown(item.post, ['url', 'field'], `${at}.post`);
              if (!isString(item.post.url) || !parseURL(item.post.url, { https: true }) || templates(item.post.url).length > 0) error(`${at}.post.url`, 'must be an https URL without templates');
              if (!isString(item.post.field) || !CONFIG_KEY_PATTERN.test(item.post.field)) error(`${at}.post.field`, 'must be 1 to 64 of A-Z a-z 0-9 _ . -');
            }
          } else if (item.post !== undefined) {
            error(`${at}.post`, 'only goes with "encoding": "post"');
          }
          if (item.config !== undefined) {
            if (!isObject(item.config)) error(`${at}.config`, 'must be an object');
            else {
              const flat = encoding === 'pipe';
              const checkValue = (value, cp, depth) => {
                if (isString(value)) return checkTemplates(value, cp, scope);
                if (typeof value === 'boolean' || Number.isInteger(value)) return undefined;
                if (Array.isArray(value)) {
                  v2(cp, 'a list in config');
                  return value.forEach((entry, i) => {
                    if (flat && (isObject(entry) || Array.isArray(entry))) error(`${cp}[${i}]`, 'pipe encoding takes lists of strings, booleans and integers only');
                    else checkValue(entry, `${cp}[${i}]`, depth + 1);
                  });
                }
                if (isObject(value)) {
                  if (depth >= MAX_CONFIG_DEPTH) return error(cp, `config can nest at most ${MAX_CONFIG_DEPTH} levels`);
                  if (Object.hasOwn(value, '$when')) {
                    v2(cp, '$when');
                    for (const key of Object.keys(value)) if (key !== '$when' && key !== '$value') error(`${cp}.${key}`, 'a $when entry has only $when and $value');
                    if (!Object.hasOwn(value, '$value')) error(cp, 'needs $value next to $when');
                    checkCondition(value.$when, `${cp}.$when`, scope, 'this item can use');
                    if (Object.hasOwn(value, '$value')) checkValue(value.$value, `${cp}.$value`, depth + 1);
                    return undefined;
                  }
                  if (flat) return error(cp, 'pipe encoding takes strings, booleans, integers and lists only');
                  v2(cp, 'nested config');
                  for (const [key, entry] of Object.entries(value)) {
                    if (!CONFIG_KEY_PATTERN.test(key)) error(`${cp}.${key}`, 'key must be 1 to 64 of A-Z a-z 0-9 _ . -');
                    checkValue(entry, `${cp}.${key}`, depth + 1);
                  }
                  return undefined;
                }
                return error(cp, 'must be a string, boolean, integer, list or object');
              };
              for (const [key, value] of Object.entries(item.config)) {
                const cp = `${at}.config.${key}`;
                if (!CONFIG_KEY_PATTERN.test(key)) error(cp, 'key must be 1 to 64 of A-Z a-z 0-9 _ . -');
                checkValue(value, cp, 1);
              }
            }
          }
          break;
        }
        case 'metadata': {
          if (!PROVIDERS.includes(item.provider)) {
            error(`${at}.provider`, `must be one of ${PROVIDERS.join(', ')}${suggest(item.provider, PROVIDERS)}`);
            break;
          }
          if (item.key !== undefined) {
            if (!KEY_PROVIDERS.includes(item.provider)) error(`${at}.key`, `${item.provider} takes no key`);
            else if (!isString(item.key) || item.key === '') error(`${at}.key`, 'must be a non-empty string');
            else {
              checkTemplates(item.key, `${at}.key`, scope);
              if (templates(item.key).length === 0) warn(`${at}.key`, 'is written into the package; keys belong to the person, so take it from a field');
            }
          }
          if (item.first !== undefined) {
            if (typeof item.first !== 'boolean') error(`${at}.first`, 'must be true or false');
            else if (!LIST_PROVIDERS.includes(item.provider)) error(`${at}.first`, `${item.provider} has no lists to put first`);
          }
          if (item.key === undefined && item.first !== true) error(at, 'a metadata item needs key or first');
          break;
        }
        default:
          break;
      }
    });
  }

  if (pkg.exia === 1) {
    for (const { path, what } of needsV2) error(path, `${what} needs "exia": 2`);
  }

  return { valid: errors.length === 0, errors, warnings };
}

// MARK: Rendering

/** Percent-encodes like JavaScript's encodeURIComponent (also the spec's rule for Swift and other clients). */
export function encode(value) {
  return encodeURIComponent(String(value));
}

/** JSON with keys sorted at every level, no whitespace and "/" left unescaped (JSON.stringify never escapes it). */
export function canonicalJSON(value) {
  const sort = (v) => {
    if (Array.isArray(v)) return v.map(sort);
    if (!isObject(v)) return v;
    const sorted = {};
    for (const key of Object.keys(v).sort()) sorted[key] = sort(v[key]);
    return sorted;
  };
  return JSON.stringify(sort(value));
}

/** Standard base64 with padding of a string's UTF-8 bytes. */
export function base64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function allFields(pkg) {
  const list = (pkg.fields ?? []).map((field) => ({ field, item: null }));
  (pkg.items ?? []).forEach((item, index) => {
    for (const field of item.fields ?? []) list.push({ field, item: index });
  });
  return list.filter(({ field }) => field.type !== 'link');
}

function defaultValue(field) {
  switch (field.type) {
    case 'toggle': return field.default ?? false;
    case 'choice': return field.default ?? field.options?.[0]?.value ?? '';
    case 'multi': return Array.isArray(field.default) ? [...field.default] : [];
    case 'text': return field.default ?? '';
    default: return '';
  }
}

function emptyValue(field) {
  if (field.type === 'toggle') return false;
  if (field.type === 'multi') return [];
  return '';
}

function isEmpty(value) {
  return value === '' || value === undefined || value === null || (Array.isArray(value) && value.length === 0);
}

/** Whether every field named in `when` has one of the expected values (a multi: any of them is on). */
export function matches(when, values) {
  return Object.entries(when).every(([ref, expected]) => {
    const value = values[ref];
    const list = Array.isArray(expected) ? expected : [expected];
    if (Array.isArray(value)) return list.some((v) => value.includes(v));
    return Array.isArray(expected) ? expected.includes(value) : value === expected;
  });
}

const OMIT = Symbol('omit');

/**
 * Works out what an install would do with the given answers.
 * options.values: { fieldId: value }; options.enabled: { itemIndex: boolean } (items default to on).
 * Returns { fields: [{ id, item, visible, value }], missing: [{ id, item }], items: [...] }.
 * Each item: { index, type, title, enabled, url?, ids?, provider?, key?, first?, probe?, skipped?, post? }.
 * An addon with "encoding": "post" has url null and post: { url, field, body, install }: POST body to url,
 * read the string at field, and put it in place of {result} in install (finish() does this).
 */
export function render(pkg, { values = {}, enabled = {} } = {}) {
  const itemOn = (index) => pkg.items[index].required === true || enabled[index] !== false;
  const effective = {};
  const byId = {};
  const fields = [];
  for (const { field, item } of allFields(pkg)) {
    byId[field.id] = field;
    let given = Object.hasOwn(values, field.id) ? values[field.id] : defaultValue(field);
    if (field.type === 'multi') {
      const chosen = Array.isArray(given) ? given : [];
      given = (field.options ?? []).map((o) => o?.value).filter((v) => chosen.includes(v));
    }
    const shown = (item === null || itemOn(item)) && (!field.when || matches(field.when, effective));
    const value = shown ? given : emptyValue(field);
    effective[field.id] = value;
    fields.push({ id: field.id, item, visible: shown, value });
  }

  const missing = [];
  for (const entry of fields) {
    if (!entry.visible || !byId[entry.id].required) continue;
    if (isEmpty(entry.value)) missing.push({ id: entry.id, item: entry.item });
  }
  // Package fields only count when at least one item is on.
  const anyOn = pkg.items.some((_, i) => itemOn(i));
  const relevantMissing = anyOn ? missing : missing.filter((m) => m.item !== null);

  const separator = (name) => byId[name]?.separator ?? ',';
  const asText = (name, encodeEach = (v) => v) => {
    const value = effective[name];
    if (Array.isArray(value)) return value.map((v) => encodeEach(String(v))).join(separator(name));
    return encodeEach(typeof value === 'boolean' ? String(value) : String(value ?? ''));
  };
  // A url that is one template alone is the person's own link, inserted as typed.
  const inURL = (template) => (WHOLE_TEMPLATE.test(template)
    ? asText(template.match(WHOLE_TEMPLATE)[1])
    : template.replace(TEMPLATE, (_, name) => asText(name, encode)));
  const raw = (template) => template.replace(TEMPLATE, (_, name) => asText(name));
  const filled = (template) => templates(template).every((name) => asText(name) !== '');

  const renderValue = (value, joinLists) => {
    if (isString(value)) {
      const whole = value.match(WHOLE_TEMPLATE);
      if (!whole) {
        const text = raw(value);
        return text === '' ? OMIT : text;
      }
      const result = effective[whole[1]];
      if (Array.isArray(result) && joinLists) return result.length === 0 ? OMIT : result.join(separator(whole[1]));
      return isEmpty(result) ? OMIT : (Array.isArray(result) ? [...result] : result);
    }
    if (Array.isArray(value)) {
      const list = value.map((entry) => renderValue(entry, false)).filter((entry) => entry !== OMIT);
      if (list.length === 0) return OMIT;
      return joinLists ? list.join(',') : list;
    }
    if (isObject(value)) {
      if (Object.hasOwn(value, '$when')) {
        return isObject(value.$when) && matches(value.$when, effective) ? renderValue(value.$value, joinLists) : OMIT;
      }
      const object = {};
      for (const [key, entry] of Object.entries(value)) {
        const result = renderValue(entry, false);
        if (result !== OMIT) object[key] = result;
      }
      return Object.keys(object).length === 0 ? OMIT : object;
    }
    return value;
  };

  const items = pkg.items.map((item, index) => {
    const base = { index, type: item.type, title: item.title, enabled: itemOn(index) };
    if (item.type === 'repository') {
      const url = inURL(item.url);
      return { ...base, url, ids: item.ids ?? [], probe: filled(item.url) ? url : (item.probe ?? null) };
    }
    if (item.type === 'addon') {
      let url = inURL(item.url);
      const probe = filled(item.url) ? url : (item.probe ?? null);
      if (item.config) {
        const encoding = item.encoding ?? 'sdk';
        const config = {};
        for (const [key, value] of Object.entries(item.config)) {
          const result = renderValue(value, encoding === 'pipe');
          if (result !== OMIT) config[key] = result;
        }
        if (Object.keys(config).length > 0) {
          const root = url.slice(0, -'/manifest.json'.length);
          if (encoding === 'pipe') {
            const part = Object.entries(config)
              .map(([key, value]) => `${key}=${encode(String(value)).replaceAll('%2C', ',')}`)
              .join('|');
            url = `${root}/${part}/manifest.json`;
          } else if (encoding === 'base64') {
            url = `${root}/${base64(JSON.stringify(config))}/manifest.json`;
          } else if (encoding === 'post') {
            return { ...base, url: null, probe, post: { url: item.post?.url, field: item.post?.field, body: JSON.stringify(config), install: `${root}/{result}/manifest.json` } };
          } else {
            url = `${root}/${encode(canonicalJSON(config))}/manifest.json`;
          }
        }
      }
      return { ...base, url, probe };
    }
    // metadata
    const key = item.key === undefined ? '' : raw(item.key);
    const result = { ...base, provider: item.provider, first: item.first === true };
    if (key !== '') result.key = key;
    if (key === '' && !result.first) result.skipped = true;
    return result;
  });

  return { fields, missing: relevantMissing, items };
}

/** The installed URL of a rendered item: posts the config for "encoding": "post", otherwise returns url as it is. */
export async function finish(item, fetchImpl = globalThis.fetch) {
  if (!item.post) return item.url;
  const response = await fetchImpl(item.post.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: item.post.body });
  if (!response.ok) throw new Error(`${item.post.url} answered ${response.status}`);
  const reply = await response.json();
  const value = reply?.[item.post.field];
  if (!isString(value) || value === '') throw new Error(`${item.post.url} gave no ${item.post.field}`);
  return item.post.install.replace('{result}', value);
}

/** The URLs to check for each item's reachable status (null: nothing to check yet). */
export function probes(pkg, options) {
  return render(pkg, options).items.map((item) => {
    if (item.type === 'metadata') return null;
    if (!item.probe) return null;
    if (item.type === 'addon') return [item.probe];
    const url = item.probe.replace(/\/+$/, '');
    if (/(\.json|\/index\.pb)$/i.test(url)) return [url];
    return [`${url}/index.min.json`, `${url}/versioning.json`];
  });
}

/** The two install links for a hosted exia.json: the app link and the web page that opens it. */
export function installLink(packageURL) {
  const encoded = encode(packageURL);
  return { app: `projectexia://add?url=${encoded}`, web: `${INSTALL_PAGE}?url=${encoded}` };
}
