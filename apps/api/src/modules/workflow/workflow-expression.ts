export type StructuredCondition =
  | { all: StructuredCondition[] }
  | { any: StructuredCondition[] }
  | { not: StructuredCondition }
  | {
      field: string;
      op: 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'in' | 'contains' | 'exists';
      value?: unknown;
    };

export type ConditionInput = string | StructuredCondition | null | undefined;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const FIELD_PATH_REGEX = /^[a-zA-Z_][a-zA-Z0-9_]*(\.[a-zA-Z_][a-zA-Z0-9_]*)*$/;
const FORBIDDEN_SNIPPETS = [
  ';',
  '=>',
  'eval',
  'Function',
  'require',
  'import',
  'process',
  'global',
  'window',
  'this',
  '__proto__',
  'constructor',
  'prototype',
];

function validateFieldPath(path: string): void {
  if (!FIELD_PATH_REGEX.test(path)) {
    throw new Error(`Invalid field path: "${path}"`);
  }
  for (const part of path.split('.')) {
    if (FORBIDDEN_KEYS.has(part)) {
      throw new Error(`Forbidden field path segment: "${part}"`);
    }
  }
}

function getFieldValue(context: Record<string, unknown>, path: string): unknown {
  validateFieldPath(path);
  const parts = path.split('.');
  let cur: unknown = context;
  for (const part of parts) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    if (!Object.prototype.hasOwnProperty.call(cur, part)) return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

type Token =
  | { type: 'NUMBER'; value: number }
  | { type: 'STRING'; value: string }
  | { type: 'BOOL'; value: boolean }
  | { type: 'NULL'; value: null }
  | { type: 'IDENT'; value: string }
  | { type: 'OP'; value: string }
  | { type: 'LPAREN' }
  | { type: 'RPAREN' }
  | { type: 'LBRACKET' }
  | { type: 'RBRACKET' }
  | { type: 'COMMA' };

function tokenize(expr: string): Token[] {
  for (const snippet of FORBIDDEN_SNIPPETS) {
    if (snippet === ';' || snippet === '=>') {
      if (expr.includes(snippet)) throw new Error(`Forbidden syntax "${snippet}" in expression`);
    } else if (new RegExp(`\\b${snippet}\\b`).test(expr)) {
      throw new Error(`Forbidden identifier "${snippet}" in expression`);
    }
  }

  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'LPAREN' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'RPAREN' });
      i++;
      continue;
    }
    if (ch === '[') {
      tokens.push({ type: 'LBRACKET' });
      i++;
      continue;
    }
    if (ch === ']') {
      tokens.push({ type: 'RBRACKET' });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'COMMA' });
      i++;
      continue;
    }
    const two = expr.slice(i, i + 2);
    if (two === '&&' || two === '||' || two === '==' || two === '!=' || two === '>=' || two === '<=') {
      tokens.push({ type: 'OP', value: two });
      i += 2;
      continue;
    }
    if (ch === '>' || ch === '<' || ch === '!') {
      tokens.push({ type: 'OP', value: ch });
      i++;
      continue;
    }
    if (ch === "'" || ch === '"') {
      const quote = ch;
      i++;
      let str = '';
      while (i < expr.length && expr[i] !== quote) {
        if (expr[i] === '\\' && i + 1 < expr.length) {
          i++;
          str += expr[i++];
        } else {
          str += expr[i++];
        }
      }
      if (expr[i] !== quote) throw new Error('Unterminated string literal');
      i++;
      tokens.push({ type: 'STRING', value: str });
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '-' && /[0-9]/.test(expr[i + 1] ?? ''))) {
      let numStr = ch;
      i++;
      while (i < expr.length && /[0-9.]/.test(expr[i])) {
        numStr += expr[i++];
      }
      const n = Number(numStr);
      if (!Number.isFinite(n)) throw new Error(`Invalid number "${numStr}"`);
      tokens.push({ type: 'NUMBER', value: n });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let ident = '';
      while (i < expr.length && /[a-zA-Z0-9_.]/.test(expr[i])) {
        ident += expr[i++];
      }
      if (ident === 'true') tokens.push({ type: 'BOOL', value: true });
      else if (ident === 'false') tokens.push({ type: 'BOOL', value: false });
      else if (ident === 'null') tokens.push({ type: 'NULL', value: null });
      else if (ident === 'in' || ident === 'contains' || ident === 'AND' || ident === 'OR') {
        tokens.push({ type: 'OP', value: ident === 'AND' ? '&&' : ident === 'OR' ? '||' : ident });
      } else {
        validateFieldPath(ident);
        tokens.push({ type: 'IDENT', value: ident });
      }
      continue;
    }
    throw new Error(`Unexpected character "${ch}" at position ${i}`);
  }
  return tokens;
}

class ExprParser {
  private pos = 0;

  constructor(
    private readonly tokens: Token[],
    private readonly context: Record<string, unknown>,
    private readonly validateOnly: boolean,
  ) {}

  parse(): boolean {
    if (this.tokens.length === 0) {
      throw new Error('Expression cannot be empty');
    }
    const res = this.parseOr();
    if (this.pos < this.tokens.length) {
      throw new Error('Unexpected trailing tokens in expression');
    }
    return Boolean(res);
  }

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private consume(): Token {
    const t = this.tokens[this.pos++];
    if (!t) throw new Error('Unexpected end of expression');
    return t;
  }

  private parseOr(): unknown {
    let left = this.parseAnd();
    while (this.peek()?.type === 'OP' && (this.peek() as { value: string }).value === '||') {
      this.consume();
      const right = this.parseAnd();
      left = Boolean(left) || Boolean(right);
    }
    return left;
  }

  private parseAnd(): unknown {
    let left = this.parseUnary();
    while (this.peek()?.type === 'OP' && (this.peek() as { value: string }).value === '&&') {
      this.consume();
      const right = this.parseUnary();
      left = Boolean(left) && Boolean(right);
    }
    return left;
  }

  private parseUnary(): unknown {
    if (this.peek()?.type === 'OP' && (this.peek() as { value: string }).value === '!') {
      this.consume();
      return !this.parseUnary();
    }
    return this.parseComparison();
  }

  private parseComparison(): unknown {
    const left = this.parsePrimary();
    const tok = this.peek();
    if (tok?.type === 'OP' && ['==', '!=', '>', '>=', '<', '<=', 'in', 'contains'].includes(tok.value)) {
      this.consume();
      const right = this.parsePrimary();
      if (this.validateOnly) return true;
      return compareValues(tok.value, left, right);
    }
    return left;
  }

  private parsePrimary(): unknown {
    const tok = this.peek();
    if (!tok) throw new Error('Unexpected end of expression');

    if (tok.type === 'LPAREN') {
      this.consume();
      const inner = this.parseOr();
      const close = this.consume();
      if (close.type !== 'RPAREN') throw new Error('Expected ")"');
      return inner;
    }

    if (tok.type === 'LBRACKET') {
      this.consume();
      const items: unknown[] = [];
      while (this.peek() && this.peek()!.type !== 'RBRACKET') {
        items.push(this.parsePrimary());
        if (this.peek()?.type === 'COMMA') {
          this.consume();
        } else if (this.peek()?.type !== 'RBRACKET') {
          throw new Error('Expected "," or "]" in array literal');
        }
      }
      if (this.peek()?.type !== 'RBRACKET') throw new Error('Expected "]"');
      this.consume();
      return items;
    }

    this.consume();
    if (tok.type === 'NUMBER' || tok.type === 'STRING' || tok.type === 'BOOL' || tok.type === 'NULL') {
      return tok.value;
    }
    if (tok.type === 'IDENT') {
      if (this.peek()?.type === 'LPAREN') {
        throw new Error(`Function calls are not allowed: "${tok.value}"`);
      }
      return this.validateOnly ? undefined : getFieldValue(this.context, tok.value);
    }
    throw new Error(`Unexpected token in expression`);
  }
}

function compareValues(op: string, left: unknown, right: unknown): boolean {
  switch (op) {
    case '==':
      return left === right;
    case '!=':
      return left !== right;
    case '>':
      return typeof left === 'number' && typeof right === 'number' && left > right;
    case '>=':
      return typeof left === 'number' && typeof right === 'number' && left >= right;
    case '<':
      return typeof left === 'number' && typeof right === 'number' && left < right;
    case '<=':
      return typeof left === 'number' && typeof right === 'number' && left <= right;
    case 'in':
      return Array.isArray(right) && right.includes(left);
    case 'contains':
      if (typeof left === 'string' && typeof right === 'string') return left.includes(right);
      if (Array.isArray(left)) return left.includes(right);
      return false;
    default:
      return false;
  }
}

function validateStructured(cond: StructuredCondition): void {
  if (!cond || typeof cond !== 'object') throw new Error('Invalid condition object');
  if ('all' in cond) {
    if (!Array.isArray(cond.all) || cond.all.length === 0) throw new Error('"all" must be a non-empty array');
    cond.all.forEach(validateStructured);
    return;
  }
  if ('any' in cond) {
    if (!Array.isArray(cond.any) || cond.any.length === 0) throw new Error('"any" must be a non-empty array');
    cond.any.forEach(validateStructured);
    return;
  }
  if ('not' in cond) {
    validateStructured(cond.not);
    return;
  }
  validateFieldPath(cond.field);
  const ops = new Set(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'contains', 'exists']);
  if (!ops.has(cond.op)) throw new Error(`Unsupported operator: "${String(cond.op)}"`);
  if (cond.op === 'in' && !Array.isArray(cond.value)) {
    throw new Error('"in" operator requires an array value');
  }
}

function evaluateStructured(cond: StructuredCondition, context: Record<string, unknown>): boolean {
  if ('all' in cond) return cond.all.every((c) => evaluateStructured(c, context));
  if ('any' in cond) return cond.any.some((c) => evaluateStructured(c, context));
  if ('not' in cond) return !evaluateStructured(cond.not, context);

  const left = getFieldValue(context, cond.field);
  switch (cond.op) {
    case 'exists':
      return left !== undefined && left !== null;
    case 'eq':
      return left === cond.value;
    case 'neq':
      return left !== cond.value;
    case 'gt':
      return typeof left === 'number' && typeof cond.value === 'number' && left > cond.value;
    case 'gte':
      return typeof left === 'number' && typeof cond.value === 'number' && left >= cond.value;
    case 'lt':
      return typeof left === 'number' && typeof cond.value === 'number' && left < cond.value;
    case 'lte':
      return typeof left === 'number' && typeof cond.value === 'number' && left <= cond.value;
    case 'in':
      return Array.isArray(cond.value) && cond.value.includes(left);
    case 'contains':
      if (typeof left === 'string' && typeof cond.value === 'string') return left.includes(cond.value);
      if (Array.isArray(left)) return left.includes(cond.value);
      return false;
    default:
      return false;
  }
}

export function validateConditionExpression(expr: ConditionInput): { valid: boolean; error?: string } {
  if (expr === null || expr === undefined) return { valid: true };
  try {
    if (typeof expr === 'string') {
      const trimmed = expr.trim();
      if (!trimmed) return { valid: true };
      const tokens = tokenize(trimmed);
      new ExprParser(tokens, {}, true).parse();
      return { valid: true };
    }
    if (typeof expr === 'object') {
      validateStructured(expr as StructuredCondition);
      return { valid: true };
    }
    return { valid: false, error: 'Condition must be a string or structured rule object' };
  } catch (err) {
    return { valid: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function evaluateConditionExpression(
  expr: ConditionInput,
  context: Record<string, unknown>,
): boolean {
  if (expr === null || expr === undefined) return true;
  if (typeof expr === 'string') {
    const trimmed = expr.trim();
    if (!trimmed) return true;
    const tokens = tokenize(trimmed);
    return new ExprParser(tokens, context, false).parse();
  }
  validateStructured(expr as StructuredCondition);
  return evaluateStructured(expr as StructuredCondition, context);
}
