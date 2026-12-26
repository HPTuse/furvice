// The keypad calculator used when recording income and expenses.
// An expression is plain text such as "450+1200*2".

const MAX_LENGTH = 32;
const DISPLAY = { '+': ' + ', '-': ' − ', '*': ' × ', '/': ' ÷ ' };

function tokenize(expr) {
  const tokens = [];
  let rest = expr;
  while (rest) {
    // A leading minus belongs to the first number (the result of e.g. 100 - 300)
    const pattern = tokens.length === 0 ? /^-?\d+(\.\d*)?/ : /^\d+(\.\d*)?/;
    const num = rest.match(pattern);
    if (num) {
      tokens.push(num[0]);
      rest = rest.slice(num[0].length);
    } else {
      tokens.push(rest[0]);
      rest = rest.slice(1);
    }
  }
  return tokens;
}

const isOperator = (token) => token !== undefined && /^[+\-*/]$/.test(token);

/** Multiplication and division first. Returns null when there is nothing valid to work out. */
export function evaluate(expr) {
  const tokens = tokenize(expr);
  if (isOperator(tokens[tokens.length - 1])) tokens.pop();
  if (tokens.length === 0) return null;

  const terms = [Number(tokens[0])];
  for (let i = 1; i < tokens.length; i += 2) {
    const op = tokens[i];
    const value = Number(tokens[i + 1]);
    if (op === '*') terms.push(terms.pop() * value);
    else if (op === '/') terms.push(terms.pop() / value);
    else terms.push(op === '-' ? -value : value);
  }
  const total = terms.reduce((a, b) => a + b, 0);
  if (!Number.isFinite(total)) return null;
  return Math.round((total + Math.sign(total) * Number.EPSILON) * 100) / 100;
}

export function hasOperation(expr) {
  return tokenize(expr).some((t, i) => i > 0 && isOperator(t));
}

/** state is { expr, done }, where done means the last key was "=" and a digit starts over. */
export function pressKey(state, key) {
  const { expr, done } = state;

  if (key === '=') {
    const result = evaluate(expr);
    return result === null ? state : { expr: String(result), done: true };
  }
  if (key === 'back') return { expr: done ? '' : expr.slice(0, -1), done: false };

  if (isOperator(key)) {
    if (!expr || expr === '-') return state;
    const tokens = tokenize(expr);
    const base = isOperator(tokens[tokens.length - 1]) || expr.endsWith('.') ? expr.slice(0, -1) : expr;
    return base.length < MAX_LENGTH ? { expr: base + key, done: false } : state;
  }

  const base = done ? '' : expr;
  const tokens = tokenize(base);
  const last = tokens[tokens.length - 1];
  const current = last === undefined || isOperator(last) ? '' : last;
  if (base.length >= MAX_LENGTH) return state;

  if (key === '.') {
    if (current.includes('.')) return state;
    return { expr: base + (current ? '.' : '0.'), done: false };
  }
  if (!/^\d$/.test(key)) return state;
  if (/\.\d\d$/.test(current) || current.replace(/\D/g, '').length >= 9) return state;
  if (current === '0') return { expr: base.slice(0, -1) + key, done: false };
  return { expr: base + key, done: false };
}

export function formatExpression(expr) {
  if (!expr) return '0';
  return tokenize(expr).map((token, i) => {
    if (i > 0 && isOperator(token)) return DISPLAY[token];
    const [whole, decimals] = token.split('.');
    const grouped = whole.replace('-', '−').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return decimals === undefined ? grouped : `${grouped}.${decimals}`;
  }).join('');
}
