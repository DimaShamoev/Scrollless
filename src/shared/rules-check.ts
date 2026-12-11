import type { Rule } from './types.ts';

const ID = /^[a-z0-9-]+$/;
const DOMAIN = /^([a-z0-9-]+\.)+[a-z]{2,}$/;
const TYPES = ['block', 'blur', 'cover'] as const;
/** The optional fields each rule type takes. */
const FIELDS = { block: ['when'], blur: ['selectors', 'clickable', 'media'], cover: ['items'] } as const;
const ALL_FIELDS = ['selectors', 'clickable', 'media', 'items', 'when'] as const;

/** Problems with the rule list, as readable messages; empty when it is fine. */
export function validateRules(rules: readonly Rule[]): string[] {
  const errors: string[] = [];
  const firstById = new Map<string, Rule>();

  rules.forEach((rule, index) => {
    const at = `rule ${index} (${rule.id})`;
    if (!ID.test(rule.id)) errors.push(`${at}: id must use lowercase letters, digits and dashes`);
    if (!rule.name?.trim()) errors.push(`${at}: name is empty`);
    if (!TYPES.includes(rule.type)) errors.push(`${at}: type must be one of ${TYPES.join(', ')}`);

    if (!rule.domains?.length) errors.push(`${at}: no domains`);
    for (const domain of rule.domains ?? []) {
      if (!DOMAIN.test(domain)) errors.push(`${at}: "${domain}" is not a bare domain like example.com`);
    }

    if (!rule.paths?.length) errors.push(`${at}: no paths`);
    for (const path of rule.paths ?? []) {
      if (!path.startsWith('/') || /[?#\s]|\*\*/.test(path)) {
        errors.push(`${at}: bad path "${path}" (start with /, no query, hash, spaces or **)`);
      }
    }

    const allowed: readonly string[] = FIELDS[rule.type] ?? [];
    for (const key of ALL_FIELDS) {
      if (rule[key] !== undefined && !allowed.includes(key)) errors.push(`${at}: "${key}" does not apply to ${rule.type} rules`);
    }
    if (rule.type === 'blur' && !rule.selectors?.length && !rule.media) errors.push(`${at}: blur rules need selectors`);
    if (rule.type === 'cover' && !rule.items) errors.push(`${at}: cover rules need items`);

    const first = firstById.get(rule.id);
    if (!first) firstById.set(rule.id, rule);
    else if (first.name !== rule.name || !!first.optional !== !!rule.optional) {
      errors.push(`${at}: rules sharing id "${rule.id}" must have the same name and optional flag`);
    }
  });
  return errors;
}
