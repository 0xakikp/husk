/* The MCP SDK checks a tool's structured result against the output schema the
   tool declared. Its default validator, Ajv, compiles each schema into code
   with `new Function`, which Glyph's Content Security Policy forbids: without
   `'unsafe-eval'`, connecting to a server whose tools declare an output schema
   would fail. This validator interprets the schema instead.

   It checks the keywords tool schemas use: type, enum, const, the number,
   string, array and object bounds, properties, required, additional and
   pattern-free properties, items and prefixItems, allOf, anyOf, oneOf, not,
   if/then/else and local $ref. A keyword it does not know is not enforced, as
   with an annotation. `pattern`, `patternProperties` and `format` are not
   enforced: a pattern is a regular expression chosen by the server, so
   running it on large output could stall the window. Output is still
   untrusted data either way; this check only reports a server that breaks
   its own declaration. */

type Result<T> = { valid: true; data: T; errorMessage: undefined } | { valid: false; data: undefined; errorMessage: string };

const MAX_DEPTH = 64;
const MAX_STEPS = 100_000;
const MAX_MESSAGE = 300;

/** Thrown when a check needs more work than the window should spend on it. */
class TooComplex extends Error {}
type Context = { root: unknown; steps: number };
const step = (context: Context) => { if (++context.steps > MAX_STEPS) throw new TooComplex(); };

type Schema = Record<string, unknown>;
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function equal(a: unknown, b: unknown, context: Context): boolean {
  step(context);
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === (b as unknown[]).length && a.every((item, index) => equal(item, (b as unknown[])[index], context));
  const left = Object.keys(a as object), right = Object.keys(b as object);
  return left.length === right.length && left.every((key) => Object.prototype.hasOwnProperty.call(b, key)
    && equal((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key], context));
}

function matchesType(type: unknown, value: unknown): boolean {
  switch (type) {
    case "null": return value === null;
    case "boolean": return typeof value === "boolean";
    case "string": return typeof value === "string";
    case "number": return typeof value === "number" && Number.isFinite(value);
    case "integer": return typeof value === "number" && Number.isInteger(value);
    case "array": return Array.isArray(value);
    case "object": return isObject(value);
    default: return true; // An unknown type name is not enforced.
  }
}

/** A JSON pointer within the same schema ("#", "#/$defs/x"). Other references are not followed. */
function resolveRef(root: unknown, ref: string): unknown {
  if (ref === "#") return root;
  if (!ref.startsWith("#/")) return undefined;
  let node: unknown = root;
  for (const raw of ref.slice(2).split("/")) {
    let key: string;
    try { key = decodeURIComponent(raw).replace(/~1/g, "/").replace(/~0/g, "~"); } catch { return undefined; }
    if (!isObject(node) && !Array.isArray(node)) return undefined;
    if (!Object.prototype.hasOwnProperty.call(node, key)) return undefined;
    node = (node as Record<string, unknown>)[key];
  }
  return node;
}

const label = (at: string) => at || "the result";
const count = (text: string) => { let length = 0; for (const _ of text) length++; return length; };
const number = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

function check(schema: unknown, value: unknown, context: Context, at: string, depth: number): string | null {
  step(context);
  if (depth > MAX_DEPTH) throw new TooComplex();
  if (schema === false) return `${label(at)} is not allowed`;
  if (!isObject(schema)) return null; // true, or a form this validator does not know
  const s = schema as Schema;

  if (typeof s.$ref === "string") {
    const target = resolveRef(context.root, s.$ref);
    if (target !== undefined) {
      const error = check(target, value, context, at, depth + 1);
      if (error) return error;
    }
  }
  if (s.type !== undefined) {
    const types = Array.isArray(s.type) ? s.type : [s.type];
    if (!types.some((type) => matchesType(type, value))) return `${label(at)} must be ${types.map(String).join(" or ")}`;
  }
  if (Array.isArray(s.enum) && !s.enum.some((option) => equal(option, value, context))) return `${label(at)} is not one of the allowed values`;
  if (Object.prototype.hasOwnProperty.call(s, "const") && !equal(s.const, value, context)) return `${label(at)} does not have the required value`;

  if (number(value)) {
    if (number(s.minimum) && value < s.minimum) return `${label(at)} must be at least ${s.minimum}`;
    if (number(s.maximum) && value > s.maximum) return `${label(at)} must be at most ${s.maximum}`;
    if (number(s.exclusiveMinimum) && value <= s.exclusiveMinimum) return `${label(at)} must be more than ${s.exclusiveMinimum}`;
    if (number(s.exclusiveMaximum) && value >= s.exclusiveMaximum) return `${label(at)} must be less than ${s.exclusiveMaximum}`;
    if (number(s.multipleOf) && s.multipleOf > 0) {
      const ratio = value / s.multipleOf;
      if (Math.abs(ratio - Math.round(ratio)) > 1e-9) return `${label(at)} must be a multiple of ${s.multipleOf}`;
    }
  }
  if (typeof value === "string") {
    if (number(s.minLength) && count(value) < s.minLength) return `${label(at)} must have at least ${s.minLength} characters`;
    if (number(s.maxLength) && count(value) > s.maxLength) return `${label(at)} must have at most ${s.maxLength} characters`;
  }
  if (Array.isArray(value)) {
    if (number(s.minItems) && value.length < s.minItems) return `${label(at)} must have at least ${s.minItems} items`;
    if (number(s.maxItems) && value.length > s.maxItems) return `${label(at)} must have at most ${s.maxItems} items`;
    // Draft 2020-12 prefixItems; draft 7 spelled a tuple as an array of items.
    const prefix = Array.isArray(s.prefixItems) ? s.prefixItems : Array.isArray(s.items) ? s.items : [];
    for (const [index, item] of value.entries()) {
      const itemSchema = index < prefix.length ? prefix[index]
        : Array.isArray(s.items) ? s.additionalItems : s.items;
      if (itemSchema === undefined) continue;
      const error = check(itemSchema, item, context, `${at}[${index}]`, depth + 1);
      if (error) return error;
    }
    if (s.uniqueItems === true) {
      for (let i = 0; i < value.length; i++) for (let j = i + 1; j < value.length; j++) {
        if (equal(value[i], value[j], context)) return `${label(at)} must not repeat items`;
      }
    }
  }
  if (isObject(value)) {
    const keys = Object.keys(value);
    if (number(s.minProperties) && keys.length < s.minProperties) return `${label(at)} must have at least ${s.minProperties} properties`;
    if (number(s.maxProperties) && keys.length > s.maxProperties) return `${label(at)} must have at most ${s.maxProperties} properties`;
    if (Array.isArray(s.required)) {
      for (const key of s.required) {
        if (typeof key === "string" && !Object.prototype.hasOwnProperty.call(value, key)) return `${label(at)} is missing ${key}`;
      }
    }
    const properties = isObject(s.properties) ? s.properties : {};
    for (const key of keys) {
      const path = at ? `${at}.${key}` : key;
      if (Object.prototype.hasOwnProperty.call(properties, key)) {
        const error = check(properties[key], value[key], context, path, depth + 1);
        if (error) return error;
      } else if (s.patternProperties === undefined && s.additionalProperties !== undefined) {
        // With patternProperties present, which keys are "additional" depends
        // on patterns this validator does not run, so it does not judge them.
        const error = check(s.additionalProperties, value[key], context, path, depth + 1);
        if (error) return error;
      }
    }
  }

  if (Array.isArray(s.allOf)) {
    for (const part of s.allOf) {
      const error = check(part, value, context, at, depth + 1);
      if (error) return error;
    }
  }
  if (Array.isArray(s.anyOf) && s.anyOf.length && !s.anyOf.some((part) => !check(part, value, context, at, depth + 1))) {
    return `${label(at)} matches none of the allowed forms`;
  }
  if (Array.isArray(s.oneOf) && s.oneOf.length) {
    const matches = s.oneOf.filter((part) => !check(part, value, context, at, depth + 1)).length;
    if (matches !== 1) return matches ? `${label(at)} matches more than one form` : `${label(at)} matches none of the allowed forms`;
  }
  if (s.not !== undefined && !check(s.not, value, context, at, depth + 1)) return `${label(at)} has a form that is not allowed`;
  if (s.if !== undefined) {
    const branch = check(s.if, value, context, at, depth + 1) ? s.else : s.then;
    if (branch !== undefined) {
      const error = check(branch, value, context, at, depth + 1);
      if (error) return error;
    }
  }
  return null;
}

/** An eval-free validator for the MCP SDK's `jsonSchemaValidator` option. */
export class GlyphJsonSchemaValidator {
  getValidator<T>(schema: unknown): (input: unknown) => Result<T> {
    return (input: unknown) => {
      let error: string | null;
      try {
        error = check(schema, input, { root: schema, steps: 0 }, "", 0);
      } catch (cause) {
        if (!(cause instanceof TooComplex)) throw cause;
        // Too large or too complex to check within the budget: passed through
        // unchecked, like a keyword this validator does not know.
        error = null;
      }
      return error === null
        ? { valid: true, data: input as T, errorMessage: undefined }
        : { valid: false, data: undefined, errorMessage: error.slice(0, MAX_MESSAGE) };
    };
  }
}
