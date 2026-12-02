// ../../agent_board/viewer/node_modules/@nats-io/nats-core/lib/esm/encoders.js
var Empty = new Uint8Array(0);
var TE = new TextEncoder();
var TD = new TextDecoder();
function concat(...bufs) {
  let max = 0;
  for (let i = 0; i < bufs.length; i++) {
    max += bufs[i].length;
  }
  const out = new Uint8Array(max);
  let index = 0;
  for (let i = 0; i < bufs.length; i++) {
    out.set(bufs[i], index);
    index += bufs[i].length;
  }
  return out;
}
function encode(...a) {
  const bufs = [];
  for (let i = 0; i < a.length; i++) {
    bufs.push(TE.encode(a[i]));
  }
  if (bufs.length === 0) {
    return Empty;
  }
  if (bufs.length === 1) {
    return bufs[0];
  }
  return concat(...bufs);
}
function decode(a) {
  if (!a || a.length === 0) {
    return "";
  }
  return TD.decode(a);
}

// ../../agent_board/viewer/node_modules/@nats-io/nats-core/lib/esm/errors.js
var InvalidSubjectError = class extends Error {
  constructor(subject, options) {
    super(`illegal subject: '${subject}'`, options);
    this.name = "InvalidSubjectError";
  }
};
var InvalidArgumentError = class _InvalidArgumentError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = "InvalidArgumentError";
  }
  static format(property, message, options) {
    if (Array.isArray(message) && message.length > 1) {
      message = message[0];
    }
    if (Array.isArray(property)) {
      property = property.map((n) => `'${n}'`);
      property = property.join(",");
    } else {
      property = `'${property}'`;
    }
    return new _InvalidArgumentError(`${property} ${message}`, options);
  }
};
var InvalidOperationError = class extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = "InvalidOperationError";
  }
};
var UserAuthenticationExpiredError = class _UserAuthenticationExpiredError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = "UserAuthenticationExpiredError";
  }
  static parse(s) {
    const ss = s.toLowerCase();
    if (ss.indexOf("user authentication expired") !== -1) {
      return new _UserAuthenticationExpiredError(s);
    }
    return null;
  }
};
var AuthorizationError = class _AuthorizationError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = "AuthorizationError";
  }
  static parse(s) {
    const messages = [
      "authorization violation",
      "account authentication expired",
      "authentication timeout"
    ];
    const ss = s.toLowerCase();
    for (let i = 0; i < messages.length; i++) {
      if (ss.indexOf(messages[i]) !== -1) {
        return new _AuthorizationError(s);
      }
    }
    return null;
  }
};
var ClosedConnectionError = class extends Error {
  constructor() {
    super("closed connection");
    this.name = "ClosedConnectionError";
  }
};
var DrainingConnectionError = class extends Error {
  constructor() {
    super("connection draining");
    this.name = "DrainingConnectionError";
  }
};
var ConnectionError = class extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = "ConnectionError";
  }
};
var ProtocolError = class extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = "ProtocolError";
  }
};
var RequestError = class extends Error {
  constructor(message = "", options) {
    super(message, options);
    this.name = "RequestError";
  }
  isNoResponders() {
    return this.cause instanceof NoRespondersError;
  }
};
var TimeoutError = class extends Error {
  constructor(options) {
    super("timeout", options);
    this.name = "TimeoutError";
  }
};
var NoRespondersError = class extends Error {
  subject;
  constructor(subject, options) {
    super(`no responders: '${subject}'`, options);
    this.subject = subject;
    this.name = "NoResponders";
  }
};
var PermissionViolationError = class _PermissionViolationError extends Error {
  operation;
  subject;
  queue;
  constructor(message, operation, subject, queue, options) {
    super(message, options);
    this.name = "PermissionViolationError";
    this.operation = operation;
    this.subject = subject;
    this.queue = queue;
  }
  static parse(s) {
    const t = s ? s.toLowerCase() : "";
    if (t.indexOf("permissions violation") === -1) {
      return null;
    }
    let operation = "publish";
    let subject = "";
    let queue = void 0;
    const m = s.match(/(Publish|Subscription) to "(\S+)"/);
    if (m) {
      operation = m[1].toLowerCase();
      subject = m[2];
      if (operation === "subscription") {
        const qm = s.match(/using queue "(\S+)"/);
        if (qm) {
          queue = qm[1];
        }
      }
    }
    return new _PermissionViolationError(s, operation, subject, queue);
  }
};
function describeThrown(v) {
  try {
    if (v instanceof Error) {
      return `${v.name}: ${v.message}`;
    }
    return typeof v === "string" ? JSON.stringify(v) : String(v);
  } catch {
    return "an unprintable value";
  }
}
var UnhandledCallbackError = class extends Error {
  constructor(where, cause) {
    super(`${where} threw ${describeThrown(cause)}`, { cause });
    this.name = "UnhandledCallbackError";
  }
};
function ensureError(where, err) {
  return err instanceof Error ? err : new UnhandledCallbackError(where, err);
}
function reportCallbackError(where, err) {
  console.error(new UnhandledCallbackError(where, err));
}
var errors = {
  AuthorizationError,
  ClosedConnectionError,
  ConnectionError,
  DrainingConnectionError,
  InvalidArgumentError,
  InvalidOperationError,
  InvalidSubjectError,
  NoRespondersError,
  PermissionViolationError,
  ProtocolError,
  RequestError,
  TimeoutError,
  UnhandledCallbackError,
  UserAuthenticationExpiredError
};

// ../../agent_board/viewer/node_modules/@nats-io/nats-core/lib/esm/util.js
function extend(a, ...b) {
  for (let i = 0; i < b.length; i++) {
    const o = b[i];
    Object.keys(o).forEach(function(k) {
      a[k] = o[k];
    });
  }
  return a;
}
function render(frame) {
  const cr = "\u240D";
  const lf = "\u240A";
  return TD.decode(frame).replace(/\n/g, lf).replace(/\r/g, cr);
}
function debugFrame(opts, direction, frame, err) {
  const fn = opts.debug;
  if (!fn) {
    return;
  }
  if (typeof fn !== "function") {
    if (err) {
      console.error(`!!! ${render(frame)}: ${err}`);
    } else {
      console.info(`${direction} ${render(frame)}`);
    }
    return;
  }
  try {
    const copy2 = new Uint8Array(frame);
    if (err !== void 0 && !(err instanceof Error)) {
      err = new Error(String(err));
    }
    fn(direction, copy2, err);
  } catch (e) {
    opts.debug = false;
    console.error(new Error("the debug function threw - debug is now off", { cause: e }));
  }
}
function timeout(ms, asyncTraces = true) {
  const err = asyncTraces ? new TimeoutError() : null;
  let methods;
  let timer;
  const p = new Promise((_resolve, reject) => {
    const cancel = () => {
      if (timer) {
        clearTimeout(timer);
      }
    };
    methods = { cancel };
    timer = setTimeout(() => {
      if (err === null) {
        reject(new TimeoutError());
      } else {
        reject(err);
      }
    }, ms);
  });
  return Object.assign(p, methods);
}
function delay(ms = 0) {
  let methods;
  const p = new Promise((resolve) => {
    const timer = setTimeout(() => {
      resolve();
    }, ms);
    const cancel = () => {
      if (timer) {
        clearTimeout(timer);
        resolve();
      }
    };
    methods = { cancel };
  });
  return Object.assign(p, methods);
}
function deferred() {
  let methods = {};
  const p = new Promise((resolve, reject) => {
    methods = { resolve, reject };
  });
  return Object.assign(p, methods);
}
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function jitter(n) {
  if (n === 0) {
    return 0;
  }
  return Math.floor(n / 2 + Math.random() * n);
}
function backoff(policy = [0, 250, 250, 500, 500, 3e3, 5e3]) {
  if (!Array.isArray(policy)) {
    policy = [0, 250, 250, 500, 500, 3e3, 5e3];
  }
  const max = policy.length - 1;
  return {
    backoff(attempt) {
      return jitter(attempt > max ? policy[max] : policy[attempt]);
    }
  };
}
function nanos(millis2) {
  return millis2 * 1e6;
}
function millis(ns) {
  return Math.floor(ns / 1e6);
}
var tokenDigits = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
var tokenDigitCodes = new Uint8Array(62);
for (let i = 0; i < 62; i++)
  tokenDigitCodes[i] = tokenDigits.charCodeAt(i);
var tokenSpace = 218340105584896;
function randomToken() {
  let n = Math.floor(Math.random() * tokenSpace);
  let d = n % 62;
  const c0 = tokenDigitCodes[d];
  n = (n - d) / 62;
  d = n % 62;
  const c1 = tokenDigitCodes[d];
  n = (n - d) / 62;
  d = n % 62;
  const c2 = tokenDigitCodes[d];
  n = (n - d) / 62;
  d = n % 62;
  const c3 = tokenDigitCodes[d];
  n = (n - d) / 62;
  d = n % 62;
  const c4 = tokenDigitCodes[d];
  n = (n - d) / 62;
  d = n % 62;
  const c5 = tokenDigitCodes[d];
  n = (n - d) / 62;
  d = n % 62;
  const c6 = tokenDigitCodes[d];
  n = (n - d) / 62;
  const c7 = tokenDigitCodes[n];
  return String.fromCharCode(c0, c1, c2, c3, c4, c5, c6, c7);
}

// ../../agent_board/viewer/node_modules/@nats-io/nuid/lib/esm/nuid.js
var digits = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
var base = 62;
var preLen = 12;
var seqLen = 10;
var minInc = 33;
var maxInc = 333;
var totalLen = preLen + seqLen;
var DIGIT_CODES = new Uint8Array(base);
for (let i = 0; i < base; i++)
  DIGIT_CODES[i] = digits.charCodeAt(i);
var TWO32 = 4294967296;
var MAX_SEQ = BigInt(base) ** BigInt(seqLen);
var MAX_HI = Number(MAX_SEQ / (1n << 32n));
var MAX_LO = Number(MAX_SEQ % (1n << 32n));
function _getRandomValues(a) {
  for (let i = 0; i < a.length; i++) {
    a[i] = Math.floor(Math.random() * 256);
  }
}
function fillRandom(a) {
  if (globalThis?.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(a);
  } else {
    _getRandomValues(a);
  }
}
var NuidImpl = class {
  buf;
  cbuf;
  seqHi;
  seqLo;
  inc;
  inited;
  constructor() {
    this.buf = new Uint8Array(totalLen);
    this.cbuf = new Uint8Array(preLen);
    this.inited = false;
  }
  /**
   * Initializes a nuid with a crypto random prefix,
   * and pseudo-random sequence and increment. This function
   * is only called if any api on a nuid is called.
   *
   * @ignore
   */
  init() {
    this.inited = true;
    this.setPre();
    this.initSeqAndInc();
    this.fillSeq();
  }
  /**
   * Initializes the pseudo random sequence number and the increment range.
   * @ignore
   */
  initSeqAndInc() {
    let tries = 0;
    do {
      this.seqHi = Math.floor(Math.random() * (MAX_HI + 1));
      this.seqLo = Math.floor(Math.random() * TWO32);
    } while (tries++ < 8 && this.seqHi === MAX_HI && this.seqLo >= MAX_LO);
    if (this.seqHi === MAX_HI && this.seqLo >= MAX_LO) {
      this.seqLo = 0;
    }
    this.inc = Math.random() * (maxInc - minInc) + minInc | 0;
  }
  /**
   * Sets the prefix from crypto random bytes. Converts them to base62.
   *
   * @ignore
   */
  setPre() {
    fillRandom(this.cbuf);
    for (let i = 0; i < preLen; i++) {
      this.buf[i] = DIGIT_CODES[this.cbuf[i] % base];
    }
  }
  /**
   * Fills the sequence portion of the buffer as base62 from
   * the split-int seq (seqHi, seqLo). Performs long division
   * by 62 over the 64-bit value using doubles only — no bigint.
   *
   * @ignore
   */
  fillSeq() {
    let hi = this.seqHi;
    let lo = this.seqLo;
    for (let i = totalLen - 1; i >= preLen; i--) {
      const hiQ = Math.floor(hi / base);
      const hiR = hi - hiQ * base;
      const combined = hiR * TWO32 + lo;
      const loQ = Math.floor(combined / base);
      const rem = combined - loQ * base;
      this.buf[i] = DIGIT_CODES[rem];
      hi = hiQ;
      lo = loQ;
    }
  }
  /**
   * Returns the next nuid.
   */
  next() {
    if (!this.inited) {
      this.init();
    }
    this.seqLo += this.inc;
    if (this.seqLo >= TWO32) {
      this.seqLo -= TWO32;
      this.seqHi += 1;
    }
    if (this.seqHi > MAX_HI || this.seqHi === MAX_HI && this.seqLo >= MAX_LO) {
      this.setPre();
      this.initSeqAndInc();
    }
    this.fillSeq();
    const b = this.buf;
    return String.fromCharCode(b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], b[8], b[9], b[10], b[11], b[12], b[13], b[14], b[15], b[16], b[17], b[18], b[19], b[20], b[21]);
  }
  /**
   * Resets the prefix and counter for the nuid. This is typically
   * called automatically from within next() if the current sequence
   * exceeds the resolution of the nuid.
   */
  reset() {
    this.init();
  }
};
var nuid = new NuidImpl();

// ../../agent_board/viewer/node_modules/@nats-io/nuid/lib/esm/mod.js
var nuid2 = nuid;

// ../../agent_board/viewer/node_modules/@nats-io/nats-core/lib/esm/core.js
var Match = {
  // Exact option is case-sensitive
  Exact: "exact",
  // Case-sensitive, but key is transformed to Canonical MIME representation
  CanonicalMIME: "canonical",
  // Case-insensitive matches
  IgnoreCase: "insensitive"
};
function createInbox(prefix = "") {
  prefix = prefix || "_INBOX";
  if (typeof prefix !== "string") {
    throw new TypeError("prefix must be a string");
  }
  prefix.split(".").forEach((v) => {
    if (v === "*" || v === ">") {
      throw InvalidArgumentError.format("prefix", `cannot have wildcards ('${prefix}')`);
    }
  });
  return `${prefix}.${nuid2.next()}`;
}
var DEFAULT_PORT = 4222;
var DEFAULT_HOST = "127.0.0.1";

// ../../agent_board/viewer/node_modules/@nats-io/nats-core/lib/esm/databuffer.js
var DataBuffer = class {
  buffers;
  byteLength;
  constructor() {
    this.buffers = [];
    this.byteLength = 0;
  }
  static concat(...bufs) {
    let max = 0;
    for (let i = 0; i < bufs.length; i++) {
      max += bufs[i].length;
    }
    const out = new Uint8Array(max);
    let index = 0;
    for (let i = 0; i < bufs.length; i++) {
      out.set(bufs[i], index);
      index += bufs[i].length;
    }
    return out;
  }
  static fromAscii(m) {
    if (!m) {
      m = "";
    }
    return TE.encode(m);
  }
  static toAscii(a) {
    return TD.decode(a);
  }
  reset() {
    this.buffers.length = 0;
    this.byteLength = 0;
  }
  pack() {
    if (this.buffers.length > 1) {
      const v = new Uint8Array(this.byteLength);
      let index = 0;
      for (let i = 0; i < this.buffers.length; i++) {
        v.set(this.buffers[i], index);
        index += this.buffers[i].length;
      }
      this.buffers.length = 0;
      this.buffers.push(v);
    }
  }
  shift() {
    if (this.buffers.length) {
      const a = this.buffers.shift();
      if (a) {
        this.byteLength -= a.length;
        return a;
      }
    }
    return new Uint8Array(0);
  }
  drain(n) {
    if (this.buffers.length) {
      this.pack();
      const v = this.buffers.pop();
      if (v) {
        const max = this.byteLength;
        if (n === void 0 || n > max) {
          n = max;
        }
        const d = v.subarray(0, n);
        if (max > n) {
          this.buffers.push(v.subarray(n));
        }
        this.byteLength = max - n;
        return d;
      }
    }
    return new Uint8Array(0);
  }
  fill(a, ...bufs) {
    if (a) {
      this.buffers.push(a);
      this.byteLength += a.length;
    }
    for (let i = 0; i < bufs.length; i++) {
      if (bufs[i] && bufs[i].length) {
        this.buffers.push(bufs[i]);
        this.byteLength += bufs[i].length;
      }
    }
  }
  peek() {
    if (this.buffers.length) {
      this.pack();
      return this.buffers[0];
    }
    return new Uint8Array(0);
  }
  size() {
    return this.byteLength;
  }
  length() {
    return this.buffers.length;
  }
};

// ../../agent_board/viewer/node_modules/@nats-io/nats-core/lib/esm/transport.js
var transportConfig;
function setTransportFactory(config) {
  transportConfig = config;
}
function getTransportFactory() {
  return transportConfig;
}
function defaultPort() {
  return transportConfig !== void 0 && transportConfig.defaultPort !== void 0 ? transportConfig.defaultPort : DEFAULT_PORT;
}
function getUrlParseFn() {
  return transportConfig !== void 0 && transportConfig.urlParseFn ? transportConfig.urlParseFn : void 0;
}
function getResolveFn() {
  return transportConfig !== void 0 && transportConfig.dnsResolveFn ? transportConfig.dnsResolveFn : void 0;
}
var CR_LF = "\r\n";
var CR_LF_LEN = CR_LF.length;
var CRLF = DataBuffer.fromAscii(CR_LF);
var CR = new Uint8Array(CRLF)[0];
var LF = new Uint8Array(CRLF)[1];
function protoLen(ba) {
  for (let i = 0; i < ba.length; i++) {
    const n = i + 1;
    if (ba.byteLength > n && ba[i] === CR && ba[n] === LF) {
      return n + 1;
    }
  }
  return 0;
}
function extractProtocolMessage(a) {
  const len = protoLen(a);
  if (len > 0) {
    const ba = new Uint8Array(a);
    const out = ba.slice(0, len);
    return TD.decode(out);
  }
  return "";
}

// ../../agent_board/viewer/node_modules/@nats-io/nats-core/lib/esm/ipparser.js
var IPv4LEN = 4;
var IPv6LEN = 16;
var ASCII0 = 48;
var ASCII9 = 57;
var ASCIIA = 65;
var ASCIIF = 70;
var ASCIIa = 97;
var ASCIIf = 102;
var big = 16777215;
function ipV4(a, b, c, d) {
  const ip = new Uint8Array(IPv6LEN);
  const prefix = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 255];
  prefix.forEach((v, idx) => {
    ip[idx] = v;
  });
  ip[12] = a;
  ip[13] = b;
  ip[14] = c;
  ip[15] = d;
  return ip;
}
function isIP(h) {
  return parseIP(h) !== void 0;
}
function parseIP(h) {
  for (let i = 0; i < h.length; i++) {
    switch (h[i]) {
      case ".":
        return parseIPv4(h);
      case ":":
        return parseIPv6(h);
    }
  }
  return;
}
function parseIPv4(s) {
  const ip = new Uint8Array(IPv4LEN);
  for (let i = 0; i < IPv4LEN; i++) {
    if (s.length === 0) {
      return void 0;
    }
    if (i > 0) {
      if (s[0] !== ".") {
        return void 0;
      }
      s = s.substring(1);
    }
    const { n, c, ok } = dtoi(s);
    if (!ok || n > 255) {
      return void 0;
    }
    s = s.substring(c);
    ip[i] = n;
  }
  return ipV4(ip[0], ip[1], ip[2], ip[3]);
}
function parseIPv6(s) {
  const ip = new Uint8Array(IPv6LEN);
  let ellipsis = -1;
  if (s.length >= 2 && s[0] === ":" && s[1] === ":") {
    ellipsis = 0;
    s = s.substring(2);
    if (s.length === 0) {
      return ip;
    }
  }
  let i = 0;
  while (i < IPv6LEN) {
    const { n, c, ok } = xtoi(s);
    if (!ok || n > 65535) {
      return void 0;
    }
    if (c < s.length && s[c] === ".") {
      if (ellipsis < 0 && i != IPv6LEN - IPv4LEN) {
        return void 0;
      }
      if (i + IPv4LEN > IPv6LEN) {
        return void 0;
      }
      const ip4 = parseIPv4(s);
      if (ip4 === void 0) {
        return void 0;
      }
      ip[i] = ip4[12];
      ip[i + 1] = ip4[13];
      ip[i + 2] = ip4[14];
      ip[i + 3] = ip4[15];
      s = "";
      i += IPv4LEN;
      break;
    }
    ip[i] = n >> 8;
    ip[i + 1] = n;
    i += 2;
    s = s.substring(c);
    if (s.length === 0) {
      break;
    }
    if (s[0] !== ":" || s.length == 1) {
      return void 0;
    }
    s = s.substring(1);
    if (s[0] === ":") {
      if (ellipsis >= 0) {
        return void 0;
      }
      ellipsis = i;
      s = s.substring(1);
      if (s.length === 0) {
        break;
      }
    }
  }
  if (s.length !== 0) {
    return void 0;
  }
  if (i < IPv6LEN) {
    if (ellipsis < 0) {
      return void 0;
    }
    const n = IPv6LEN - i;
    for (let j = i - 1; j >= ellipsis; j--) {
      ip[j + n] = ip[j];
    }
    for (let j = ellipsis + n - 1; j >= ellipsis; j--) {
      ip[j] = 0;
    }
  } else if (ellipsis >= 0) {
    return void 0;
  }
  return ip;
}
function dtoi(s) {
  let i = 0;
  let n = 0;
  for (i = 0; i < s.length && ASCII0 <= s.charCodeAt(i) && s.charCodeAt(i) <= ASCII9; i++) {
    n = n * 10 + (s.charCodeAt(i) - ASCII0);
    if (n >= big) {
      return { n: big, c: i, ok: false };
    }
  }
  if (i === 0) {
    return { n: 0, c: 0, ok: false };
  }
  return { n, c: i, ok: true };
}
function xtoi(s) {
  let n = 0;
  let i = 0;
  for (i = 0; i < s.length; i++) {
    if (ASCII0 <= s.charCodeAt(i) && s.charCodeAt(i) <= ASCII9) {
      n *= 16;
      n += s.charCodeAt(i) - ASCII0;
    } else if (ASCIIa <= s.charCodeAt(i) && s.charCodeAt(i) <= ASCIIf) {
      n *= 16;
      n += s.charCodeAt(i) - ASCIIa + 10;
    } else if (ASCIIA <= s.charCodeAt(i) && s.charCodeAt(i) <= ASCIIF) {
      n *= 16;
      n += s.charCodeAt(i) - ASCIIA + 10;
    } else {
      break;
    }
    if (n >= big) {
      return { n: 0, c: i, ok: false };
    }
  }
  if (i === 0) {
    return { n: 0, c: i, ok: false };
  }
  return { n, c: i, ok: true };
}

// ../../agent_board/viewer/node_modules/@nats-io/nats-core/lib/esm/servers.js
function isIPV4OrHostname(hp) {
  if (hp.indexOf("[") !== -1 || hp.indexOf("::") !== -1) {
    return false;
  }
  if (hp.indexOf(".") !== -1) {
    return true;
  }
  if (hp.split(":").length <= 2) {
    return true;
  }
  return false;
}
function isIPV6(hp) {
  return !isIPV4OrHostname(hp);
}
function filterIpv6MappedToIpv4(hp) {
  const prefix = "::FFFF:";
  const idx = hp.toUpperCase().indexOf(prefix);
  if (idx !== -1 && hp.indexOf(".") !== -1) {
    let ip = hp.substring(idx + prefix.length);
    ip = ip.replace("[", "");
    return ip.replace("]", "");
  }
  return hp;
}
function hostPort(u) {
  u = u.trim();
  if (u.match(/^(.*:\/\/)(.*)/m)) {
    u = u.replace(/^(.*:\/\/)(.*)/gm, "$2");
  }
  u = filterIpv6MappedToIpv4(u);
  if (isIPV6(u) && u.indexOf("[") === -1) {
    u = `[${u}]`;
  }
  const op = isIPV6(u) ? u.match(/(]:)(\d+)/) : u.match(/(:)(\d+)/);
  const port = op && op.length === 3 && op[1] && op[2] ? parseInt(op[2]) : DEFAULT_PORT;
  const protocol = port === 80 ? "https" : "http";
  const url = new URL(`${protocol}://${u}`);
  url.port = `${port}`;
  let hostname = url.hostname;
  if (hostname.charAt(0) === "[") {
    hostname = hostname.substring(1, hostname.length - 1);
  }
  const listen = url.host;
  return { listen, hostname, port };
}
function isBareHostPort(u) {
  return !/[/?#]/.test(u);
}
function applyWssOnly(servers, wssOnly, urlParseFn) {
  if (wssOnly !== true && wssOnly !== null || !Array.isArray(servers)) {
    return servers;
  }
  return servers.map((s) => {
    const u = urlParseFn ? urlParseFn(s) : s;
    if (!u.startsWith(wssOnly ? "wss://" : "ws://")) {
      throw InvalidArgumentError.format("wssOnly", wssOnly ? `requires wss: "${s}" maps to "${u}"` : `is null, requires ws: "${s}" maps to "${u}"`);
    }
    return s;
  });
}
var ServerImpl = class _ServerImpl {
  src;
  listen;
  hostname;
  port;
  didConnect;
  reconnects;
  lastConnect;
  gossiped;
  tlsName;
  resolves;
  constructor(u, gossiped = false) {
    this.src = u;
    this.tlsName = "";
    const v = hostPort(u);
    this.listen = v.listen;
    this.hostname = v.hostname;
    this.port = v.port;
    this.didConnect = false;
    this.reconnects = 0;
    this.lastConnect = 0;
    this.gossiped = gossiped;
  }
  toString() {
    return this.listen;
  }
  async resolve(opts) {
    if (!opts.fn || opts.resolve === false) {
      return [this];
    }
    const buf = [];
    if (isIP(this.hostname)) {
      return [this];
    } else {
      const ips = await opts.fn(this.hostname);
      if (opts.debug) {
        console.log(`resolve ${this.hostname} = ${ips.join(",")}`);
      }
      for (const ip of ips) {
        const proto = this.port === 80 ? "https" : "http";
        const url = new URL(`${proto}://${isIPV6(ip) ? "[" + ip + "]" : ip}`);
        url.port = `${this.port}`;
        const ss = new _ServerImpl(url.host, false);
        ss.tlsName = this.hostname;
        buf.push(ss);
      }
    }
    if (opts.randomize) {
      shuffle(buf);
    }
    this.resolves = buf;
    return buf;
  }
};
var Servers = class _Servers {
  servers;
  currentServer;
  randomize;
  // fixed when the servers are created, so a later wsconnect() or connect()
  // in the same process doesn't change how this connection parses urls
  urlParseFn;
  constructor(opts = {}) {
    this.servers = [];
    this.randomize = opts.randomize || false;
    this.urlParseFn = "urlParseFn" in opts ? opts.urlParseFn : getUrlParseFn();
  }
  /**
   * Replace the server pool with the provided list of `host:port` entries.
   *
   * Throws `InvalidArgumentError` if `listens` is empty or not an array.
   *
   * Note: reconnect attempts continue to follow the configured reconnect
   * policy, but if every entry in the new pool is unreachable the
   * connection may be left unable to recover.
   */
  setServers(listens) {
    if (!Array.isArray(listens) || listens.length === 0) {
      throw InvalidArgumentError.format("servers", "cannot be empty");
    }
    const urlParseFn = this.urlParseFn;
    const existing = /* @__PURE__ */ new Map();
    for (const s of this.servers)
      existing.set(s.listen, s);
    const merged = [];
    for (const entry of listens) {
      const hp = urlParseFn ? urlParseFn(entry) : entry;
      const { listen } = hostPort(hp);
      const surviving = existing.get(listen);
      const same = surviving && (!urlParseFn || isBareHostPort(entry) || surviving.src === hp);
      if (surviving && same) {
        surviving.gossiped = false;
        surviving.tlsName = "";
        merged.push(surviving);
      } else {
        merged.push(new ServerImpl(hp));
      }
    }
    if (this.randomize)
      shuffle(merged);
    this.servers = merged;
    if (this.currentServer === void 0 || !merged.includes(this.currentServer)) {
      this.currentServer = merged[0];
    }
  }
  clear() {
    this.servers.length = 0;
  }
  // a gossiped ip verifies against the name the server that reported it was
  // verified under, over any number of hops: its inherited name, or else its
  // hostname. a reporting server verified under an ip has no name to pass on.
  // set once when the entry is added, never changed after.
  inheritTLSName(s) {
    const cs = this.currentServer;
    if (!cs || !isIP(s.hostname)) {
      return;
    }
    const name = cs.tlsName || (isIP(cs.hostname) ? "" : cs.hostname);
    if (name) {
      s.tlsName = name;
    }
  }
  getCurrentServer() {
    return this.currentServer;
  }
  addServer(u, implicit = false) {
    const urlParseFn = this.urlParseFn;
    u = urlParseFn ? urlParseFn(u) : u;
    const s = new ServerImpl(u, implicit);
    if (implicit) {
      this.inheritTLSName(s);
    }
    this.servers.push(s);
  }
  selectServer() {
    const t = this.servers.shift();
    if (t) {
      this.servers.push(t);
      this.currentServer = t;
    }
    return t;
  }
  removeCurrentServer() {
    this.removeServer(this.currentServer);
  }
  removeServer(server) {
    if (server) {
      const index = this.servers.indexOf(server);
      this.servers.splice(index, 1);
    }
  }
  /**
   * Returns a frozen snapshot of the server pool in natural order.
   * Each entry is a defensive copy — callers cannot mutate pool state.
   */
  snapshot() {
    return _Servers.freezeAll(this.servers);
  }
  /**
   * Returns a frozen snapshot of the server pool with the current server
   * (= next dial candidate) at index 0. Used to present the handler with
   * the server the library would have selected.
   */
  snapshotForHandler() {
    const cur = this.currentServer;
    if (!cur)
      return this.snapshot();
    const idx = this.servers.indexOf(cur);
    if (idx <= 0)
      return this.snapshot();
    return _Servers.freezeAll([cur, ...this.servers.slice(0, idx), ...this.servers.slice(idx + 1)]);
  }
  static freezeAll(arr) {
    return arr.map((s) => Object.freeze({
      hostname: s.hostname,
      port: s.port,
      listen: s.listen,
      src: s.src,
      tlsName: s.tlsName,
      reconnects: s.reconnects,
      lastConnect: s.lastConnect,
      gossiped: s.gossiped,
      didConnect: s.didConnect
    }));
  }
  find(server) {
    return this.servers.find((s) => s.listen === server.listen);
  }
  setCurrent(server) {
    this.currentServer = server;
  }
  length() {
    return this.servers.length;
  }
  next() {
    return this.servers.length ? this.servers[0] : void 0;
  }
  getServers() {
    return this.servers;
  }
  update(info, encrypted) {
    checkConnectUrls(info.connect_urls);
    const added = [];
    let deleted = [];
    const urlParseFn = this.urlParseFn;
    const discovered = /* @__PURE__ */ new Map();
    (info.connect_urls ?? []).forEach((u) => {
      if (typeof u !== "string") {
        return;
      }
      try {
        const hp = urlParseFn ? urlParseFn(u, encrypted) : u;
        const s = new ServerImpl(hp, true);
        discovered.set(s.listen, s);
      } catch {
      }
    });
    const toDelete = [];
    this.servers.forEach((s, index) => {
      const u = s.listen;
      const reported = discovered.get(u);
      if (s.gossiped && this.currentServer.listen !== u && reported === void 0) {
        toDelete.push(index);
      }
      if (reported && s.gossiped && s.src.startsWith("ws://") && reported.src.startsWith("wss://")) {
        s.src = reported.src;
        s.reconnects = 0;
        s.didConnect = false;
        s.lastConnect = 0;
      }
      discovered.delete(u);
    });
    toDelete.reverse();
    toDelete.forEach((index) => {
      const removed = this.servers.splice(index, 1);
      deleted = deleted.concat(removed[0].listen);
    });
    discovered.forEach((v, k) => {
      if (encrypted === true) {
        this.inheritTLSName(v);
      }
      this.servers.push(v);
      added.push(k);
    });
    if (this.randomize && added.length > 0) {
      const cur = this.currentServer;
      const others = this.servers.filter((s) => s !== cur);
      shuffle(others);
      this.servers = cur ? [cur, ...others] : others;
    }
    return { added, deleted };
  }
};
function checkConnectUrls(urls) {
  if (urls !== void 0 && urls !== null && !Array.isArray(urls)) {
    throw new Error(`connect_urls is not an array: ${JSON.stringify(urls)}`);
  }
}

// ../../agent_board/viewer/node_modules/@nats-io/nats-core/lib/esm/queued_iterator.js
var QueuedIteratorImpl = class {
  inflight;
  processed;
  // this is updated by the protocol
  received;
  noIterator;
  iterClosed;
  done;
  signal;
  yields;
  filtered;
  pendingFiltered;
  ctx;
  _data;
  //data is for use by extenders in any way they like
  err;
  time;
  profile;
  yielding;
  didBreak;
  constructor() {
    this.inflight = 0;
    this.filtered = 0;
    this.pendingFiltered = 0;
    this.processed = 0;
    this.received = 0;
    this.noIterator = false;
    this.done = false;
    this.signal = deferred();
    this.yields = [];
    this.iterClosed = deferred();
    this.time = 0;
    this.yielding = false;
    this.didBreak = false;
    this.profile = false;
  }
  [Symbol.asyncIterator]() {
    return this.iterate();
  }
  push(v) {
    if (this.done) {
      return;
    }
    if (this.didBreak) {
      if (typeof v === "function") {
        const cb = v;
        try {
          cb();
        } catch (_) {
        }
      }
      return;
    }
    if (typeof v === "function") {
      this.pendingFiltered++;
    }
    this.yields.push(v);
    this.signal.resolve();
  }
  async *iterate() {
    if (this.noIterator) {
      throw new InvalidOperationError("iterator cannot be used when a callback is registered");
    }
    if (this.yielding) {
      throw new InvalidOperationError("iterator is already yielding");
    }
    this.yielding = true;
    try {
      while (true) {
        if (this.yields.length === 0) {
          await this.signal;
        }
        if (this.err) {
          throw this.err;
        }
        const yields = this.yields;
        this.inflight = yields.length;
        this.yields = [];
        for (let i = 0; i < yields.length; i++) {
          if (typeof yields[i] === "function") {
            this.pendingFiltered--;
            const fn = yields[i];
            try {
              fn();
            } catch (err) {
              throw err;
            }
            if (this.err) {
              throw this.err;
            }
            continue;
          }
          this.processed++;
          this.inflight--;
          const start = this.profile ? Date.now() : 0;
          yield yields[i];
          this.time = this.profile ? Date.now() - start : 0;
        }
        if (this.done) {
          break;
        } else if (this.yields.length === 0) {
          yields.length = 0;
          this.yields = yields;
          this.signal = deferred();
        }
      }
    } finally {
      this.didBreak = true;
      this.stop();
    }
  }
  stop(err) {
    if (this.done) {
      return;
    }
    this.err = err;
    this.done = true;
    this.signal.resolve();
    this.iterClosed.resolve(err);
  }
  getProcessed() {
    return this.noIterator ? this.received : this.processed;
  }
  getPending() {
    return this.yields.length + this.inflight - this.pendingFiltered;
  }
  getReceived() {
    return this.received - this.filtered;
  }
};

// ../../agent_board/viewer/node_modules/@nats-io/nats-core/lib/esm/headers.js
function canonicalMIMEHeaderKey(k) {
  const a = 97;
  const A = 65;
  const Z = 90;
  const z = 122;
  const dash = 45;
  const colon = 58;
  const start = 33;
  const end = 126;
  const toLower = a - A;
  let upper = true;
  const buf = new Array(k.length);
  for (let i = 0; i < k.length; i++) {
    let c = k.charCodeAt(i);
    if (c === colon || c < start || c > end) {
      throw InvalidArgumentError.format("header", `'${k[i]}' is not a valid character in a header name`);
    }
    if (upper && a <= c && c <= z) {
      c -= toLower;
    } else if (!upper && A <= c && c <= Z) {
      c += toLower;
    }
    buf[i] = c;
    upper = c == dash;
  }
  return String.fromCharCode(...buf);
}
function headers(code = 0, description = "") {
  if (code === 0 && description !== "") {
    throw InvalidArgumentError.format("code", "is required");
  } else if (code > 0 && description === "") {
    throw InvalidArgumentError.format("description", "is required");
  }
  return new MsgHdrsImpl(code, description);
}
var HEADER = "NATS/1.0";
var MsgHdrsImpl = class _MsgHdrsImpl {
  _code;
  headers;
  _description;
  constructor(code = 0, description = "") {
    this._code = code;
    this._description = description;
    this.headers = /* @__PURE__ */ new Map();
  }
  [Symbol.iterator]() {
    return this.headers.entries();
  }
  size() {
    return this.headers.size;
  }
  equals(mh) {
    if (mh && this.headers.size === mh.headers.size && this._code === mh._code) {
      for (const [k, v] of this.headers) {
        const a = mh.values(k);
        if (v.length !== a.length) {
          return false;
        }
        const vv = [...v].sort();
        const aa = [...a].sort();
        for (let i = 0; i < vv.length; i++) {
          if (vv[i] !== aa[i]) {
            return false;
          }
        }
      }
      return true;
    }
    return false;
  }
  static decode(a) {
    const mh = new _MsgHdrsImpl();
    const s = TD.decode(a);
    const lines2 = s.split("\r\n");
    const h = lines2[0];
    if (h !== HEADER) {
      let str = h.replace(HEADER, "").trim();
      if (str.length > 0) {
        mh._code = parseInt(str, 10);
        if (isNaN(mh._code)) {
          mh._code = 0;
        }
        const scode = mh._code.toString();
        str = str.replace(scode, "");
        mh._description = str.trim();
      }
    }
    if (lines2.length >= 1) {
      lines2.slice(1).map((s2) => {
        if (s2) {
          const idx = s2.indexOf(":");
          if (idx > -1) {
            const k = s2.slice(0, idx);
            const v = s2.slice(idx + 1).trim();
            mh.append(k, v);
          }
        }
      });
    }
    return mh;
  }
  toString() {
    if (this.headers.size === 0 && this._code === 0) {
      return "";
    }
    let s = HEADER;
    if (this._code > 0 && this._description !== "") {
      s += ` ${this._code} ${this._description}`;
    }
    for (const [k, v] of this.headers) {
      for (let i = 0; i < v.length; i++) {
        s = `${s}\r
${k}: ${v[i]}`;
      }
    }
    return `${s}\r
\r
`;
  }
  encode() {
    return TE.encode(this.toString());
  }
  static validHeaderValue(k) {
    const inv = /[\r\n]/;
    if (inv.test(k)) {
      throw InvalidArgumentError.format("header", "values cannot contain \\r or \\n");
    }
    return k.trim();
  }
  keys() {
    const keys = [];
    for (const sk of this.headers.keys()) {
      keys.push(sk);
    }
    return keys;
  }
  findKeys(k, match = Match.Exact) {
    const keys = this.keys();
    switch (match) {
      case Match.Exact:
        return keys.filter((v) => {
          return v === k;
        });
      case Match.CanonicalMIME:
        k = canonicalMIMEHeaderKey(k);
        return keys.filter((v) => {
          return v === k;
        });
      default: {
        const lci = k.toLowerCase();
        return keys.filter((v) => {
          return lci === v.toLowerCase();
        });
      }
    }
  }
  get(k, match = Match.Exact) {
    const keys = this.findKeys(k, match);
    if (keys.length) {
      const v = this.headers.get(keys[0]);
      if (v) {
        return Array.isArray(v) ? v[0] : v;
      }
    }
    return "";
  }
  last(k, match = Match.Exact) {
    const keys = this.findKeys(k, match);
    if (keys.length) {
      const v = this.headers.get(keys[0]);
      if (v) {
        return Array.isArray(v) ? v[v.length - 1] : v;
      }
    }
    return "";
  }
  has(k, match = Match.Exact) {
    return this.findKeys(k, match).length > 0;
  }
  set(k, v, match = Match.Exact) {
    this.delete(k, match);
    this.append(k, v, match);
  }
  append(k, v, match = Match.Exact) {
    const ck = canonicalMIMEHeaderKey(k);
    if (match === Match.CanonicalMIME) {
      k = ck;
    }
    const keys = this.findKeys(k, match);
    k = keys.length > 0 ? keys[0] : k;
    const value = _MsgHdrsImpl.validHeaderValue(v);
    let a = this.headers.get(k);
    if (!a) {
      a = [];
      this.headers.set(k, a);
    }
    a.push(value);
  }
  values(k, match = Match.Exact) {
    const buf = [];
    const keys = this.findKeys(k, match);
    keys.forEach((v) => {
      const values = this.headers.get(v);
      if (values) {
        buf.push(...values);
      }
    });
    return buf;
  }
  delete(k, match = Match.Exact) {
    const keys = this.findKeys(k, match);
    keys.forEach((v) => {
      this.headers.delete(v);
    });
  }
  get hasError() {
    return this._code >= 300;
  }
  get status() {
    return `${this._code} ${this._description}`.trim();
  }
  toRecord() {
    const data = {};
    this.keys().forEach((v) => {
      data[v] = this.values(v);
    });
    return data;
  }
  get code() {
    return this._code;
  }
  get description() {
    return this._description;
  }
  static fromRecord(r) {
    const h = new _MsgHdrsImpl();
    for (const k in r) {
      const v = r[k];
      for (const e of Array.isArray(v) ? v : [v]) {
        h.append(k, `${e}`);
      }
    }
    return h;
  }
};

// ../../agent_board/viewer/node_modules/@nats-io/nats-core/lib/esm/muxsubscription.js
var MuxSubscription = class {
  baseInbox;
  reqs;
  constructor() {
    this.reqs = /* @__PURE__ */ new Map();
  }
  size() {
    return this.reqs.size;
  }
  init(prefix) {
    this.baseInbox = `${createInbox(prefix)}.`;
    return this.baseInbox;
  }
  add(r) {
    if (!isNaN(r.received)) {
      r.received = 0;
    }
    this.reqs.set(r.token, r);
  }
  get(token) {
    return this.reqs.get(token);
  }
  cancel(r) {
    this.reqs.delete(r.token);
  }
  getToken(m) {
    const s = m.subject || "";
    if (s.indexOf(this.baseInbox) === 0) {
      return s.substring(this.baseInbox.length);
    }
    return null;
  }
  all() {
    return Array.from(this.reqs.values());
  }
  handleError(isMuxPermissionError, err) {
    if (isMuxPermissionError) {
      this.all().forEach((r) => {
        r.resolver(err, {});
      });
      return true;
    }
    if (err.operation === "publish") {
      const req = this.all().find((s) => {
        return s.requestSubject === err.subject;
      });
      if (req) {
        req.resolver(err, {});
        return true;
      }
    }
    return false;
  }
  dispatcher() {
    return (err, m) => {
      const token = this.getToken(m);
      if (token) {
        const r = this.get(token);
        if (r) {
          if (err === null) {
            err = m?.data?.length === 0 && m.headers?.code === 503 ? new NoRespondersError(r.requestSubject) : null;
          }
          r.resolver(err, m);
        }
      }
    };
  }
  close() {
    const err = new RequestError("connection closed");
    this.reqs.forEach((req) => {
      req.resolver(err, {});
    });
  }
};

// ../../agent_board/viewer/node_modules/@nats-io/nats-core/lib/esm/heartbeats.js
var Heartbeat = class {
  ph;
  interval;
  maxOut;
  timer;
  pendings;
  constructor(ph, interval, maxOut) {
    this.ph = ph;
    this.interval = interval;
    this.maxOut = maxOut;
    this.pendings = [];
  }
  // api to start the heartbeats, since this can be
  // spuriously called from dial, ensure we don't
  // leak timers
  start() {
    this.cancel();
    this._schedule();
  }
  // api for canceling the heartbeats, if stale is
  // true it will initiate a client disconnect
  cancel(stale) {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = void 0;
    }
    this._reset();
    if (stale) {
      this.ph.disconnect();
    }
  }
  _schedule() {
    this.timer = setTimeout(() => {
      this.ph.dispatchStatus({ type: "ping", pendingPings: this.pendings.length + 1 });
      if (this.pendings.length === this.maxOut) {
        this.cancel(true);
        return;
      }
      const ping = deferred();
      this.ph.flush(ping).then(() => {
        this._reset();
      }).catch(() => {
        this.cancel();
      });
      this.pendings.push(ping);
      this._schedule();
    }, this.interval);
  }
  _reset() {
    this.pendings = this.pendings.filter((p) => {
      const d = p;
      d.resolve();
      return false;
    });
  }
};

// ../../agent_board/viewer/node_modules/@nats-io/nats-core/lib/esm/denobuffer.js
var AssertionError = class extends Error {
  constructor(msg) {
    super(msg);
    this.name = "AssertionError";
  }
};
function assert(cond, msg = "Assertion failed.") {
  if (!cond) {
    throw new AssertionError(msg);
  }
}
var MIN_READ = 32 * 1024;
var MAX_SIZE = 2 ** 32 - 2;
function copy(src, dst, off = 0) {
  const r = dst.byteLength - off;
  if (src.byteLength > r) {
    src = src.subarray(0, r);
  }
  dst.set(src, off);
  return src.byteLength;
}
var DenoBuffer = class {
  _buf;
  // contents are the bytes _buf[off : len(_buf)]
  _off;
  // read at _buf[off], write at _buf[_buf.byteLength]
  constructor(ab) {
    this._off = 0;
    if (ab == null) {
      this._buf = new Uint8Array(0);
      return;
    }
    this._buf = new Uint8Array(ab);
  }
  bytes(options = { copy: true }) {
    if (options.copy === false)
      return this._buf.subarray(this._off);
    return this._buf.slice(this._off);
  }
  empty() {
    return this._buf.byteLength <= this._off;
  }
  get length() {
    return this._buf.byteLength - this._off;
  }
  get capacity() {
    return this._buf.buffer.byteLength;
  }
  truncate(n) {
    if (n === 0) {
      this.reset();
      return;
    }
    if (n < 0 || n > this.length) {
      throw Error("bytes.Buffer: truncation out of range");
    }
    this._reslice(this._off + n);
  }
  reset() {
    this._reslice(0);
    this._off = 0;
  }
  _tryGrowByReslice(n) {
    const l = this._buf.byteLength;
    if (n <= this.capacity - l) {
      this._reslice(l + n);
      return l;
    }
    return -1;
  }
  _reslice(len) {
    assert(len <= this._buf.buffer.byteLength);
    this._buf = new Uint8Array(this._buf.buffer, 0, len);
  }
  readByte() {
    const a = new Uint8Array(1);
    if (this.read(a)) {
      return a[0];
    }
    return null;
  }
  read(p) {
    if (this.empty()) {
      this.reset();
      if (p.byteLength === 0) {
        return 0;
      }
      return null;
    }
    const nread = copy(this._buf.subarray(this._off), p);
    this._off += nread;
    return nread;
  }
  writeByte(n) {
    return this.write(Uint8Array.of(n));
  }
  writeString(s) {
    return this.write(TE.encode(s));
  }
  write(p) {
    const m = this._grow(p.byteLength);
    return copy(p, this._buf, m);
  }
  _grow(n) {
    const m = this.length;
    if (m === 0 && this._off !== 0) {
      this.reset();
    }
    const i = this._tryGrowByReslice(n);
    if (i >= 0) {
      return i;
    }
    const c = this.capacity;
    if (n <= Math.floor(c / 2) - m) {
      copy(this._buf.subarray(this._off), this._buf);
    } else if (c + n > MAX_SIZE) {
      throw new Error("The buffer cannot be grown beyond the maximum size.");
    } else {
      const buf = new Uint8Array(Math.min(2 * c + n, MAX_SIZE));
      copy(this._buf.subarray(this._off), buf);
      this._buf = buf;
    }
    this._off = 0;
    this._reslice(Math.min(m + n, MAX_SIZE));
    return m;
  }
  grow(n) {
    if (n < 0) {
      throw Error("Buffer._grow: negative count");
    }
    const m = this._grow(n);
    this._reslice(m);
  }
  readFrom(r) {
    let n = 0;
    const tmp = new Uint8Array(MIN_READ);
    while (true) {
      const shouldGrow = this.capacity - this.length < MIN_READ;
      const buf = shouldGrow ? tmp : new Uint8Array(this._buf.buffer, this.length);
      const nread = r.read(buf);
      if (nread === null) {
        return n;
      }
      if (shouldGrow)
        this.write(buf.subarray(0, nread));
      else
        this._reslice(this.length + nread);
      n += nread;
    }
  }
};

// ../../agent_board/viewer/node_modules/@nats-io/nats-core/lib/esm/parser.js
var Kind = {
  OK: 0,
  ERR: 1,
  MSG: 2,
  INFO: 3,
  PING: 4,
  PONG: 5
};
function newMsgArg() {
  const ma = {};
  ma.sid = -1;
  ma.hdr = -1;
  ma.size = -1;
  return ma;
}
var ASCII_0 = 48;
var ASCII_9 = 57;
var MAX_64MB = 64 * 1024 * 1024;
var Parser = class {
  dispatcher;
  state;
  as;
  drop;
  hdr;
  ma;
  argBuf;
  msgBuf;
  constructor(dispatcher) {
    this.dispatcher = dispatcher;
    this.state = State.OP_START;
    this.as = 0;
    this.drop = 0;
    this.hdr = 0;
  }
  parse(buf) {
    let i;
    for (i = 0; i < buf.length; i++) {
      const b = buf[i];
      switch (this.state) {
        case State.OP_START:
          switch (b) {
            case cc.M:
            case cc.m:
              this.state = State.OP_M;
              this.hdr = -1;
              this.ma = newMsgArg();
              break;
            case cc.H:
            case cc.h:
              this.state = State.OP_H;
              this.hdr = 0;
              this.ma = newMsgArg();
              break;
            case cc.P:
            case cc.p:
              this.state = State.OP_P;
              break;
            case cc.PLUS:
              this.state = State.OP_PLUS;
              break;
            case cc.MINUS:
              this.state = State.OP_MINUS;
              break;
            case cc.I:
            case cc.i:
              this.state = State.OP_I;
              break;
            default:
              throw this.fail(buf.subarray(i));
          }
          break;
        case State.OP_H:
          switch (b) {
            case cc.M:
            case cc.m:
              this.state = State.OP_M;
              break;
            default:
              throw this.fail(buf.subarray(i));
          }
          break;
        case State.OP_M:
          switch (b) {
            case cc.S:
            case cc.s:
              this.state = State.OP_MS;
              break;
            default:
              throw this.fail(buf.subarray(i));
          }
          break;
        case State.OP_MS:
          switch (b) {
            case cc.G:
            case cc.g:
              this.state = State.OP_MSG;
              break;
            default:
              throw this.fail(buf.subarray(i));
          }
          break;
        case State.OP_MSG:
          switch (b) {
            case cc.SPACE:
            case cc.TAB:
              this.state = State.OP_MSG_SPC;
              break;
            default:
              throw this.fail(buf.subarray(i));
          }
          break;
        case State.OP_MSG_SPC:
          switch (b) {
            case cc.SPACE:
            case cc.TAB:
              continue;
            default:
              this.state = State.MSG_ARG;
              this.as = i;
          }
          break;
        case State.MSG_ARG:
          switch (b) {
            case cc.CR:
              this.drop = 1;
              break;
            case cc.NL: {
              const arg = this.argBuf ? this.argBuf.bytes() : buf.subarray(this.as, i - this.drop);
              this.processMsgArgs(arg);
              this.drop = 0;
              this.as = i + 1;
              this.state = State.MSG_PAYLOAD;
              i = this.as + this.ma.size - 1;
              break;
            }
            default:
              if (this.argBuf) {
                this.argBuf.writeByte(b);
              }
          }
          break;
        case State.MSG_PAYLOAD:
          if (this.msgBuf) {
            if (this.msgBuf.length >= this.ma.size) {
              const data = this.msgBuf.bytes({ copy: false });
              this.dispatcher.push({ kind: Kind.MSG, msg: this.ma, data });
              this.argBuf = void 0;
              this.msgBuf = void 0;
              this.state = State.MSG_END;
            } else {
              let toCopy = this.ma.size - this.msgBuf.length;
              const avail = buf.length - i;
              if (avail < toCopy) {
                toCopy = avail;
              }
              if (toCopy > 0) {
                this.msgBuf.write(buf.subarray(i, i + toCopy));
                i = i + toCopy - 1;
              } else {
                this.msgBuf.writeByte(b);
              }
            }
          } else if (i - this.as >= this.ma.size) {
            this.dispatcher.push({ kind: Kind.MSG, msg: this.ma, data: buf.subarray(this.as, i) });
            this.argBuf = void 0;
            this.msgBuf = void 0;
            this.state = State.MSG_END;
          }
          break;
        case State.MSG_END:
          switch (b) {
            case cc.NL:
              this.drop = 0;
              this.as = i + 1;
              this.state = State.OP_START;
              break;
            default:
              continue;
          }
          break;
        case State.OP_PLUS:
          switch (b) {
            case cc.O:
            case cc.o:
              this.state = State.OP_PLUS_O;
              break;
            default:
              throw this.fail(buf.subarray(i));
          }
          break;
        case State.OP_PLUS_O:
          switch (b) {
            case cc.K:
            case cc.k:
              this.state = State.OP_PLUS_OK;
              break;
            default:
              throw this.fail(buf.subarray(i));
          }
          break;
        case State.OP_PLUS_OK:
          switch (b) {
            case cc.NL:
              this.dispatcher.push({ kind: Kind.OK });
              this.drop = 0;
              this.state = State.OP_START;
              break;
          }
          break;
        case State.OP_MINUS:
          switch (b) {
            case cc.E:
            case cc.e:
              this.state = State.OP_MINUS_E;
              break;
            default:
              throw this.fail(buf.subarray(i));
          }
          break;
        case State.OP_MINUS_E:
          switch (b) {
            case cc.R:
            case cc.r:
              this.state = State.OP_MINUS_ER;
              break;
            default:
              throw this.fail(buf.subarray(i));
          }
          break;
        case State.OP_MINUS_ER:
          switch (b) {
            case cc.R:
            case cc.r:
              this.state = State.OP_MINUS_ERR;
              break;
            default:
              throw this.fail(buf.subarray(i));
          }
          break;
        case State.OP_MINUS_ERR:
          switch (b) {
            case cc.SPACE:
            case cc.TAB:
              this.state = State.OP_MINUS_ERR_SPC;
              break;
            default:
              throw this.fail(buf.subarray(i));
          }
          break;
        case State.OP_MINUS_ERR_SPC:
          switch (b) {
            case cc.SPACE:
            case cc.TAB:
              continue;
            default:
              this.state = State.MINUS_ERR_ARG;
              this.as = i;
          }
          break;
        case State.MINUS_ERR_ARG:
          switch (b) {
            case cc.CR:
              this.drop = 1;
              break;
            case cc.NL: {
              let arg;
              if (this.argBuf) {
                arg = this.argBuf.bytes();
                this.argBuf = void 0;
              } else {
                arg = buf.subarray(this.as, i - this.drop);
              }
              this.dispatcher.push({ kind: Kind.ERR, data: arg });
              this.drop = 0;
              this.as = i + 1;
              this.state = State.OP_START;
              break;
            }
            default:
              if (this.argBuf) {
                this.argBuf.write(Uint8Array.of(b));
              }
          }
          break;
        case State.OP_P:
          switch (b) {
            case cc.I:
            case cc.i:
              this.state = State.OP_PI;
              break;
            case cc.O:
            case cc.o:
              this.state = State.OP_PO;
              break;
            default:
              throw this.fail(buf.subarray(i));
          }
          break;
        case State.OP_PO:
          switch (b) {
            case cc.N:
            case cc.n:
              this.state = State.OP_PON;
              break;
            default:
              throw this.fail(buf.subarray(i));
          }
          break;
        case State.OP_PON:
          switch (b) {
            case cc.G:
            case cc.g:
              this.state = State.OP_PONG;
              break;
            default:
              throw this.fail(buf.subarray(i));
          }
          break;
        case State.OP_PONG:
          switch (b) {
            case cc.NL:
              this.dispatcher.push({ kind: Kind.PONG });
              this.drop = 0;
              this.state = State.OP_START;
              break;
          }
          break;
        case State.OP_PI:
          switch (b) {
            case cc.N:
            case cc.n:
              this.state = State.OP_PIN;
              break;
            default:
              throw this.fail(buf.subarray(i));
          }
          break;
        case State.OP_PIN:
          switch (b) {
            case cc.G:
            case cc.g:
              this.state = State.OP_PING;
              break;
            default:
              throw this.fail(buf.subarray(i));
          }
          break;
        case State.OP_PING:
          switch (b) {
            case cc.NL:
              this.dispatcher.push({ kind: Kind.PING });
              this.drop = 0;
              this.state = State.OP_START;
              break;
          }
          break;
        case State.OP_I:
          switch (b) {
            case cc.N:
            case cc.n:
              this.state = State.OP_IN;
              break;
            default:
              throw this.fail(buf.subarray(i));
          }
          break;
        case State.OP_IN:
          switch (b) {
            case cc.F:
            case cc.f:
              this.state = State.OP_INF;
              break;
            default:
              throw this.fail(buf.subarray(i));
          }
          break;
        case State.OP_INF:
          switch (b) {
            case cc.O:
            case cc.o:
              this.state = State.OP_INFO;
              break;
            default:
              throw this.fail(buf.subarray(i));
          }
          break;
        case State.OP_INFO:
          switch (b) {
            case cc.SPACE:
            case cc.TAB:
              this.state = State.OP_INFO_SPC;
              break;
            default:
              throw this.fail(buf.subarray(i));
          }
          break;
        case State.OP_INFO_SPC:
          switch (b) {
            case cc.SPACE:
            case cc.TAB:
              continue;
            default:
              this.state = State.INFO_ARG;
              this.as = i;
          }
          break;
        case State.INFO_ARG:
          switch (b) {
            case cc.CR:
              this.drop = 1;
              break;
            case cc.NL: {
              let arg;
              if (this.argBuf) {
                arg = this.argBuf.bytes();
                this.argBuf = void 0;
              } else {
                arg = buf.subarray(this.as, i - this.drop);
              }
              this.dispatcher.push({ kind: Kind.INFO, data: arg });
              this.drop = 0;
              this.as = i + 1;
              this.state = State.OP_START;
              break;
            }
            default:
              if (this.argBuf) {
                this.argBuf.writeByte(b);
              }
          }
          break;
        default:
          throw this.fail(buf.subarray(i));
      }
    }
    if ((this.state === State.MSG_ARG || this.state === State.MINUS_ERR_ARG || this.state === State.INFO_ARG) && !this.argBuf) {
      this.argBuf = new DenoBuffer(buf.subarray(this.as, i - this.drop));
    }
    if (this.state === State.MSG_PAYLOAD && !this.msgBuf) {
      if (!this.argBuf) {
        this.cloneMsgArg();
      }
      this.msgBuf = new DenoBuffer(buf.subarray(this.as));
    }
  }
  cloneMsgArg() {
    const s = this.ma.subject.length;
    const r = this.ma.reply ? this.ma.reply.length : 0;
    const buf = new Uint8Array(s + r);
    buf.set(this.ma.subject);
    if (this.ma.reply) {
      buf.set(this.ma.reply, s);
    }
    this.argBuf = new DenoBuffer(buf);
    this.ma.subject = buf.subarray(0, s);
    if (this.ma.reply) {
      this.ma.reply = buf.subarray(s);
    }
  }
  processMsgArgs(arg) {
    if (this.hdr >= 0) {
      return this.processHeaderMsgArgs(arg);
    }
    const args = [];
    let start = -1;
    for (let i = 0; i < arg.length; i++) {
      const b = arg[i];
      switch (b) {
        case cc.SPACE:
        case cc.TAB:
        case cc.CR:
        case cc.NL:
          if (start >= 0) {
            args.push(arg.subarray(start, i));
            start = -1;
          }
          break;
        default:
          if (start < 0) {
            start = i;
          }
      }
    }
    if (start >= 0) {
      args.push(arg.subarray(start));
    }
    switch (args.length) {
      case 3:
        this.ma.subject = args[0];
        this.ma.sid = this.protoParseInt(args[1]);
        this.ma.reply = void 0;
        this.ma.size = this.protoParseInt(args[2], MAX_64MB);
        break;
      case 4:
        this.ma.subject = args[0];
        this.ma.sid = this.protoParseInt(args[1]);
        this.ma.reply = args[2];
        this.ma.size = this.protoParseInt(args[3], MAX_64MB);
        break;
      default:
        throw this.fail(arg, "processMsgArgs Parse Error");
    }
    if (this.ma.sid < 0) {
      throw this.fail(arg, "processMsgArgs Bad or Missing Sid Error");
    }
    if (this.ma.size < 0) {
      throw this.fail(arg, "processMsgArgs Bad or Missing Size Error");
    }
  }
  fail(data, label = "") {
    if (!label) {
      label = `parse error [${this.state}]`;
    } else {
      label = `${label} [${this.state}]`;
    }
    return new Error(`${label}: ${TD.decode(data)}`);
  }
  processHeaderMsgArgs(arg) {
    const args = [];
    let start = -1;
    for (let i = 0; i < arg.length; i++) {
      const b = arg[i];
      switch (b) {
        case cc.SPACE:
        case cc.TAB:
        case cc.CR:
        case cc.NL:
          if (start >= 0) {
            args.push(arg.subarray(start, i));
            start = -1;
          }
          break;
        default:
          if (start < 0) {
            start = i;
          }
      }
    }
    if (start >= 0) {
      args.push(arg.subarray(start));
    }
    switch (args.length) {
      case 4:
        this.ma.subject = args[0];
        this.ma.sid = this.protoParseInt(args[1]);
        this.ma.reply = void 0;
        this.ma.hdr = this.protoParseInt(args[2], MAX_64MB);
        this.ma.size = this.protoParseInt(args[3], MAX_64MB);
        break;
      case 5:
        this.ma.subject = args[0];
        this.ma.sid = this.protoParseInt(args[1]);
        this.ma.reply = args[2];
        this.ma.hdr = this.protoParseInt(args[3], MAX_64MB);
        this.ma.size = this.protoParseInt(args[4], MAX_64MB);
        break;
      default:
        throw this.fail(arg, "processHeaderMsgArgs Parse Error");
    }
    if (this.ma.sid < 0) {
      throw this.fail(arg, "processHeaderMsgArgs Bad or Missing Sid Error");
    }
    if (this.ma.hdr < 0 || this.ma.hdr > this.ma.size) {
      throw this.fail(arg, "processHeaderMsgArgs Bad or Missing Header Size Error");
    }
    if (this.ma.size < 0) {
      throw this.fail(arg, "processHeaderMsgArgs Bad or Missing Size Error");
    }
  }
  protoParseInt(a, max) {
    if (a.length === 0 || a.length > 15) {
      return -1;
    }
    let n = 0;
    for (let i = 0; i < a.length; i++) {
      if (a[i] < ASCII_0 || a[i] > ASCII_9) {
        return -1;
      }
      n = n * 10 + (a[i] - ASCII_0);
    }
    return max !== void 0 && n > max ? -1 : n;
  }
};
var State = {
  OP_START: 0,
  OP_PLUS: 1,
  OP_PLUS_O: 2,
  OP_PLUS_OK: 3,
  OP_MINUS: 4,
  OP_MINUS_E: 5,
  OP_MINUS_ER: 6,
  OP_MINUS_ERR: 7,
  OP_MINUS_ERR_SPC: 8,
  MINUS_ERR_ARG: 9,
  OP_M: 10,
  OP_MS: 11,
  OP_MSG: 12,
  OP_MSG_SPC: 13,
  MSG_ARG: 14,
  MSG_PAYLOAD: 15,
  MSG_END: 16,
  OP_H: 17,
  OP_P: 18,
  OP_PI: 19,
  OP_PIN: 20,
  OP_PING: 21,
  OP_PO: 22,
  OP_PON: 23,
  OP_PONG: 24,
  OP_I: 25,
  OP_IN: 26,
  OP_INF: 27,
  OP_INFO: 28,
  OP_INFO_SPC: 29,
  INFO_ARG: 30
};
var cc = {
  CR: "\r".charCodeAt(0),
  E: "E".charCodeAt(0),
  e: "e".charCodeAt(0),
  F: "F".charCodeAt(0),
  f: "f".charCodeAt(0),
  G: "G".charCodeAt(0),
  g: "g".charCodeAt(0),
  H: "H".charCodeAt(0),
  h: "h".charCodeAt(0),
  I: "I".charCodeAt(0),
  i: "i".charCodeAt(0),
  K: "K".charCodeAt(0),
  k: "k".charCodeAt(0),
  M: "M".charCodeAt(0),
  m: "m".charCodeAt(0),
  MINUS: "-".charCodeAt(0),
  N: "N".charCodeAt(0),
  n: "n".charCodeAt(0),
  NL: "\n".charCodeAt(0),
  O: "O".charCodeAt(0),
  o: "o".charCodeAt(0),
  P: "P".charCodeAt(0),
  p: "p".charCodeAt(0),
  PLUS: "+".charCodeAt(0),
  R: "R".charCodeAt(0),
  r: "r".charCodeAt(0),
  S: "S".charCodeAt(0),
  s: "s".charCodeAt(0),
  SPACE: " ".charCodeAt(0),
  TAB: "	".charCodeAt(0)
};

// ../../agent_board/viewer/node_modules/@nats-io/nats-core/lib/esm/msg.js
var MsgImpl = class {
  _headers;
  _msg;
  _rdata;
  _reply;
  _subject;
  publisher;
  constructor(msg, data, publisher) {
    this._msg = msg;
    this._rdata = data;
    this.publisher = publisher;
  }
  get subject() {
    if (this._subject) {
      return this._subject;
    }
    this._subject = TD.decode(this._msg.subject);
    return this._subject;
  }
  get reply() {
    if (this._reply) {
      return this._reply;
    }
    this._reply = TD.decode(this._msg.reply);
    return this._reply;
  }
  get sid() {
    return this._msg.sid;
  }
  get headers() {
    if (this._msg.hdr > -1 && !this._headers) {
      const buf = this._rdata.subarray(0, this._msg.hdr);
      this._headers = MsgHdrsImpl.decode(buf);
    }
    return this._headers;
  }
  get data() {
    if (!this._rdata) {
      return new Uint8Array(0);
    }
    return this._msg.hdr > -1 ? this._rdata.subarray(this._msg.hdr) : this._rdata;
  }
  // eslint-ignore-next-line @typescript-eslint/no-explicit-any
  respond(data = Empty, opts) {
    if (this.reply) {
      this.publisher.publish(this.reply, data, opts);
      return true;
    }
    return false;
  }
  respondRequest(data = Empty, opts = {}) {
    if (!this.reply) {
      return Promise.reject(InvalidArgumentError.format("reply", "is required"));
    }
    return this.publisher.pubRequest(this.reply, data, {
      timeout: opts.timeout || 2e3,
      headers: opts.headers,
      traceDestination: opts.traceDestination,
      traceOnly: opts.traceOnly
    });
  }
  size() {
    const subj = this._msg.subject.length;
    const reply = this._msg.reply?.length || 0;
    const payloadAndHeaders = this._msg.size === -1 ? 0 : this._msg.size;
    return subj + reply + payloadAndHeaders;
  }
  json(reviver) {
    return JSON.parse(this.string(), reviver);
  }
  string() {
    return TD.decode(this.data);
  }
  requestInfo() {
    const v = this.headers?.get("Nats-Request-Info");
    if (v) {
      return JSON.parse(v, function(key, value) {
        if ((key === "start" || key === "stop") && value !== "") {
          return new Date(Date.parse(value));
        }
        return value;
      });
    }
    return null;
  }
};

// ../../agent_board/viewer/node_modules/@nats-io/nats-core/lib/esm/semver.js
function parseSemVer(s = "") {
  const m = s.match(/(\d+).(\d+).(\d+)/);
  if (m) {
    return {
      major: parseInt(m[1]),
      minor: parseInt(m[2]),
      micro: parseInt(m[3])
    };
  }
  throw new Error(`'${s}' is not a semver value`);
}
function compare(a, b) {
  if (a.major < b.major)
    return -1;
  if (a.major > b.major)
    return 1;
  if (a.minor < b.minor)
    return -1;
  if (a.minor > b.minor)
    return 1;
  if (a.micro < b.micro)
    return -1;
  if (a.micro > b.micro)
    return 1;
  return 0;
}
var Feature = {
  JS_KV: "js_kv",
  JS_OBJECTSTORE: "js_objectstore",
  JS_PULL_MAX_BYTES: "js_pull_max_bytes",
  JS_NEW_CONSUMER_CREATE_API: "js_new_consumer_create",
  JS_ALLOW_DIRECT: "js_allow_direct",
  JS_MULTIPLE_CONSUMER_FILTER: "js_multiple_consumer_filter",
  JS_SIMPLIFICATION: "js_simplification",
  JS_STREAM_CONSUMER_METADATA: "js_stream_consumer_metadata",
  JS_CONSUMER_FILTER_SUBJECTS: "js_consumer_filter_subjects",
  JS_STREAM_FIRST_SEQ: "js_stream_first_seq",
  JS_STREAM_SUBJECT_TRANSFORM: "js_stream_subject_transform",
  JS_STREAM_SOURCE_SUBJECT_TRANSFORM: "js_stream_source_subject_transform",
  JS_STREAM_COMPRESSION: "js_stream_compression",
  JS_DEFAULT_CONSUMER_LIMITS: "js_default_consumer_limits",
  JS_BATCH_DIRECT_GET: "js_batch_direct_get",
  JS_PRIORITY_GROUPS: "js_priority_groups",
  JS_CONSUMER_RESET: "js_consumer_reset"
};
var Features = class {
  server;
  features;
  disabled;
  constructor(v) {
    this.features = /* @__PURE__ */ new Map();
    this.disabled = [];
    this.update(v);
  }
  /**
   * Removes all disabled entries
   */
  resetDisabled() {
    this.disabled.length = 0;
    this.update(this.server);
  }
  /**
   * Disables a particular feature.
   * @param f
   */
  disable(f) {
    this.disabled.push(f);
    this.update(this.server);
  }
  isDisabled(f) {
    return this.disabled.indexOf(f) !== -1;
  }
  update(v) {
    if (typeof v === "string") {
      v = parseSemVer(v);
    }
    this.server = v;
    this.set(Feature.JS_KV, "2.6.2");
    this.set(Feature.JS_OBJECTSTORE, "2.6.3");
    this.set(Feature.JS_PULL_MAX_BYTES, "2.8.3");
    this.set(Feature.JS_NEW_CONSUMER_CREATE_API, "2.9.0");
    this.set(Feature.JS_ALLOW_DIRECT, "2.9.0");
    this.set(Feature.JS_MULTIPLE_CONSUMER_FILTER, "2.10.0");
    this.set(Feature.JS_SIMPLIFICATION, "2.9.4");
    this.set(Feature.JS_STREAM_CONSUMER_METADATA, "2.10.0");
    this.set(Feature.JS_CONSUMER_FILTER_SUBJECTS, "2.10.0");
    this.set(Feature.JS_STREAM_FIRST_SEQ, "2.10.0");
    this.set(Feature.JS_STREAM_SUBJECT_TRANSFORM, "2.10.0");
    this.set(Feature.JS_STREAM_SOURCE_SUBJECT_TRANSFORM, "2.10.0");
    this.set(Feature.JS_STREAM_COMPRESSION, "2.10.0");
    this.set(Feature.JS_DEFAULT_CONSUMER_LIMITS, "2.10.0");
    this.set(Feature.JS_BATCH_DIRECT_GET, "2.11.0");
    this.set(Feature.JS_PRIORITY_GROUPS, "2.11.0");
    this.set(Feature.JS_CONSUMER_RESET, "2.14.0");
    this.disabled.forEach((f) => {
      this.features.delete(f);
    });
  }
  /**
   * Register a feature that requires a particular server version.
   * @param f
   * @param requires
   */
  set(f, requires) {
    this.features.set(f, {
      min: requires,
      ok: compare(this.server, parseSemVer(requires)) >= 0
    });
  }
  /**
   * Returns whether the feature is available and the min server
   * version that supports it.
   * @param f
   */
  get(f) {
    return this.features.get(f) || { min: "unknown", ok: false };
  }
  /**
   * Returns true if the feature is supported
   * @param f
   */
  supports(f) {
    return this.get(f)?.ok || false;
  }
  /**
   * Returns true if the server is at least the specified version
   * @param v
   */
  require(v) {
    if (typeof v === "string") {
      v = parseSemVer(v);
    }
    return compare(this.server, v) >= 0;
  }
};

// ../../agent_board/viewer/node_modules/@nats-io/nats-core/lib/esm/authenticator.js
function isAsyncAuth(a) {
  return typeof a?.then === "function";
}
function multiAuthenticator(authenticators) {
  return (nonce, signal) => {
    const results = [];
    try {
      authenticators.forEach((a) => results.push(a(nonce, signal)));
    } catch (err) {
      results.filter(isAsyncAuth).forEach((p) => p.catch(() => {
      }));
      throw err;
    }
    const merge = (all) => {
      let auth = {};
      all.forEach((args) => {
        auth = Object.assign(auth, args || {});
      });
      return auth;
    };
    return results.some(isAsyncAuth) ? Promise.all(results).then(merge) : merge(results);
  };
}
function noAuthFn() {
  return () => {
    return;
  };
}
function usernamePasswordAuthenticator(user, pass) {
  return () => {
    const u = typeof user === "function" ? user() : user;
    const p = typeof pass === "function" ? pass() : pass;
    return { user: u, pass: p };
  };
}
function tokenAuthenticator(token) {
  return () => {
    const auth_token = typeof token === "function" ? token() : token;
    return { auth_token };
  };
}

// ../../agent_board/viewer/node_modules/@nats-io/nats-core/lib/esm/options.js
var DEFAULT_MAX_RECONNECT_ATTEMPTS = 10;
var DEFAULT_JITTER = 100;
var DEFAULT_JITTER_TLS = 1e3;
var DEFAULT_PING_INTERVAL = 2 * 60 * 1e3;
var DEFAULT_MAX_PING_OUT = 2;
var DEFAULT_RECONNECT_TIME_WAIT = 2 * 1e3;
var DEFAULT_CONNECT_TIMEOUT = 20 * 1e3;
function defaultOptions() {
  return {
    maxPingOut: DEFAULT_MAX_PING_OUT,
    maxReconnectAttempts: DEFAULT_MAX_RECONNECT_ATTEMPTS,
    noRandomize: false,
    pedantic: false,
    pingInterval: DEFAULT_PING_INTERVAL,
    reconnect: true,
    reconnectJitter: DEFAULT_JITTER,
    reconnectJitterTLS: DEFAULT_JITTER_TLS,
    reconnectTimeWait: DEFAULT_RECONNECT_TIME_WAIT,
    timeout: DEFAULT_CONNECT_TIMEOUT,
    tls: void 0,
    verbose: false,
    waitOnFirstConnect: false,
    ignoreAuthErrorAbort: false
  };
}
function buildAuthenticator(opts) {
  const buf = [];
  if (typeof opts.authenticator === "function") {
    buf.push(opts.authenticator);
  }
  if (Array.isArray(opts.authenticator)) {
    buf.push(...opts.authenticator);
  }
  if (opts.token) {
    buf.push(tokenAuthenticator(opts.token));
  }
  if (opts.user) {
    buf.push(usernamePasswordAuthenticator(opts.user, opts.pass));
  }
  return buf.length === 0 ? noAuthFn() : multiAuthenticator(buf);
}
function parseOptions(opts) {
  const dhp = `${DEFAULT_HOST}:${defaultPort()}`;
  opts = opts || { servers: [dhp] };
  opts.servers = opts.servers || [];
  if (typeof opts.servers === "string") {
    opts.servers = [opts.servers];
  }
  if (opts.servers.length > 0 && opts.port) {
    throw InvalidArgumentError.format(["servers", "port"], "are mutually exclusive");
  }
  if (opts.servers.length === 0 && opts.port) {
    opts.servers = [`${DEFAULT_HOST}:${opts.port}`];
  }
  if (opts.servers && opts.servers.length === 0) {
    opts.servers = [dhp];
  }
  const options = extend(defaultOptions(), opts);
  if (options.timeout === void 0 || options.timeout === 0) {
    options.timeout = DEFAULT_CONNECT_TIMEOUT;
  }
  if (typeof options.timeout !== "number" || !Number.isFinite(options.timeout) || options.timeout < 0) {
    throw InvalidArgumentError.format("timeout", "must be a positive number");
  }
  options.authenticator = buildAuthenticator(options);
  ["reconnectDelayHandler", "authenticator"].forEach((n) => {
    if (options[n] && typeof options[n] !== "function") {
      throw TypeError(`'${n}' must be a function`);
    }
  });
  if (!options.reconnectDelayHandler) {
    options.reconnectDelayHandler = () => {
      let extra = options.tls ? options.reconnectJitterTLS : options.reconnectJitter;
      if (extra) {
        extra++;
        extra = Math.floor(Math.random() * extra);
      }
      return options.reconnectTimeWait + extra;
    };
  }
  if (options.inboxPrefix) {
    createInbox(options.inboxPrefix);
  }
  if (options.resolve === void 0) {
    options.resolve = typeof getResolveFn() === "function";
  }
  if (options.resolve) {
    if (typeof getResolveFn() !== "function") {
      throw InvalidArgumentError.format("resolve", "is not supported in the current runtime");
    }
  }
  return options;
}
function checkOptions(info, options) {
  const { proto, tls_required: tlsRequired, tls_available: tlsAvailable } = info;
  if ((proto === void 0 || proto < 1) && options.noEcho) {
    throw new errors.ConnectionError(`server does not support 'noEcho'`);
  }
  const tls = tlsRequired || tlsAvailable || false;
  if (options.tls && !tls) {
    throw new errors.ConnectionError(`server does not support 'tls'`);
  }
}

// ../../agent_board/viewer/node_modules/@nats-io/nats-core/lib/esm/request.js
var BaseRequest = class {
  token;
  received;
  ctx;
  requestSubject;
  mux;
  constructor(mux, requestSubject, asyncTraces = true) {
    this.mux = mux;
    this.requestSubject = requestSubject;
    this.received = 0;
    this.token = randomToken();
    if (asyncTraces) {
      this.ctx = new RequestError();
    }
  }
};
function stallTimeout(opts) {
  if (typeof opts.stall === "number" && opts.stall > 0) {
    return opts.stall;
  }
  return opts.strategy === "stall" ? 300 : 0;
}
function requestManyStrategy(opts) {
  const strategy = opts.strategy;
  if (typeof strategy === "function") {
    return guard([strategy]);
  }
  if (Array.isArray(strategy)) {
    return guard(strategy);
  }
  switch (strategy) {
    case "count": {
      let max = typeof opts.maxMessages === "number" && opts.maxMessages > 0 ? opts.maxMessages : -1;
      return () => {
        max--;
        return max !== 0;
      };
    }
    case "sentinel":
      return (msg) => msg.data.length > 0;
    default:
      return () => true;
  }
}
function guard(fns) {
  return (msg) => {
    for (const fn of fns) {
      let r;
      try {
        r = fn(msg);
      } catch (err) {
        return ensureError("request many strategy", err);
      }
      if (r === false || r instanceof Error) {
        return r;
      }
    }
    return true;
  };
}
var TimerEnder = class {
  ms;
  mode;
  err;
  timer;
  end;
  constructor(ms, mode, err) {
    this.ms = ms;
    this.mode = mode;
    this.err = err;
  }
  start(end) {
    this.end = end;
    if (this.mode !== "stall") {
      this.arm();
    }
  }
  msg() {
    if (this.mode === "first") {
      this.stop();
    } else if (this.mode === "stall") {
      this.arm();
    }
    return true;
  }
  arm() {
    this.stop();
    this.timer = setTimeout(() => {
      this.end(this.err?.());
    }, this.ms);
  }
  stop() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = void 0;
    }
  }
};
var CheckEnder = class {
  fn;
  constructor(fn) {
    this.fn = fn;
  }
  start() {
  }
  msg(m) {
    return this.fn(m);
  }
  stop() {
  }
};
var RequestManyEnd = class {
  enders;
  done;
  onEnd;
  constructor(opts, onEnd, asyncTraces = true) {
    this.onEnd = onEnd;
    this.done = false;
    this.enders = [];
    const maxWait = opts.maxWait ?? 1e3;
    if (Number.isFinite(maxWait)) {
      this.enders.push(new TimerEnder(maxWait, "max"));
    }
    if (typeof opts.timeout === "number" && opts.timeout > 0) {
      const err = asyncTraces ? new TimeoutError() : void 0;
      this.enders.push(new TimerEnder(opts.timeout, "first", () => err || new TimeoutError()));
    }
    const stall = stallTimeout(opts);
    if (stall && stall < maxWait) {
      this.enders.push(new TimerEnder(stall, "stall"));
    }
    this.enders.push(new CheckEnder(requestManyStrategy(opts)));
  }
  start() {
    for (const e of this.enders) {
      e.start((err) => this.end(err));
    }
  }
  msg(m) {
    for (const e of this.enders) {
      if (this.done) {
        return;
      }
      const r = e.msg(m);
      if (r !== true) {
        this.end(r === false ? void 0 : r);
        return;
      }
    }
  }
  end(err) {
    if (this.done) {
      return;
    }
    this.stop();
    this.onEnd(err);
  }
  stop() {
    this.done = true;
    for (const e of this.enders) {
      e.stop();
    }
  }
};
var RequestMany = class extends BaseRequest {
  callback;
  done;
  end;
  opts;
  noResponders;
  constructor(mux, requestSubject, opts = { maxWait: 1e3 }, asyncTraces = true) {
    super(mux, requestSubject, asyncTraces);
    if (this.ctx) {
      this.noResponders = new NoRespondersError(requestSubject);
    }
    this.opts = opts;
    if (typeof this.opts.callback !== "function") {
      throw new TypeError("callback must be a function");
    }
    this.callback = this.opts.callback;
    this.done = deferred();
    this.done.then(() => {
      this.callback(null, null);
    });
    this.end = new RequestManyEnd(opts, (err) => {
      this.cancel(err);
    }, asyncTraces);
    this.end.start();
  }
  cancel(err) {
    if (err) {
      this.callback(err, null);
    }
    this.end.stop();
    this.mux.cancel(this);
    this.done.resolve();
  }
  resolver(err, msg) {
    if (err) {
      if (err instanceof NoRespondersError && this.noResponders) {
        err = this.noResponders;
      }
      this.cancel(err);
    } else {
      this.callback(null, msg);
      this.end.msg(msg);
    }
  }
};
var RequestOne = class extends BaseRequest {
  deferred;
  timer;
  constructor(mux, requestSubject, opts = { timeout: 1e3 }, asyncTraces = true) {
    super(mux, requestSubject, asyncTraces);
    this.deferred = deferred();
    this.timer = timeout(opts.timeout, asyncTraces);
  }
  resolver(err, msg) {
    if (this.timer) {
      this.timer.cancel();
    }
    if (err) {
      if (!(err instanceof TimeoutError)) {
        if (this.ctx) {
          this.ctx.message = err.message;
          this.ctx.cause = err;
          err = this.ctx;
        } else {
          err = new errors.RequestError(err.message, { cause: err });
        }
      }
      this.deferred.reject(err);
    } else {
      this.deferred.resolve(msg);
    }
    this.cleanup();
  }
  // stops the timer and drops the request from the mux. unlike cancel(), it
  // doesn't reject the deferred, so no error is built when nothing could
  // see it: after a reply, or after the request already timed out
  cleanup() {
    if (this.timer) {
      this.timer.cancel();
    }
    this.mux.cancel(this);
  }
  cancel(err) {
    this.cleanup();
    this.deferred.reject(err ? err : new RequestError("cancelled"));
  }
};

// ../../agent_board/viewer/node_modules/@nats-io/nats-core/lib/esm/protocol.js
var FLUSH_THRESHOLD = 1024 * 32;
var INFO = /^INFO\s+([^\r\n]+)\r\n/i;
var PONG_CMD = encode("PONG\r\n");
var PING_CMD = encode("PING\r\n");
var DEFAULT_CLOSE_TIMEOUT = 2e3;
var ERR_RECONNECT_HANDLER_FAILED = "client option reconnectToServer handler failed";
var ERR_RECONNECT_HANDLER_NOT_IN_POOL = "returned server is not in the pool";
function isDelayedServer(x) {
  return x !== null && typeof x === "object" && "server" in x && "delay" in x;
}
var Connect = class {
  echo;
  no_responders;
  protocol;
  verbose;
  pedantic;
  jwt;
  nkey;
  sig;
  user;
  pass;
  auth_token;
  tls_required;
  name;
  lang;
  version;
  headers;
  constructor(transport, opts, auth) {
    this.protocol = 1;
    this.version = transport.version;
    this.lang = transport.lang;
    this.echo = opts.noEcho ? false : void 0;
    this.verbose = opts.verbose;
    this.pedantic = opts.pedantic;
    this.tls_required = opts.tls ? true : void 0;
    this.name = opts.name;
    extend(this, auth || {});
  }
};
var SlowNotifier = class {
  slow;
  cb;
  notified;
  constructor(slow, cb) {
    this.slow = slow;
    this.cb = cb;
    this.notified = false;
  }
  maybeNotify(pending) {
    if (pending <= this.slow) {
      this.notified = false;
    } else {
      if (!this.notified) {
        this.cb(pending);
        this.notified = true;
      }
    }
  }
};
var SubscriptionImpl = class extends QueuedIteratorImpl {
  sid;
  queue;
  draining;
  max;
  subject;
  drained;
  protocol;
  timer;
  info;
  cleanupFn;
  closed;
  requestSubject;
  slow;
  constructor(protocol, subject, opts = {}) {
    super();
    extend(this, opts);
    this.protocol = protocol;
    this.subject = subject;
    this.draining = false;
    this.noIterator = typeof opts.callback === "function";
    this.closed = deferred();
    const asyncTraces = !(protocol.options?.noAsyncTraces || false);
    if (opts.timeout) {
      this.timer = timeout(opts.timeout, asyncTraces);
      this.timer.then(() => {
        this.timer = void 0;
      }).catch((err) => {
        if (!this.timer) {
          return;
        }
        this.stop(err);
        if (this.noIterator) {
          this.protocol.guardedCallback(this, err, {});
          this.closed.resolve(err);
          if (this.protocol.subscriptions.get(this.sid) === this) {
            this.unsubscribe();
          }
        }
      });
    }
    if (!this.noIterator) {
      this.iterClosed.then((err) => {
        this.closed.resolve(err);
        this.unsubscribe();
      });
    }
  }
  setSlowNotificationFn(slow, fn) {
    this.slow = void 0;
    if (fn) {
      if (this.noIterator) {
        throw new Error("callbacks don't support slow notifications");
      }
      this.slow = new SlowNotifier(slow, fn);
    }
  }
  callback(err, msg) {
    this.cancelTimeout();
    err ? this.stop(err) : this.push(msg);
    if (!err && this.slow) {
      this.slow.maybeNotify(this.getPending());
    }
  }
  close(err) {
    if (!this.isClosed()) {
      this.cancelTimeout();
      const fn = () => {
        this.stop();
        if (this.cleanupFn) {
          try {
            this.cleanupFn(this, this.info);
          } catch (_err) {
          }
        }
        this.closed.resolve(err);
      };
      if (this.noIterator) {
        fn();
      } else {
        this.push(fn);
      }
    }
  }
  unsubscribe(max) {
    this.protocol.unsubscribe(this, max);
  }
  cancelTimeout() {
    if (this.timer) {
      this.timer.cancel();
      this.timer = void 0;
    }
  }
  drain() {
    if (this.protocol.isClosed()) {
      return Promise.reject(new errors.ClosedConnectionError());
    }
    if (this.isClosed()) {
      return Promise.reject(new errors.InvalidOperationError("subscription is already closed"));
    }
    if (!this.drained) {
      this.cancelTimeout();
      this.draining = true;
      this.protocol.unsub(this);
      this.drained = this.protocol.flush(deferred()).then(() => {
        this.protocol.subscriptions.cancel(this);
      }).catch(() => {
        this.protocol.subscriptions.cancel(this);
      });
    }
    return this.drained;
  }
  async [Symbol.asyncDispose]() {
    if (this.protocol.isClosed() || this.isClosed()) {
      return;
    }
    if (this.drained) {
      await this.drained;
      return;
    }
    await this.drain();
  }
  isDraining() {
    return this.draining;
  }
  isClosed() {
    return this.done;
  }
  getSubject() {
    return this.subject;
  }
  getMax() {
    return this.max;
  }
  getID() {
    return this.sid;
  }
};
var Subscriptions = class {
  mux;
  subs;
  sidCounter;
  constructor() {
    this.sidCounter = 0;
    this.mux = null;
    this.subs = /* @__PURE__ */ new Map();
  }
  size() {
    return this.subs.size;
  }
  add(s) {
    this.sidCounter++;
    s.sid = this.sidCounter;
    this.subs.set(s.sid, s);
    return s;
  }
  setMux(s) {
    this.mux = s;
    return s;
  }
  getMux() {
    return this.mux;
  }
  get(sid) {
    return this.subs.get(sid);
  }
  resub(s) {
    this.sidCounter++;
    this.subs.delete(s.sid);
    s.sid = this.sidCounter;
    this.subs.set(s.sid, s);
    return s;
  }
  all() {
    return Array.from(this.subs.values());
  }
  cancel(s) {
    if (s) {
      s.close();
      this.subs.delete(s.sid);
    }
  }
  handleError(err) {
    const subs = this.all();
    let sub;
    if (err.operation === "subscription") {
      sub = subs.find((s) => {
        return s.subject === err.subject && s.queue === err.queue;
      });
    } else if (err.operation === "publish") {
      sub = subs.find((s) => {
        return s.requestSubject === err.subject;
      });
    }
    if (sub) {
      sub.protocol.guardedCallback(sub, err, {});
      sub.close(err);
      this.subs.delete(sub.sid);
      return sub !== this.mux;
    }
    return false;
  }
  close() {
    this.subs.forEach((sub) => {
      sub.close();
    });
  }
};
function traceHeaders(options) {
  const dest = typeof options?.traceDestination === "string";
  const only = options?.traceOnly === true;
  if (!dest && !only) {
    return options?.headers;
  }
  const src = options?.headers;
  const h = new MsgHdrsImpl(src?._code, src?._description);
  if (src) {
    for (const [k, v] of src) {
      h.headers.set(k, [...v]);
    }
  }
  if (only) {
    h.set("Nats-Trace-Only", "true");
  }
  if (dest) {
    h.set("Nats-Trace-Dest", options.traceDestination);
  }
  return h;
}
function parseInfo(m, ignoreClusterUpdates) {
  const info = JSON.parse(decode(m));
  parseSemVer(info.version);
  if (ignoreClusterUpdates) {
    delete info.connect_urls;
  } else {
    checkConnectUrls(info.connect_urls);
  }
  return info;
}
function isRefusedDial(err) {
  return err instanceof errors.ConnectionError && err.message.startsWith("connection refused");
}
function dialError(failed, lastErr) {
  if (!lastErr || !failed.some((f) => f.error === lastErr)) {
    return lastErr;
  }
  if (failed.length < 2) {
    return lastErr;
  }
  const reason = failed.find((f) => !isRefusedDial(f.error))?.error ?? lastErr;
  return Object.assign(reason, {
    errors: failed.filter((f) => f.error !== reason)
  });
}
var ProtocolHandler = class _ProtocolHandler {
  connected;
  connectedOnce;
  infoReceived;
  // when an async authenticator started, 0 if none is pending
  authPendingTs;
  // aborts the pending async authenticator's attempt
  authAbort;
  info;
  muxSubscriptions;
  options;
  outbound;
  pongs;
  subscriptions;
  transport;
  // fixed when the connection is created, so a later wsconnect() or
  // connect() in the same process doesn't change how this one dials
  transportFactory;
  noMorePublishing;
  connectError;
  publisher;
  _closed;
  _closing;
  _draining;
  closed;
  listeners;
  heartbeats;
  parser;
  outMsgs;
  inMsgs;
  outBytes;
  inBytes;
  pendingLimit;
  closeTimeout;
  lastError;
  abortReconnect;
  waitOnFirstConnect;
  firstConnectFailures;
  whyClosed;
  servers;
  server;
  features;
  connectPromise;
  dialDelay;
  raceTimer;
  constructor(options, publisher) {
    this._closed = false;
    this._closing = false;
    this._draining = false;
    this.connected = false;
    this.connectedOnce = false;
    this.infoReceived = false;
    this.authPendingTs = 0;
    this.noMorePublishing = false;
    this.abortReconnect = false;
    const w = options.waitOnFirstConnect;
    this.waitOnFirstConnect = w === true ? () => true : typeof w === "function" ? w : void 0;
    this.firstConnectFailures = 0;
    this.listeners = [];
    this.pendingLimit = FLUSH_THRESHOLD;
    this.outMsgs = 0;
    this.inMsgs = 0;
    this.outBytes = 0;
    this.inBytes = 0;
    this.options = options;
    this.publisher = publisher;
    this.subscriptions = new Subscriptions();
    this.muxSubscriptions = new MuxSubscription();
    this.outbound = new DataBuffer();
    this.pongs = [];
    this.whyClosed = "";
    this.pendingLimit = options.pendingLimit || this.pendingLimit;
    this.closeTimeout = options.closeTimeout || DEFAULT_CLOSE_TIMEOUT;
    this.features = new Features({ major: 0, minor: 0, micro: 0 });
    this.connectPromise = null;
    this.dialDelay = null;
    const servers = typeof options.servers === "string" ? [options.servers] : options.servers;
    this.transportFactory = getTransportFactory();
    this.servers = new Servers({
      randomize: !options.noRandomize,
      urlParseFn: this.transportFactory?.urlParseFn
    });
    this.servers.setServers(servers);
    this.closed = deferred();
    this.parser = new Parser(this);
    this.heartbeats = new Heartbeat(this, this.options.pingInterval || DEFAULT_PING_INTERVAL, this.options.maxPingOut || DEFAULT_MAX_PING_OUT);
  }
  resetOutbound() {
    this.outbound.reset();
    const pongs = this.pongs;
    this.pongs = [];
    const err = new errors.RequestError("connection disconnected");
    err.stack = "";
    pongs.forEach((p) => {
      p.reject(err);
    });
    this.parser = new Parser(this);
    this.infoReceived = false;
    this.abortAuth();
  }
  abortAuth() {
    this.authPendingTs = 0;
    this.authAbort?.abort();
    this.authAbort = void 0;
  }
  dispatchStatus(status2) {
    this.listeners.forEach((q) => {
      q.push(status2);
    });
  }
  prepare() {
    if (this.transport) {
      this.transport.discard();
    }
    this.info = void 0;
    this.resetOutbound();
    const pong = deferred();
    pong.catch(() => {
    });
    this.pongs.unshift(pong);
    this.connectError = (err) => {
      pong.reject(err);
    };
    if (typeof this.transportFactory?.factory !== "function") {
      throw new Error("transport fn is not set");
    }
    const t = this.transportFactory.factory();
    this.transport = t;
    t.closed().then(async (_err) => {
      if (t !== this.transport) {
        return;
      }
      if (!this.connected) {
        this.connectError?.(t.closeError || this.lastError || new errors.ConnectionError("connection closed"));
        return;
      }
      this.connected = false;
      if (!this.isClosed()) {
        await this.disconnected(t.closeError || this.lastError);
        return;
      }
    });
    return pong;
  }
  disconnect() {
    this.dispatchStatus({ type: "staleConnection" });
    this.transport.stale = true;
    this.transport.disconnect();
  }
  reconnect() {
    if (this.connected) {
      this.dispatchStatus({
        type: "forceReconnect"
      });
      this.transport.disconnect();
    }
    return Promise.resolve();
  }
  async disconnected(err) {
    this.dispatchStatus({
      type: "disconnect",
      server: (this.server ?? this.servers.getCurrentServer()).toString()
    });
    if (this.options.reconnect) {
      await this.dialLoop().then(() => {
        this.dispatchStatus({
          type: "reconnect",
          server: this.servers.getCurrentServer().toString()
        });
        if (this.lastError instanceof errors.UserAuthenticationExpiredError) {
          this.lastError = void 0;
        }
      }).catch((err2) => {
        this.close(err2).catch();
      });
    } else {
      await this.close(err).catch();
    }
  }
  async dial(srv) {
    const pong = this.prepare();
    try {
      this.raceTimer = timeout(this.options.timeout);
      const t = this.transport;
      const cp = t.connect(srv, this.options);
      await Promise.race([cp, this.raceTimer]);
      (async () => {
        try {
          for await (const b of t) {
            if (t !== this.transport) {
              break;
            }
            this.parser.parse(b);
          }
        } catch (err) {
          console.log("reader closed", err);
        }
      })().then();
    } catch (err) {
      pong.reject(err);
    }
    try {
      await Promise.race([this.raceTimer, pong]);
      if (this._closing) {
        throw new errors.ClosedConnectionError();
      }
      if (this.transport.isClosed) {
        throw this.transport.closeError || this.lastError || new errors.ConnectionError("connection closed");
      }
      this.raceTimer?.cancel();
      this.connected = true;
      this.connectError = void 0;
      if (this.lastError instanceof errors.ProtocolError) {
        this.lastError = void 0;
      }
      this.sendSubscriptions();
      this.connectedOnce = true;
      this.server.didConnect = true;
      this.server.reconnects = 0;
      this.flushPending();
      this.heartbeats.start();
    } catch (err) {
      this.raceTimer?.cancel();
      this.abortAuth();
      await this.transport.close(err);
      throw err;
    }
  }
  async _doDial(srv) {
    const { resolve } = this.options;
    const dnsTimer = timeout(this.options.timeout);
    let alts;
    try {
      alts = await Promise.race([
        srv.resolve({
          fn: this.transportFactory?.dnsResolveFn,
          debug: this.options.debug === true,
          randomize: !this.options.noRandomize,
          resolve
        }),
        dnsTimer
      ]);
    } finally {
      dnsTimer.cancel();
    }
    if (this._closing) {
      throw new errors.ClosedConnectionError();
    }
    let lastErr = null;
    const failed = [];
    for (const a of alts) {
      try {
        lastErr = null;
        this.dispatchStatus({ type: "reconnecting" });
        await this.dial(a);
        return;
      } catch (err) {
        lastErr = err;
        failed.push({ server: a.toString(), error: lastErr });
        if (this._closing) {
          break;
        }
        if (!this.connectedOnce && this.waitOnFirstConnect) {
          let keepTrying;
          try {
            keepTrying = this.waitOnFirstConnect({
              server: a.toString(),
              error: lastErr,
              attempts: ++this.firstConnectFailures
            });
          } catch (err2) {
            keepTrying = false;
            lastErr = ensureError("waitOnFirstConnect", err2);
          }
          if (!keepTrying) {
            this.abortReconnect = true;
            break;
          }
        }
      }
    }
    throw dialError(failed, lastErr);
  }
  dialLoop() {
    if (this.connectPromise === null) {
      this.connectPromise = this.dodialLoop();
      this.connectPromise.then(() => {
      }).catch(() => {
      }).finally(() => {
        this.connectPromise = null;
      });
    }
    return this.connectPromise;
  }
  // the user's handler failing fails the reconnect, as it always has, but
  // the client closes with an error
  reconnectDelay() {
    const fn = this.options.reconnectDelayHandler;
    if (!fn) {
      return DEFAULT_RECONNECT_TIME_WAIT;
    }
    try {
      return fn();
    } catch (err) {
      throw ensureError("reconnectDelayHandler", err);
    }
  }
  async dodialLoop() {
    let lastError;
    while (true) {
      if (this._closed || this._closing) {
        this.servers.clear();
      }
      const wait = this.reconnectDelay();
      let maxWait = wait;
      const srv = this.selectServer();
      if (!srv || this.abortReconnect) {
        if (lastError) {
          throw lastError;
        } else if (this.lastError) {
          throw this.lastError;
        } else {
          throw new errors.ConnectionError("connection refused");
        }
      }
      const now = Date.now();
      if (srv.lastConnect === 0 || srv.lastConnect + wait <= now) {
        let target = srv;
        let extraDelay = 0;
        if (this.options.reconnectToServer) {
          try {
            const snap = this.servers.snapshotForHandler();
            const r = this.options.reconnectToServer(snap, this.info ?? null);
            let picked;
            if (isDelayedServer(r)) {
              picked = r.server;
              extraDelay = Number.isFinite(r.delay) && r.delay > 0 ? Math.floor(r.delay) : 0;
            } else {
              picked = r;
            }
            if (picked !== null) {
              const found = this.servers.find(picked);
              if (!found) {
                throw new Error(ERR_RECONNECT_HANDLER_NOT_IN_POOL);
              }
              if (found !== srv) {
                target = found;
                this.servers.setCurrent(target);
                this.server = target;
              }
            }
          } catch (cause) {
            const c = ensureError("reconnectToServer", cause);
            throw new errors.ConnectionError(`${ERR_RECONNECT_HANDLER_FAILED}: ${c.message}`, { cause: c });
          }
        }
        if (extraDelay > 0) {
          this.dialDelay = delay(extraDelay);
          await this.dialDelay;
        }
        target.lastConnect = Date.now();
        try {
          await this._doDial(target);
          break;
        } catch (err) {
          lastError = err;
          if (!this.connectedOnce) {
            if (this.waitOnFirstConnect) {
              continue;
            }
            this.servers.removeCurrentServer();
          }
          target.reconnects++;
          const mra = this.options.maxReconnectAttempts || 0;
          if (mra !== -1 && target.reconnects >= mra) {
            this.servers.removeCurrentServer();
          }
        }
      } else {
        maxWait = Math.min(maxWait, srv.lastConnect + wait - now);
        this.dialDelay = delay(maxWait);
        await this.dialDelay;
      }
    }
  }
  static async connect(options, publisher) {
    const h = new _ProtocolHandler(options, publisher);
    await h.dialLoop();
    return h;
  }
  static toError(s) {
    let err = errors.PermissionViolationError.parse(s);
    if (err) {
      return err;
    }
    err = errors.UserAuthenticationExpiredError.parse(s);
    if (err) {
      return err;
    }
    err = errors.AuthorizationError.parse(s);
    if (err) {
      return err;
    }
    return new errors.ProtocolError(s);
  }
  // calls a subscription's callback with a message or an error. it can be
  // user code - if it fails, it is printed and the subscription continues
  guardedCallback(sub, err, msg) {
    try {
      const r = sub.callback(err, msg);
      if (typeof r?.then === "function") {
        r.then(void 0, (e) => {
          reportCallbackError(callbackName(sub), e);
        });
      }
    } catch (e) {
      reportCallbackError(callbackName(sub), e);
    }
  }
  processMsg(msg, data) {
    this.inMsgs++;
    this.inBytes += data.length;
    if (!this.subscriptions.sidCounter) {
      return;
    }
    const sub = this.subscriptions.get(msg.sid);
    if (!sub) {
      return;
    }
    sub.received += 1;
    if (sub.timer) {
      sub.cancelTimeout();
    }
    this.guardedCallback(sub, null, new MsgImpl(msg, data, this));
    if (sub.max !== void 0 && sub.received >= sub.max) {
      sub.unsubscribe();
    }
  }
  processError(m) {
    let s = decode(m);
    if (s.startsWith("'") && s.endsWith("'")) {
      s = s.slice(1, s.length - 1);
    }
    const err = _ProtocolHandler.toError(s);
    switch (err.constructor) {
      case errors.PermissionViolationError: {
        const pe = err;
        const mux = this.subscriptions.getMux();
        const isMuxPermission = mux ? pe.subject === mux.subject : false;
        this.subscriptions.handleError(pe);
        this.muxSubscriptions.handleError(isMuxPermission, pe);
        if (isMuxPermission) {
          this.subscriptions.setMux(null);
        }
      }
    }
    if (err instanceof errors.AuthorizationError && this.authPendingTs) {
      this.dispatchStatus({
        type: "authenticatorPending",
        server: (this.server ?? this.servers.getCurrentServer()).toString(),
        pending: Date.now() - this.authPendingTs
      });
    }
    this.dispatchStatus({ type: "error", error: err });
    this.handleError(err);
  }
  handleError(err) {
    if (err instanceof errors.UserAuthenticationExpiredError || err instanceof errors.AuthorizationError) {
      this.handleAuthError(err);
    }
    if (!(err instanceof errors.PermissionViolationError)) {
      this.lastError = err;
    }
  }
  handleAuthError(err) {
    if ((this.lastError instanceof errors.UserAuthenticationExpiredError || this.lastError instanceof errors.AuthorizationError) && this.options.ignoreAuthErrorAbort === false) {
      this.abortReconnect = true;
    }
    if (this.connectError) {
      this.connectError(err);
    } else {
      this.disconnect();
    }
  }
  processPing() {
    this.transport.send(PONG_CMD);
  }
  processPong() {
    const cb = this.pongs.shift();
    if (cb) {
      cb.resolve();
    }
  }
  // the info was checked whole by parseInfo, so applying it can't fail
  // part way
  processInfo(info, ignoreClusterUpdates) {
    const firstInfo = !this.infoReceived;
    this.info = info;
    const updates = ignoreClusterUpdates ? void 0 : this.servers.update(info, this.transport.isEncrypted());
    if (firstInfo) {
      this.features.update(parseSemVer(info.version));
      this.infoReceived = true;
      const ac = new AbortController();
      try {
        const auth = typeof this.options.authenticator === "function" ? this.options.authenticator(info.nonce, ac.signal) : void 0;
        if (isAsyncAuth(auth)) {
          let t = this.transport;
          let i = info;
          ac.signal.addEventListener("abort", () => {
            t = null;
            i = null;
          }, { once: true });
          const stale = () => t === null || this.transport !== t || t.isClosed || this._closing || this.isClosed();
          this.authPendingTs = Date.now();
          this.authAbort = ac;
          auth.then((a) => {
            if (!stale()) {
              this.authPendingTs = 0;
              this.authAbort = void 0;
              this.sendConnect(i, a);
            }
          }).catch((err) => {
            if (!stale()) {
              this.abortAuth();
              this.close(ensureError("authenticator", err)).catch();
            }
          });
        } else {
          this.sendConnect(info, auth);
        }
      } catch (err) {
        ac.abort();
        this.close(ensureError("authenticator", err)).catch();
      }
    }
    if (updates) {
      const { added, deleted } = updates;
      this.dispatchStatus({ type: "update", added, deleted });
    }
    const ldm = info.ldm !== void 0 ? info.ldm : false;
    if (ldm) {
      this.dispatchStatus({
        type: "ldm",
        server: (this.server ?? this.servers.getCurrentServer()).toString()
      });
    }
  }
  sendConnect(info, auth) {
    const { version: version2, lang } = this.transport;
    const c = new Connect({ version: version2, lang }, this.options, auth);
    if (info.headers) {
      c.headers = true;
      c.no_responders = true;
    }
    const cs = JSON.stringify(c);
    this.transport.send(encode(`CONNECT ${cs}${CR_LF}`));
    this.transport.send(PING_CMD);
  }
  push(e) {
    switch (e.kind) {
      case Kind.MSG: {
        const { msg, data } = e;
        this.processMsg(msg, data);
        break;
      }
      case Kind.OK:
        break;
      case Kind.ERR:
        this.processError(e.data);
        break;
      case Kind.PING:
        this.processPing();
        break;
      case Kind.PONG:
        this.processPong();
        break;
      case Kind.INFO: {
        const ignoreClusterUpdates = this.options.ignoreClusterUpdates === true || !this.infoReceived && this.transport.tlsUpgraded === true;
        try {
          const info = parseInfo(e.data, ignoreClusterUpdates);
          this.processInfo(info, ignoreClusterUpdates);
        } catch (err) {
          this.failConnection(err);
        }
        break;
      }
    }
  }
  // an info that can't be parsed or applied fails the connection: an error
  // status, then the connect attempt rejects, or a live connection drops and
  // the normal disconnect/reconnect runs
  failConnection(cause) {
    const err = new errors.ProtocolError(`invalid server info: ${cause.message}`, { cause });
    this.lastError = err;
    this.dispatchStatus({ type: "error", error: err });
    if (this.connectError) {
      this.connectError(err);
    } else {
      this.transport.disconnect();
    }
  }
  sendCommand(cmd, ...payloads) {
    const len = this.outbound.length();
    let buf;
    if (typeof cmd === "string") {
      buf = encode(cmd);
    } else {
      buf = cmd;
    }
    this.outbound.fill(buf, ...payloads);
    if (len === 0) {
      queueMicrotask(() => {
        this.flushPending();
      });
    } else if (this.outbound.size() >= this.pendingLimit) {
      this.flushPending();
    }
  }
  publish(subject, payload = Empty, options) {
    let data;
    if (payload instanceof Uint8Array) {
      data = payload;
    } else if (typeof payload === "string") {
      data = TE.encode(payload);
    } else {
      throw new TypeError("payload types can be strings or Uint8Array");
    }
    let len = data.length;
    const reply = options?.reply || "";
    const hdrs = traceHeaders(options);
    let headers2 = Empty;
    let hlen = 0;
    if (hdrs) {
      if (this.info && !this.info.headers) {
        InvalidArgumentError.format("headers", "are not available on this server");
      }
      headers2 = hdrs.encode();
      hlen = headers2.length;
      len = data.length + hlen;
    }
    if (this.info && len > this.info.max_payload) {
      throw InvalidArgumentError.format("payload", "max_payload size exceeded");
    }
    this.outBytes += len;
    this.outMsgs++;
    let proto;
    if (hdrs) {
      if (reply) {
        proto = `HPUB ${subject} ${reply} ${hlen} ${len}\r
`;
      } else {
        proto = `HPUB ${subject} ${hlen} ${len}\r
`;
      }
      this.sendCommand(proto, headers2, data, CRLF);
    } else {
      if (reply) {
        proto = `PUB ${subject} ${reply} ${len}\r
`;
      } else {
        proto = `PUB ${subject} ${len}\r
`;
      }
      this.sendCommand(proto, data, CRLF);
    }
  }
  request(r) {
    this.initMux();
    this.muxSubscriptions.add(r);
    return r;
  }
  pubRequest(subject, data, opts) {
    if (this._closed || this._closing) {
      return Promise.reject(new errors.ClosedConnectionError());
    }
    if (this._draining) {
      return Promise.reject(new errors.DrainingConnectionError());
    }
    const trace = !(this.options?.noAsyncTraces || false);
    const r = new RequestOne(this.muxSubscriptions, subject, {
      timeout: opts.timeout
    }, trace);
    this.request(r);
    try {
      this.publish(subject, data, {
        reply: `${this.muxSubscriptions.baseInbox}${r.token}`,
        headers: opts.headers,
        traceDestination: opts.traceDestination,
        traceOnly: opts.traceOnly
      });
    } catch (err) {
      r.cancel(err);
    }
    const p = Promise.race([r.timer, r.deferred]);
    p.catch(() => {
      r.cleanup();
    });
    return p;
  }
  subscribe(s) {
    this.subscriptions.add(s);
    this._subunsub(s);
    return s;
  }
  _sub(s) {
    if (s.queue) {
      this.sendCommand(`SUB ${s.subject} ${s.queue} ${s.sid}\r
`);
    } else {
      this.sendCommand(`SUB ${s.subject} ${s.sid}\r
`);
    }
  }
  _subunsub(s) {
    this._sub(s);
    if (s.max) {
      this.unsubscribe(s, s.max);
    }
    return s;
  }
  unsubscribe(s, max) {
    this.unsub(s, max);
    if (s.max === void 0 || s.received >= s.max) {
      this.subscriptions.cancel(s);
    }
  }
  unsub(s, max) {
    if (!s || this.isClosed()) {
      return;
    }
    if (max) {
      this.sendCommand(`UNSUB ${s.sid} ${max}\r
`);
    } else {
      this.sendCommand(`UNSUB ${s.sid}\r
`);
    }
    s.max = max;
  }
  resub(s, subject) {
    if (!s || this.isClosed()) {
      return;
    }
    this.unsub(s);
    s.subject = subject;
    this.subscriptions.resub(s);
    this._sub(s);
  }
  flush(p) {
    if (!p) {
      p = deferred();
    }
    this.pongs.push(p);
    this.outbound.fill(PING_CMD);
    this.flushPending();
    return p;
  }
  sendSubscriptions() {
    const cmds = [];
    this.subscriptions.all().forEach((s) => {
      const sub = s;
      if (sub.queue) {
        cmds.push(`SUB ${sub.subject} ${sub.queue} ${sub.sid}${CR_LF}`);
      } else {
        cmds.push(`SUB ${sub.subject} ${sub.sid}${CR_LF}`);
      }
    });
    if (cmds.length) {
      this.transport.send(encode(cmds.join("")));
    }
  }
  async close(err) {
    if (this._closed || this._closing) {
      await this.closed;
      return;
    }
    this._closing = true;
    this.abortAuth();
    try {
      this.whyClosed = new Error("close trace").stack || "";
      this.heartbeats.cancel();
      if (this.connectError) {
        this.connectError(err);
        this.connectError = void 0;
      }
      this.muxSubscriptions.close();
      this.subscriptions.close();
      const proms = [];
      for (let i = 0; i < this.listeners.length; i++) {
        const qi = this.listeners[i];
        if (qi) {
          qi.push({ type: "close" });
          qi.stop();
          proms.push(qi.iterClosed);
        }
      }
      if (proms.length) {
        await Promise.all(proms);
      }
      this.flushPending();
      this._closed = true;
      await this.closeTransport(err);
    } finally {
      this._closed = true;
      this.raceTimer?.cancel();
      this.dialDelay?.cancel();
      this.closed.resolve(err);
    }
  }
  // a transport may wait for pending data to drain before closing, which
  // never happens if the server stopped reading. give it a bounded time,
  // then mark it stale so it closes without waiting
  async closeTransport(err) {
    const t = this.transport;
    const wait = delay(this.closeTimeout);
    let closed;
    try {
      closed = await Promise.race([
        t.close(err).then(() => true),
        wait.then(() => false)
      ]);
    } finally {
      wait.cancel();
    }
    if (!closed) {
      t.stale = true;
      await t.close(err);
    }
  }
  isClosed() {
    return this._closed;
  }
  isDraining() {
    return this._draining;
  }
  async drain() {
    this._draining = true;
    const subs = this.subscriptions.all();
    const promises = [];
    subs.forEach((sub) => {
      promises.push(sub.drain());
    });
    try {
      await Promise.allSettled(promises);
    } catch {
    } finally {
      this.noMorePublishing = true;
      await this.flush();
    }
    return this.close();
  }
  flushPending() {
    if (!this.infoReceived || !this.connected) {
      return;
    }
    if (this.outbound.size()) {
      const d = this.outbound.drain();
      this.transport.send(d);
    }
  }
  initMux() {
    const mux = this.subscriptions.getMux();
    if (!mux) {
      const inbox = this.muxSubscriptions.init(this.options.inboxPrefix);
      const sub = new SubscriptionImpl(this, `${inbox}*`);
      sub.callback = this.muxSubscriptions.dispatcher();
      this.subscriptions.setMux(sub);
      this.subscribe(sub);
    }
  }
  selectServer() {
    const server = this.servers.selectServer();
    if (server === void 0) {
      return void 0;
    }
    this.server = server;
    return this.server;
  }
  getServer() {
    return this.server;
  }
};
function callbackName(sub) {
  const q = sub.queue ? ` (queue "${sub.queue}")` : "";
  return `subscription callback for "${sub.subject}"${q}`;
}

// ../../agent_board/viewer/node_modules/@nats-io/nats-core/lib/esm/nats.js
var whitespaceRegex = /[ \n\r\t]/;
var NatsConnectionImpl = class _NatsConnectionImpl {
  options;
  protocol;
  closeListeners;
  constructor(opts) {
    this.options = parseOptions(opts);
  }
  static connect(opts = {}) {
    return new Promise((resolve, reject) => {
      const nc = new _NatsConnectionImpl(opts);
      ProtocolHandler.connect(nc.options, nc).then((ph) => {
        nc.protocol = ph;
        resolve(nc);
      }).catch((err) => {
        reject(err);
      });
    });
  }
  closed() {
    return this.protocol.closed;
  }
  async close() {
    await this.protocol.close();
  }
  _check(subject, sub, pub) {
    if (this.isClosed()) {
      throw new errors.ClosedConnectionError();
    }
    if (sub && this.isDraining()) {
      throw new errors.DrainingConnectionError();
    }
    if (pub && this.protocol.noMorePublishing) {
      throw new errors.DrainingConnectionError();
    }
    subject = subject || "";
    if (subject.length === 0 || whitespaceRegex.test(subject)) {
      throw new errors.InvalidSubjectError(subject);
    }
  }
  publish(subject, data, options) {
    this._check(subject, false, true);
    if (options?.reply) {
      this._check(options.reply, false, true);
    }
    this.protocol.publish(subject, data, options);
  }
  publishMessage(msg) {
    return this.publish(msg.subject, msg.data, {
      reply: msg.reply,
      headers: msg.headers
    });
  }
  respondMessage(msg) {
    if (msg.reply) {
      this.publish(msg.reply, msg.data, {
        reply: msg.reply,
        headers: msg.headers
      });
      return true;
    }
    return false;
  }
  subscribe(subject, opts = {}) {
    this._check(subject, true, false);
    const sub = new SubscriptionImpl(this.protocol, subject, opts);
    if (typeof opts.callback !== "function" && typeof opts.slow === "number") {
      sub.setSlowNotificationFn(opts.slow, (pending) => {
        this.protocol.dispatchStatus({
          type: "slowConsumer",
          sub,
          pending
        });
      });
    }
    this.protocol.subscribe(sub);
    return sub;
  }
  _resub(s, subject, max) {
    this._check(subject, true, false);
    const si = s;
    si.max = max;
    if (max) {
      si.max = max + si.received;
    }
    this.protocol.resub(si, subject);
  }
  // possibilities are:
  // stop on error or any non-100 status
  // AND:
  // - wait for timer
  // - wait for n messages or timer
  // - wait for unknown messages, done when empty or reset timer expires (with possible alt wait)
  // - wait for unknown messages, done when an empty payload is received or timer expires (with possible alt wait)
  requestMany(subject, data = Empty, opts = { maxWait: 1e3, maxMessages: -1 }) {
    const asyncTraces = !(this.protocol.options.noAsyncTraces || false);
    try {
      this._check(subject, true, true);
    } catch (err) {
      return Promise.reject(err);
    }
    opts.strategy = opts.strategy || "timer";
    opts.maxWait = opts.maxWait || 1e3;
    if (opts.maxWait < 1) {
      return Promise.reject(InvalidArgumentError.format("timeout", "must be greater than 0"));
    }
    const inRange = (v) => v >= 1 && v < opts.maxWait;
    if (opts.timeout !== void 0 && !inRange(opts.timeout)) {
      return Promise.reject(InvalidArgumentError.format("timeout", "must be at least 1 and less than maxWait"));
    }
    const qi = new QueuedIteratorImpl();
    function stop(err) {
      qi.push(() => {
        qi.stop(err);
      });
    }
    function callback(err, msg) {
      if (err || msg === null) {
        stop(err === null ? void 0 : err);
      } else {
        qi.push(msg);
      }
    }
    if (opts.noMux) {
      const noResponders = asyncTraces ? new errors.NoRespondersError(subject) : null;
      const end = new RequestManyEnd(opts, (err) => {
        cancel(err);
      }, asyncTraces);
      const sub = this.subscribe(createInbox(this.options.inboxPrefix), {
        callback: (err, msg) => {
          if (msg?.data?.length === 0 && msg?.headers?.status === "503") {
            err = noResponders || new errors.NoRespondersError(subject);
          }
          if (err) {
            cancel(err);
            return;
          }
          callback(null, msg);
          end.msg(msg);
        }
      });
      sub.requestSubject = subject;
      sub.closed.then((err) => {
        end.stop();
        if (!err && (this.protocol._closing || this.protocol.isClosed())) {
          err = new errors.RequestError("connection closed");
        }
        stop(err || void 0);
      }).catch((err) => {
        end.stop();
        qi.stop(err);
      });
      const cancel = (err) => {
        if (err) {
          qi.push(() => {
            throw err;
          });
        }
        end.stop();
        sub.unsubscribe();
        stop();
      };
      qi.iterClosed.then(() => {
        end.stop();
        sub?.unsubscribe();
      }).catch((_err) => {
        end.stop();
        sub?.unsubscribe();
      });
      const { headers: headers2, traceDestination, traceOnly } = opts;
      try {
        this.publish(subject, data, {
          reply: sub.getSubject(),
          headers: headers2,
          traceDestination,
          traceOnly
        });
      } catch (err) {
        sub.unsubscribe();
        return Promise.reject(err);
      }
      end.start();
    } else {
      const rmo = opts;
      rmo.callback = callback;
      qi.iterClosed.then(() => {
        r.cancel();
      }).catch((err) => {
        r.cancel(err);
      });
      const r = new RequestMany(this.protocol.muxSubscriptions, subject, rmo, asyncTraces);
      this.protocol.request(r);
      const { headers: headers2, traceDestination, traceOnly } = opts;
      try {
        this.publish(subject, data, {
          reply: `${this.protocol.muxSubscriptions.baseInbox}${r.token}`,
          headers: headers2,
          traceDestination,
          traceOnly
        });
      } catch (err) {
        r.cancel();
        return Promise.reject(err);
      }
    }
    return Promise.resolve(qi);
  }
  request(subject, data, opts = { timeout: 1e3, noMux: false }) {
    try {
      this._check(subject, true, true);
    } catch (err) {
      return Promise.reject(err);
    }
    const asyncTraces = !(this.protocol.options.noAsyncTraces || false);
    opts.timeout = opts.timeout || 1e3;
    if (opts.timeout < 1) {
      return Promise.reject(InvalidArgumentError.format("timeout", `must be greater than 0`));
    }
    if (!opts.noMux && opts.reply) {
      return Promise.reject(InvalidArgumentError.format(["reply", "noMux"], "are mutually exclusive"));
    }
    if (opts.noMux) {
      const inbox = opts.reply ? opts.reply : createInbox(this.options.inboxPrefix);
      const d = deferred();
      const errCtx = asyncTraces ? new errors.RequestError("") : null;
      const sub = this.subscribe(inbox, {
        max: 1,
        timeout: opts.timeout,
        callback: (err, msg) => {
          if (msg && msg.data?.length === 0 && msg.headers?.code === 503) {
            err = new errors.NoRespondersError(subject);
          }
          if (err) {
            if (!(err instanceof TimeoutError)) {
              if (errCtx) {
                errCtx.message = err.message;
                errCtx.cause = err;
                err = errCtx;
              } else {
                err = new errors.RequestError(err.message, { cause: err });
              }
            }
            d.reject(err);
            sub.unsubscribe();
          } else {
            d.resolve(msg);
          }
        }
      });
      sub.requestSubject = subject;
      this.protocol.publish(subject, data, {
        reply: inbox,
        headers: opts.headers,
        traceDestination: opts.traceDestination,
        traceOnly: opts.traceOnly
      });
      return d;
    } else {
      const r = new RequestOne(this.protocol.muxSubscriptions, subject, opts, asyncTraces);
      this.protocol.request(r);
      const { headers: headers2, traceDestination, traceOnly } = opts;
      try {
        this.publish(subject, data, {
          reply: `${this.protocol.muxSubscriptions.baseInbox}${r.token}`,
          headers: headers2,
          traceDestination,
          traceOnly
        });
      } catch (err) {
        r.cancel(err);
      }
      const p = Promise.race([r.timer, r.deferred]);
      p.catch(() => {
        r.cleanup();
      });
      return p;
    }
  }
  /** *
   * Flushes to the server. Promise resolves when round-trip completes.
   * @returns {Promise<void>}
   */
  flush() {
    if (this.isClosed()) {
      return Promise.reject(new errors.ClosedConnectionError());
    }
    return this.protocol.flush();
  }
  drain() {
    if (this.isClosed()) {
      return Promise.reject(new errors.ClosedConnectionError());
    }
    if (this.isDraining()) {
      return Promise.reject(new errors.DrainingConnectionError());
    }
    return this.protocol.drain();
  }
  async [Symbol.asyncDispose]() {
    if (this.isClosed()) {
      return;
    }
    if (this.isDraining()) {
      await this.closed();
      return;
    }
    await this.drain();
  }
  isClosed() {
    return this.protocol.isClosed();
  }
  isDraining() {
    return this.protocol.isDraining();
  }
  getServer() {
    const srv = this.protocol.getServer();
    return srv ? srv.listen : "";
  }
  setServers(servers) {
    const { wssOnly } = this.options;
    const current = this.protocol.server;
    this.protocol.servers.setServers(applyWssOnly(servers, wssOnly, this.protocol.transportFactory?.urlParseFn));
    if (this.protocol.connected && current && !this.protocol.servers.getServers().includes(current)) {
      this.reconnect().catch(() => {
      });
    }
  }
  getServers() {
    return this.protocol.servers.snapshot();
  }
  status() {
    const iter = new QueuedIteratorImpl();
    iter.iterClosed.then(() => {
      const idx = this.protocol.listeners.indexOf(iter);
      if (idx > -1) {
        this.protocol.listeners.splice(idx, 1);
      }
    });
    this.protocol.listeners.push(iter);
    return iter;
  }
  get info() {
    return this.protocol.isClosed() ? void 0 : this.protocol.info;
  }
  async context() {
    const r = await this.request(`$SYS.REQ.USER.INFO`);
    return r.json((key, value) => {
      if (key === "time") {
        return new Date(Date.parse(value));
      }
      return value;
    });
  }
  stats() {
    return {
      inBytes: this.protocol.inBytes,
      outBytes: this.protocol.outBytes,
      inMsgs: this.protocol.inMsgs,
      outMsgs: this.protocol.outMsgs
    };
  }
  getServerVersion() {
    const info = this.info;
    return info ? parseSemVer(info.version) : void 0;
  }
  async rtt() {
    if (this.isClosed()) {
      throw new errors.ClosedConnectionError();
    }
    if (!this.protocol.connected) {
      throw new errors.RequestError("connection disconnected");
    }
    const start = Date.now();
    await this.flush();
    return Date.now() - start;
  }
  get features() {
    return this.protocol.features;
  }
  reconnect() {
    if (this.isClosed()) {
      return Promise.reject(new errors.ClosedConnectionError());
    }
    if (this.isDraining()) {
      return Promise.reject(new errors.DrainingConnectionError());
    }
    return this.protocol.reconnect();
  }
  // internal
  addCloseListener(listener) {
    if (this.closeListeners === void 0) {
      this.closeListeners = new CloseListeners(this.closed());
    }
    this.closeListeners.add(listener);
  }
  // internal
  removeCloseListener(listener) {
    if (this.closeListeners) {
      this.closeListeners.remove(listener);
    }
  }
};
var CloseListeners = class {
  listeners;
  constructor(closed) {
    this.listeners = [];
    closed.then((err) => {
      this.notify(err);
    });
  }
  add(listener) {
    this.listeners.push(listener);
  }
  remove(listener) {
    this.listeners = this.listeners.filter((l) => l !== listener);
  }
  notify(err) {
    this.listeners.forEach((l) => {
      if (typeof l.connectionClosedCallback === "function") {
        try {
          l.connectionClosedCallback(err);
        } catch (_) {
        }
      }
    });
    this.listeners = [];
  }
};

// ../../agent_board/viewer/node_modules/@nats-io/nats-core/lib/esm/idleheartbeat_monitor.js
var IdleHeartbeatMonitor = class {
  interval;
  maxOut;
  cancelAfter;
  timer;
  autoCancelTimer;
  last;
  missed;
  count;
  callback;
  /**
   * Constructor
   * @param interval in millis to check
   * @param cb a callback to report when heartbeats are missed
   * @param opts monitor options @see IdleHeartbeatOptions
   */
  constructor(interval, cb, opts = { maxOut: 2 }) {
    this.interval = interval;
    this.maxOut = opts?.maxOut || 2;
    this.cancelAfter = opts?.cancelAfter || 0;
    this.last = Date.now();
    this.missed = 0;
    this.count = 0;
    this.callback = cb;
    this._schedule();
  }
  /**
   * cancel monitoring
   */
  cancel() {
    if (this.autoCancelTimer) {
      clearTimeout(this.autoCancelTimer);
    }
    if (this.timer) {
      clearInterval(this.timer);
    }
    this.timer = 0;
    this.autoCancelTimer = 0;
    this.missed = 0;
  }
  /**
   * work signals that there was work performed
   */
  work() {
    this.last = Date.now();
    this.missed = 0;
  }
  /**
   * internal api to change the interval, cancelAfter and maxOut
   * @param interval
   * @param cancelAfter
   * @param maxOut
   */
  _change(interval, cancelAfter = 0, maxOut = 2) {
    this.interval = interval;
    this.maxOut = maxOut;
    this.cancelAfter = cancelAfter;
    this.restart();
  }
  /**
   * cancels and restarts the monitoring
   */
  restart() {
    this.cancel();
    this._schedule();
  }
  /**
   * internal api called to start monitoring
   */
  _schedule() {
    if (this.cancelAfter > 0) {
      this.autoCancelTimer = setTimeout(() => {
        this.cancel();
      }, this.cancelAfter);
    }
    this.timer = setInterval(() => {
      this.count++;
      if (Date.now() - this.last > this.interval) {
        this.missed++;
      }
      if (this.missed >= this.maxOut) {
        try {
          if (this.callback(this.missed) === true) {
            this.cancel();
          }
        } catch (err) {
          console.log(err);
        }
      }
    }, this.interval);
  }
};

// ../../agent_board/viewer/node_modules/@nats-io/nats-core/lib/esm/version.js
var version = "3.5.0";

// ../../agent_board/viewer/node_modules/@nats-io/nats-core/lib/esm/ws_transport.js
var VERSION = version;
var LANG = "nats.ws";
var WsTransport = class {
  version;
  lang;
  closeError;
  stale;
  connected;
  done;
  // @ts-ignore: expecting global WebSocket
  socket;
  options;
  socketClosed;
  // the wait between checks while close() drains the socket
  drainWait;
  peeked;
  yields;
  signal;
  closedNotification;
  constructor() {
    this.version = VERSION;
    this.lang = LANG;
    this.connected = false;
    this.done = false;
    this.socketClosed = false;
    this.peeked = false;
    this.yields = [];
    this.signal = deferred();
    this.closedNotification = deferred();
  }
  async connect(server, options) {
    const connected = false;
    const ok = deferred();
    this.options = options;
    const u = server.src;
    if (options.wsFactory) {
      const { socket } = await options.wsFactory(server.src, options);
      this.socket = socket;
    } else {
      this.socket = new WebSocket(u);
    }
    const { wssOnly } = options;
    if (wssOnly === true && !this.encrypted || wssOnly === null && this.encrypted) {
      const err = new errors.ConnectionError(`'wssOnly' requires ${wssOnly ? "wss" : "ws"}: the socket's url is "${this.socket.url}"`);
      this.done = true;
      this.closeError = err;
      try {
        this.socket.close();
      } catch (_) {
      }
      this._cleanup();
      throw err;
    }
    this.socket.binaryType = "arraybuffer";
    this.socket.onopen = () => {
      if (this.done) {
        this._closed(new Error("aborted"));
      }
    };
    this.socket.onmessage = (me) => {
      if (this.done) {
        return;
      }
      this.yields.push(new Uint8Array(me.data));
      if (this.peeked) {
        this.signal.resolve();
        return;
      }
      const t = DataBuffer.concat(...this.yields);
      const pm = extractProtocolMessage(t);
      if (pm !== "") {
        const m = INFO.exec(pm);
        if (!m) {
          const err = new Error("unexpected response from server");
          debugFrame(options, ">", t, err);
          ok.reject(err);
          return;
        }
        try {
          const info = JSON.parse(m[1]);
          checkOptions(info, this.options);
          this.peeked = true;
          this.connected = true;
          this.signal.resolve();
          ok.resolve();
        } catch (err) {
          ok.reject(err);
          return;
        }
      }
    };
    this.socket.onclose = (evt) => {
      let reason;
      if (!evt.wasClean && evt.reason !== "") {
        reason = new Error(evt.reason);
      }
      this._closed(reason);
      this._cleanup();
    };
    this.socket.onerror = (e) => {
      if (this.done) {
        return;
      }
      const evt = e;
      const err = new errors.ConnectionError(evt.message);
      if (!connected) {
        ok.reject(err);
      } else {
        this._closed(err);
      }
      this._cleanup();
    };
    return ok;
  }
  _cleanup() {
    this.drainWait?.cancel();
    if (this.socketClosed === false) {
      this.socketClosed = true;
      this.socket.onopen = null;
      this.socket.onmessage = null;
      this.socket.onerror = null;
      this.socket.onclose = null;
      this.closedNotification.resolve(this.closeError);
    }
  }
  disconnect() {
    this._closed(void 0, true);
  }
  async _closed(err, internal = true) {
    if (this.done) {
      try {
        this.socket.close();
      } catch (_) {
      }
      if (this.stale) {
        this._cleanup();
      }
      return;
    }
    this.closeError = err;
    if (!err && !internal && !this.stale) {
      while (!this.stale && !this.socketClosed && this.socket.bufferedAmount > 0) {
        this.drainWait = delay(100);
        await this.drainWait;
      }
      this.drainWait = void 0;
    }
    this.done = true;
    try {
      this.socket.close();
    } catch (_) {
    }
    if (this.stale) {
      this._cleanup();
    }
    return this.closedNotification;
  }
  get isClosed() {
    return this.done;
  }
  [Symbol.asyncIterator]() {
    return this.iterate();
  }
  async *iterate() {
    while (true) {
      if (this.done) {
        return;
      }
      if (this.yields.length === 0) {
        await this.signal;
      }
      const yields = this.yields;
      this.yields = [];
      for (let i = 0; i < yields.length; i++) {
        debugFrame(this.options, ">", yields[i]);
        yield yields[i];
      }
      if (this.done) {
        break;
      } else if (this.yields.length === 0) {
        yields.length = 0;
        this.yields = yields;
        this.signal = deferred();
      }
    }
  }
  // the socket's own url, also for a socket from a wsFactory
  get encrypted() {
    const u = this.socket?.url?.toLowerCase() ?? "";
    return u.startsWith("wss://") || u.startsWith("https://");
  }
  isEncrypted() {
    return this.connected && this.encrypted;
  }
  send(frame) {
    if (this.done) {
      return;
    }
    try {
      this.socket.send(frame.buffer);
      debugFrame(this.options, "<", frame);
      return;
    } catch (err) {
      debugFrame(this.options, "<", frame, err);
    }
  }
  close(err) {
    return this._closed(err, false);
  }
  closed() {
    return this.closedNotification;
  }
  // this is to allow a force discard on a connection
  // if the connection fails during the handshake protocol.
  // Firefox for example, will keep connections going,
  // so eventually if it succeeds, the client will have
  // an additional transport running. With this
  discard() {
    this.socket?.close();
  }
};
function wsUrlParseFn(u, encrypted, bareTls = true) {
  const ut = /^(.*:\/\/)(.*)/;
  if (typeof encrypted === "boolean") {
    u = `${encrypted ? "wss" : "ws"}://${u.replace(/^[^:/?#]*:\/\//, "")}`;
  } else if (!ut.test(u)) {
    u = `${bareTls ? "https" : "http"}://${u}`;
  }
  let url = new URL(u);
  const srcProto = url.protocol.toLowerCase();
  if (srcProto === "ws:") {
    encrypted = false;
  }
  if (srcProto === "wss:") {
    encrypted = true;
  }
  if (srcProto !== "https:" && srcProto !== "http:") {
    const secure = srcProto === "wss:" || srcProto === "tls:" || srcProto !== "ws:" && srcProto !== "nats:" && encrypted === true;
    u = u.replace(/^(.*:\/\/)(.*)/gm, "$2");
    url = new URL(`${secure ? "https" : "http"}://${u}`);
  }
  let protocol;
  let port;
  const host = url.hostname;
  const path = url.pathname;
  const search = url.search || "";
  switch (srcProto) {
    case "http:":
    case "ws:":
    case "nats:":
      port = url.port || "80";
      protocol = "ws:";
      break;
    case "https:":
    case "wss:":
    case "tls:":
      port = url.port || "443";
      protocol = "wss:";
      break;
    default:
      port = url.port || (encrypted === true ? "443" : "80");
      protocol = encrypted === true ? "wss:" : "ws:";
      break;
  }
  return `${protocol}//${host}:${port}${path}${search}`;
}
function wsconnect(opts = {}) {
  if (opts.tls) {
    return Promise.reject(InvalidArgumentError.format("tls", "is not configurable on w3c websocket connections"));
  }
  const w = opts.wssOnly;
  if (w !== void 0 && w !== null && typeof w !== "boolean") {
    return Promise.reject(InvalidArgumentError.format("wssOnly", "must be true, false or null"));
  }
  const { wssOnly } = opts;
  const ws = wssOnly === null;
  const urlParseFn = ws ? (u, encrypted) => wsUrlParseFn(u, encrypted, false) : wsUrlParseFn;
  setTransportFactory({
    defaultPort: ws ? 80 : 443,
    urlParseFn,
    factory: () => {
      return new WsTransport();
    }
  });
  if (opts.servers) {
    try {
      applyWssOnly(Array.isArray(opts.servers) ? opts.servers : [opts.servers], wssOnly, urlParseFn);
    } catch (err) {
      return Promise.reject(err);
    }
  }
  return NatsConnectionImpl.connect(opts);
}

// ../../agent_board/viewer/node_modules/@nats-io/jetstream/lib/esm/types.js
function isOrderedPushConsumerOptions(v) {
  if (v && typeof v === "object") {
    return "name_prefix" in v || "deliver_subject_prefix" in v || "filter_subjects" in v || "filter_subject" in v || "deliver_policy" in v || "opt_start_seq" in v || "opt_start_time" in v || "replay_policy" in v || "inactive_threshold" in v || "headers_only" in v || "deliver_prefix" in v;
  }
  return false;
}
function isBoundPushConsumerOptions(v) {
  if (v && typeof v === "object") {
    return "deliver_subject" in v || "deliver_group" in v || "idle_heartbeat" in v;
  }
  return false;
}
var JsHeaders = {
  /**
   * Set if message is from a stream source - format is `stream seq`
   */
  StreamSourceHdr: "Nats-Stream-Source",
  /**
   * Set for heartbeat messages
   */
  LastConsumerSeqHdr: "Nats-Last-Consumer",
  /**
   * Set for heartbeat messages
   */
  LastStreamSeqHdr: "Nats-Last-Stream",
  /**
   * Set for heartbeat messages if the consumer is stalled, reply subject
   * will unstall the client when the client responds
   */
  ConsumerStalledHdr: "Nats-Consumer-Stalled",
  /**
   * Set for headers_only consumers indicates the number of bytes in the payload
   */
  MessageSizeHdr: "Nats-Msg-Size",
  // rollup header
  RollupHdr: "Nats-Rollup",
  // value for rollup header when rolling up a subject
  RollupValueSubject: "sub",
  // value for rollup header when rolling up all subjects
  RollupValueAll: "all",
  /**
   * Set on protocol messages to indicate pull request message count that
   * was not honored.
   */
  PendingMessagesHdr: "Nats-Pending-Messages",
  /**
   * Set on protocol messages to indicate pull request byte count that
   * was not honored
   */
  PendingBytesHdr: "Nats-Pending-Bytes",
  /**
   * Asserts a minimum JetStream API level on a JS API request (ADR-44).
   */
  RequiredApiLevel: "Nats-Required-Api-Level"
};
var DirectMsgHeaders = {
  Stream: "Nats-Stream",
  Sequence: "Nats-Sequence",
  TimeStamp: "Nats-Time-Stamp",
  Subject: "Nats-Subject",
  LastSequence: "Nats-Last-Sequence",
  NumPending: "Nats-Num-Pending"
};

// ../../agent_board/viewer/node_modules/@nats-io/jetstream/lib/esm/jserrors.js
var JetStreamNotEnabled = class extends Error {
  constructor(message, opts) {
    super(message, opts);
    this.name = "JetStreamNotEnabled";
  }
};
var JetStreamError = class extends Error {
  constructor(message, opts) {
    super(message, opts);
    this.name = "JetStreamError";
  }
};
var JetStreamStatusError = class extends JetStreamError {
  code;
  constructor(message, code, opts) {
    super(message, opts);
    this.code = code;
    this.name = "JetStreamStatusError";
  }
};
var JetStreamStatus = class _JetStreamStatus {
  msg;
  _description;
  constructor(msg) {
    this.msg = msg;
    this._description = "";
  }
  static maybeParseStatus(msg) {
    const status2 = new _JetStreamStatus(msg);
    return status2.code === 0 ? null : status2;
  }
  toError() {
    return new JetStreamStatusError(this.description, this.code);
  }
  debug() {
    console.log({
      subject: this.msg.subject,
      reply: this.msg.reply,
      description: this.description,
      status: this.code,
      headers: this.msg.headers
    });
  }
  get code() {
    return this.msg.headers?.code || 0;
  }
  get description() {
    if (this._description === "") {
      this._description = this.msg.headers?.description?.toLowerCase() || "";
      if (this._description === "") {
        this._description = this.code === 503 ? "no responders" : "unknown";
      }
    }
    return this._description;
  }
  isIdleHeartbeat() {
    return this.code === 100 && this.description === "idle heartbeat";
  }
  isFlowControlRequest() {
    return this.code === 100 && this.description === "flowcontrol request";
  }
  parseHeartbeat() {
    if (this.isIdleHeartbeat()) {
      return {
        type: "heartbeat",
        lastConsumerSequence: parseInt(this.msg.headers?.get("Nats-Last-Consumer") || "0"),
        lastStreamSequence: parseInt(this.msg.headers?.get("Nats-Last-Stream") || "0")
      };
    }
    return null;
  }
  isRequestTimeout() {
    return this.code === 408 && this.description === "request timeout";
  }
  parseDiscard() {
    const discard = {
      msgsLeft: 0,
      bytesLeft: 0
    };
    const msgsLeft = this.msg.headers?.get(JsHeaders.PendingMessagesHdr);
    if (msgsLeft) {
      discard.msgsLeft = parseInt(msgsLeft);
    }
    const bytesLeft = this.msg.headers?.get(JsHeaders.PendingBytesHdr);
    if (bytesLeft) {
      discard.bytesLeft = parseInt(bytesLeft);
    }
    return discard;
  }
  isBadRequest() {
    return this.code === 400;
  }
  isConsumerDeleted() {
    return this.code === 409 && this.description === "consumer deleted";
  }
  isStreamDeleted() {
    return this.code === 409 && this.description === "stream deleted";
  }
  isIdleHeartbeatMissed() {
    return this.code === 409 && this.description === "idle heartbeats missed";
  }
  isMaxWaitingExceeded() {
    return this.code === 409 && this.description === "exceeded maxwaiting";
  }
  isConsumerIsPushBased() {
    return this.code === 409 && this.description === "consumer is push based";
  }
  isExceededMaxWaiting() {
    return this.code === 409 && this.description.includes("exceeded maxwaiting");
  }
  isExceededMaxRequestBatch() {
    return this.code === 409 && this.description.includes("exceeded maxrequestbatch");
  }
  isExceededMaxExpires() {
    return this.code === 409 && this.description.includes("exceeded maxrequestexpires");
  }
  isExceededLimit() {
    return this.isExceededMaxExpires() || this.isExceededMaxWaiting() || this.isExceededMaxRequestBatch() || this.isMessageSizeExceedsMaxBytes();
  }
  isMessageNotFound() {
    return this.code === 404 && this.description === "message not found";
  }
  isNoResults() {
    return this.code === 404 && this.description === "no results";
  }
  isMessageSizeExceedsMaxBytes() {
    return this.code === 409 && this.description === "message size exceeds maxbytes";
  }
  isEndOfBatch() {
    return this.code === 204 && this.description === "eob";
  }
};
var JetStreamApiCodes = {
  ConsumerNotFound: 10014,
  StreamNotFound: 10059,
  JetStreamNotEnabledForAccount: 10039,
  StreamWrongLastSequence: 10071,
  StreamWrongLastSequenceUnknown: 10164,
  NoMessageFound: 10037
};
var InvalidNameError = class extends Error {
  constructor(message = "", opts) {
    super(message, opts);
    this.name = "InvalidNameError";
  }
};
var JetStreamApiError = class extends Error {
  #apiError;
  constructor(jsErr, opts) {
    super(jsErr.description, opts);
    this.#apiError = jsErr;
    this.name = "JetStreamApiError";
  }
  get code() {
    return this.#apiError.err_code;
  }
  get status() {
    return this.#apiError.code;
  }
  apiError() {
    return Object.assign({}, this.#apiError);
  }
};
var ConsumerNotFoundError = class extends JetStreamApiError {
  constructor(jsErr, opts) {
    super(jsErr, opts);
    this.name = "ConsumerNotFoundError";
  }
};
var StreamNotFoundError = class _StreamNotFoundError extends JetStreamApiError {
  constructor(jsErr, opts) {
    super(jsErr, opts);
    this.name = "StreamNotFoundError";
  }
  static fromMessage(message) {
    return new _StreamNotFoundError({
      err_code: JetStreamApiCodes.StreamNotFound,
      description: message,
      code: 404
    });
  }
};

// ../../agent_board/viewer/node_modules/@nats-io/jetstream/lib/esm/jsbaseclient_api.js
var defaultPrefix = "$JS.API";
var defaultTimeout = 5e3;
function parseJsResponse(m) {
  const v = JSON.parse(new TextDecoder().decode(m.data));
  const r = v;
  if (r.error) {
    switch (r.error.err_code) {
      case JetStreamApiCodes.ConsumerNotFound:
        throw new ConsumerNotFoundError(r.error);
      case JetStreamApiCodes.StreamNotFound:
        throw new StreamNotFoundError(r.error);
      case JetStreamApiCodes.JetStreamNotEnabledForAccount: {
        const jserr = new JetStreamApiError(r.error);
        throw new JetStreamNotEnabled(jserr.message, { cause: jserr });
      }
      default:
        throw new JetStreamApiError(r.error);
    }
  }
  return v;
}
function defaultJsOptions(opts) {
  opts = opts || {};
  if (opts.domain) {
    opts.apiPrefix = `$JS.${opts.domain}.API`;
    delete opts.domain;
  }
  return extend({ apiPrefix: defaultPrefix, timeout: defaultTimeout }, opts);
}
var BaseApiClientImpl = class {
  nc;
  opts;
  prefix;
  timeout;
  constructor(nc, opts) {
    this.nc = nc;
    opts = opts || {};
    opts.watcherPrefix = opts.watcherPrefix || this.nc.options.inboxPrefix;
    this.opts = defaultJsOptions(opts);
    this._parseOpts();
    this.prefix = this.opts.apiPrefix;
    this.timeout = this.opts.timeout;
  }
  getOptions() {
    return Object.assign({}, this.opts);
  }
  sendRequiredApiLevel() {
    return this.opts.sendRequiredApiLevel === true;
  }
  _parseOpts() {
    let prefix = this.opts.apiPrefix;
    if (!prefix || prefix.length === 0) {
      throw errors.InvalidArgumentError.format("prefix", "cannot be empty");
    }
    const c = prefix[prefix.length - 1];
    if (c === ".") {
      prefix = prefix.substr(0, prefix.length - 1);
    }
    this.opts.apiPrefix = prefix;
    createInbox(this.opts.watcherPrefix);
  }
  async _request(subj, data = null, opts) {
    const { retries: r, minApiVersion, ...rest } = opts ?? {};
    const reqOpts = {
      ...rest,
      timeout: rest.timeout || this.timeout
    };
    let a = Empty;
    if (data) {
      a = new TextEncoder().encode(JSON.stringify(data));
    }
    if (typeof minApiVersion === "number") {
      const h = reqOpts.headers ?? headers();
      h.set(JsHeaders.RequiredApiLevel, minApiVersion.toString());
      reqOpts.headers = h;
    }
    let retries = r || 1;
    retries = retries === -1 ? Number.MAX_SAFE_INTEGER : retries;
    const bo = backoff();
    for (let i = 0; i < retries; i++) {
      try {
        const m = await this.nc.request(subj, a, reqOpts);
        return this.parseJsResponse(m);
      } catch (err) {
        const re = err instanceof RequestError ? err : null;
        if ((err instanceof errors.TimeoutError || re?.isNoResponders()) && i + 1 < retries) {
          await delay(bo.backoff(i));
        } else {
          throw re?.isNoResponders() ? new JetStreamNotEnabled("jetstream is not enabled", {
            cause: err
          }) : err;
        }
      }
    }
  }
  async findStream(subject) {
    const q = { subject };
    const r = await this._request(`${this.prefix}.STREAM.NAMES`, q);
    const names = r;
    if (!names.streams || names.streams.length !== 1) {
      throw StreamNotFoundError.fromMessage("no stream matches subject");
    }
    return names.streams[0];
  }
  getConnection() {
    return this.nc;
  }
  parseJsResponse(m) {
    return parseJsResponse(m);
  }
};

// ../../agent_board/viewer/node_modules/@nats-io/jetstream/lib/esm/jslister.js
var ListerImpl = class {
  err;
  offset;
  pageInfo;
  subject;
  jsm;
  filter;
  payload;
  constructor(subject, filter, jsm, payload) {
    if (!subject) {
      throw errors.InvalidArgumentError.format("subject", "is required");
    }
    this.subject = subject;
    this.jsm = jsm;
    this.offset = 0;
    this.pageInfo = {};
    this.filter = filter;
    this.payload = payload || {};
  }
  async next() {
    if (this.err) {
      return [];
    }
    if (this.pageInfo && this.offset >= this.pageInfo.total) {
      return [];
    }
    const offset = { offset: this.offset };
    if (this.payload) {
      Object.assign(offset, this.payload);
    }
    try {
      const r = await this.jsm._request(this.subject, offset, { timeout: this.jsm.timeout });
      this.pageInfo = r;
      const count = this.countResponse(r);
      if (count === 0) {
        return [];
      }
      this.offset += count;
      return this.filter(r);
    } catch (err) {
      this.err = err;
      throw err;
    }
  }
  countResponse(r) {
    switch (r?.type) {
      case "io.nats.jetstream.api.v1.stream_names_response":
      case "io.nats.jetstream.api.v1.stream_list_response":
        return r.streams?.length || 0;
      case "io.nats.jetstream.api.v1.consumer_list_response":
        return r.consumers?.length || 0;
      default:
        console.error(`jslister.ts: unknown API response for paged output: ${r?.type}`);
        return r.streams?.length || 0;
    }
  }
  async *[Symbol.asyncIterator]() {
    let page = await this.next();
    while (page.length > 0) {
      for (const item of page) {
        yield item;
      }
      page = await this.next();
    }
  }
};

// ../../agent_board/viewer/node_modules/@nats-io/jetstream/lib/esm/jsutil.js
function validateDurableName(name) {
  return minValidation("durable", name);
}
function validateStreamName(name) {
  return minValidation("stream", name);
}
function minValidation(context, name = "") {
  if (name === "") {
    throw Error(`${context} name required`);
  }
  const bad = [".", "*", ">", "/", "\\", " ", "	", "\n", "\r"];
  bad.forEach((v) => {
    if (name.indexOf(v) !== -1) {
      switch (v) {
        case "\n":
          v = "\\n";
          break;
        case "\r":
          v = "\\r";
          break;
        case "	":
          v = "\\t";
          break;
        default:
      }
      throw new InvalidNameError(`${context} name ('${name}') cannot contain '${v}'`);
    }
  });
  return "";
}
function consumerCallbackName(c) {
  return `consumer "${c.name}" on stream "${c.stream}" callback`;
}

// ../../agent_board/viewer/node_modules/@nats-io/jetstream/lib/esm/jsapi_types.js
var RetentionPolicy = {
  /**
   * Retain messages until the limits are reached, then trigger the discard policy.
   */
  Limits: "limits",
  /**
   * Retain messages while there is consumer interest on the particular subject.
   */
  Interest: "interest",
  /**
   * Retain messages until acknowledged
   */
  Workqueue: "workqueue"
};
var DiscardPolicy = {
  /**
   * Discard old messages to make room for the new ones
   */
  Old: "old",
  /**
   * Discard the new messages
   */
  New: "new"
};
var StorageType = {
  /**
   * Store persistently on files
   */
  File: "file",
  /**
   * Store in server memory - doesn't survive server restarts
   */
  Memory: "memory"
};
var DeliverPolicy = {
  /**
   * Deliver all messages
   */
  All: "all",
  /**
   * Deliver starting with the last message
   */
  Last: "last",
  /**
   * Deliver starting with new messages
   */
  New: "new",
  /**
   * Deliver starting with the specified sequence
   */
  StartSequence: "by_start_sequence",
  /**
   * Deliver starting with the specified time
   */
  StartTime: "by_start_time",
  /**
   * Deliver starting with the last messages for every subject
   */
  LastPerSubject: "last_per_subject"
};
var AckPolicy = {
  /**
   * Messages don't need to be Ack'ed.
   */
  None: "none",
  /**
   * Ack, acknowledges all messages with a lower sequence
   */
  All: "all",
  /**
   * All sequences must be explicitly acknowledged
   */
  Explicit: "explicit",
  /**
   * Functions like AckAll, but acks based on flow control responses. Used
   * for durable mirror/source consumers (ADR-60). Available on server 2.14+.
   */
  FlowControl: "flow_control",
  /**
   * @ignore
   */
  NotSet: ""
};
var StoreCompression = {
  /**
   * No compression
   */
  None: "none",
  /**
   * S2 compression
   */
  S2: "s2"
};
var PersistMode = {
  /**
   * All writes are committed and stream data is synced to disk before the publish
   * acknowledgement is sent.
   * This is the default mode, and provides the strongest data durability guarantee.
   */
  Default: "default",
  /**
   * Writes to the stream are committed, but writes to the disk are asynchronously synced.
   * The publish acknowledgement is sent before the sync to the disk is complete.
   * This could result in data-loss if the server crashes before the sync is completed, however
   * with an R3+ stream, the replication provides in-flight redundancy to reduce the likelihood of
   * this occurring with distinct fault domains.
   * This can significantly increase the publish throughput.
   */
  Async: "async"
};
var ConsumerApiAction = {
  CreateOrUpdate: "",
  Update: "update",
  Create: "create"
};
var PriorityPolicy = {
  None: "none",
  Overflow: "overflow",
  PinnedClient: "pinned_client",
  Prioritized: "prioritized"
};
var PubHeaders = {
  MsgIdHdr: "Nats-Msg-Id",
  ExpectedStreamHdr: "Nats-Expected-Stream",
  ExpectedLastSeqHdr: "Nats-Expected-Last-Sequence",
  ExpectedLastMsgIdHdr: "Nats-Expected-Last-Msg-Id",
  ExpectedLastSubjectSequenceHdr: "Nats-Expected-Last-Subject-Sequence",
  ExpectedLastSubjectSequenceSubjectHdr: "Nats-Expected-Last-Subject-Sequence-Subject",
  /**
   * Sets the TTL for a message (Nanos value). Only have effect on streams that
   * enable `StreamConfig.allow_msg_ttl`.
   */
  MessageTTL: "Nats-TTL",
  Schedule: "Nats-Schedule",
  ScheduleTarget: "Nats-Schedule-Target",
  ScheduleSource: "Nats-Schedule-Source",
  ScheduleTTL: "Nats-Schedule-TTL",
  ScheduleTimeZone: "Nats-Schedule-Time-Zone",
  ScheduleRollup: "Nats-Schedule-Rollup",
  /**
   * Set on messages produced by the scheduler. Holds the subject of the
   * schedule that produced the message. Also used by clients to atomically
   * cancel a schedule (set together with `ScheduleNext: "purge"`).
   */
  Scheduler: "Nats-Scheduler",
  /**
   * Set on messages produced by the scheduler. Holds the timestamp of the
   * next invocation for cron schedules, or `purge` for delayed messages.
   * Also used by clients with value `purge` to atomically cancel a schedule.
   */
  ScheduleNext: "Nats-Schedule-Next"
};

// ../../agent_board/viewer/node_modules/@nats-io/jetstream/lib/esm/jsmconsumer_api.js
var ConsumerAPIImpl = class extends BaseApiClientImpl {
  constructor(nc, opts) {
    super(nc, opts);
  }
  async addUpdate(stream, cfg, opts, delta) {
    validateStreamName(stream);
    opts = opts || {};
    if (cfg.deliver_group && cfg.flow_control) {
      throw InvalidArgumentError.format(["flow_control", "deliver_group"], "are mutually exclusive");
    }
    if (cfg.deliver_group && cfg.idle_heartbeat) {
      throw InvalidArgumentError.format(["idle_heartbeat", "deliver_group"], "are mutually exclusive");
    }
    if (isPriorityGroup(cfg)) {
      const { min: min2, ok } = this.nc.features.get(Feature.JS_PRIORITY_GROUPS);
      if (!ok) {
        throw new Error(`priority_groups require server ${min2}`);
      }
      if (cfg.deliver_subject) {
        throw InvalidArgumentError.format("deliver_subject", "cannot be set when using priority groups");
      }
      validatePriorityGroups(cfg);
    }
    const cr = {};
    cr.config = cfg;
    cr.stream_name = stream;
    cr.action = opts.action ?? ConsumerApiAction.Create;
    cr.pedantic = opts.pedantic || false;
    if (cr.config.durable_name) {
      validateDurableName(cr.config.durable_name);
    }
    const nci = this.nc;
    let { min, ok: newAPI } = nci.features.get(Feature.JS_NEW_CONSUMER_CREATE_API);
    const name = cfg.name === "" ? void 0 : cfg.name;
    if (name && !newAPI) {
      throw InvalidArgumentError.format("name", `requires server ${min}`);
    }
    if (name) {
      try {
        minValidation("name", name);
      } catch (err) {
        const m = err.message;
        const idx = m.indexOf("cannot contain");
        if (idx !== -1) {
          throw new Error(`consumer 'name' ${m.substring(idx)}`);
        }
        throw err;
      }
    }
    let subj;
    let consumerName = "";
    if (Array.isArray(cfg.filter_subjects)) {
      const { min: min2, ok } = nci.features.get(Feature.JS_MULTIPLE_CONSUMER_FILTER);
      if (!ok) {
        throw InvalidArgumentError.format("filter_subjects", `requires server ${min2}`);
      }
      newAPI = false;
    }
    if (cfg.metadata) {
      const { min: min2, ok } = nci.features.get(Feature.JS_STREAM_CONSUMER_METADATA);
      if (!ok) {
        throw InvalidArgumentError.format("metadata", `requires server ${min2}`);
      }
    }
    if (newAPI) {
      consumerName = cfg.name ?? cfg.durable_name ?? "";
    }
    if (consumerName !== "") {
      let fs = cfg.filter_subject || void 0;
      if (fs === ">") {
        fs = void 0;
      }
      subj = fs !== void 0 ? `${this.prefix}.CONSUMER.CREATE.${stream}.${consumerName}.${fs}` : `${this.prefix}.CONSUMER.CREATE.${stream}.${consumerName}`;
    } else {
      subj = cfg.durable_name ? `${this.prefix}.CONSUMER.DURABLE.CREATE.${stream}.${cfg.durable_name}` : `${this.prefix}.CONSUMER.CREATE.${stream}`;
    }
    const assertCfg = delta ?? cr.config;
    const r = await this._request(subj, cr, { ...opts, ...this.requiredApiOpts(assertCfg) });
    return r;
  }
  // mirrors server/jetstream_versioning.go:setStaticConsumerMetadata
  minConsumerApi(c) {
    if (c.ack_policy === AckPolicy.FlowControl)
      return 4;
    if (typeof c.pause_until === "string" && c.pause_until !== "")
      return 1;
    if (c.priority_policy !== void 0 && c.priority_policy !== PriorityPolicy.None)
      return 1;
    if (typeof c.priority_timeout === "number" && c.priority_timeout > 0) {
      return 1;
    }
    if (Array.isArray(c.priority_groups) && c.priority_groups.length > 0) {
      return 1;
    }
    return 0;
  }
  requiredApiOpts(c) {
    if (!this.sendRequiredApiLevel())
      return {};
    const minApiVersion = this.minConsumerApi(c);
    return minApiVersion > 0 ? { minApiVersion } : {};
  }
  add(stream, cfg, opts) {
    opts = opts || {};
    let action = ConsumerApiAction.Create;
    if (typeof opts === "string") {
      action = opts;
      opts = {};
    }
    const cco = Object.assign({}, { action }, opts);
    return this.addUpdate(stream, cfg, cco);
  }
  addOrUpdate(stream, cfg, opts) {
    return this.addUpdate(stream, cfg, {
      ...opts ?? {},
      action: ConsumerApiAction.CreateOrUpdate
    });
  }
  async update(stream, durable, cfg) {
    const ci = await this.info(stream, durable);
    const changable = cfg;
    if (changable.filter_subject !== void 0 || changable.filter_subjects !== void 0) {
      delete ci.config.filter_subject;
      delete ci.config.filter_subjects;
    }
    return this.addUpdate(stream, Object.assign(ci.config, changable), { action: ConsumerApiAction.Update }, changable);
  }
  async info(stream, name) {
    validateStreamName(stream);
    validateDurableName(name);
    const r = await this._request(`${this.prefix}.CONSUMER.INFO.${stream}.${name}`);
    return r;
  }
  async delete(stream, name) {
    validateStreamName(stream);
    validateDurableName(name);
    const r = await this._request(`${this.prefix}.CONSUMER.DELETE.${stream}.${name}`);
    const cr = r;
    return cr.success;
  }
  list(stream) {
    validateStreamName(stream);
    const filter = (v) => {
      const clr = v;
      return clr.consumers;
    };
    const subj = `${this.prefix}.CONSUMER.LIST.${stream}`;
    return new ListerImpl(subj, filter, this);
  }
  // Fixme: the API returns the number of nanoseconds, but really should return
  //  millis,
  pause(stream, name, until) {
    const subj = `${this.prefix}.CONSUMER.PAUSE.${stream}.${name}`;
    const opts = {
      pause_until: until.toISOString()
    };
    return this._request(subj, opts);
  }
  // Fixme: the API returns the number of nanoseconds, but really should return
  //  millis,
  resume(stream, name) {
    return this.pause(stream, name, /* @__PURE__ */ new Date(0));
  }
  unpin(stream, name, group) {
    const subj = `${this.prefix}.CONSUMER.UNPIN.${stream}.${name}`;
    return this._request(subj, { group });
  }
  async reset(stream, name, seq2) {
    validateStreamName(stream);
    validateDurableName(name);
    const nci = this.nc;
    const { min, ok } = nci.features.get(Feature.JS_CONSUMER_RESET);
    if (!ok) {
      throw new Error(`consumer reset requires server ${min}`);
    }
    if (typeof seq2 === "number" && (!Number.isInteger(seq2) || seq2 < 0)) {
      throw InvalidArgumentError.format("seq", "must be a non-negative integer");
    }
    const subj = `${this.prefix}.CONSUMER.RESET.${stream}.${name}`;
    const body = typeof seq2 === "number" ? { seq: seq2 } : void 0;
    const r = await this._request(subj, body);
    return r;
  }
};
function isPriorityGroup(config) {
  const pg = config;
  return pg && pg.priority_groups !== void 0 || pg.priority_policy !== void 0;
}
function validatePriorityGroups(pg) {
  if (isPriorityGroup(pg)) {
    if (!Array.isArray(pg.priority_groups)) {
      throw InvalidArgumentError.format(["priority_groups"], "must be an array");
    }
    if (pg.priority_groups.length === 0) {
      throw InvalidArgumentError.format(["priority_groups"], "must have at least one group");
    }
    pg.priority_groups.forEach((g) => {
      minValidation("priority_group", g);
      if (g.length > 16) {
        throw errors.InvalidArgumentError.format("group", "must be 16 characters or less");
      }
    });
    if (pg.priority_policy !== PriorityPolicy.None && pg.priority_policy !== PriorityPolicy.Overflow && pg.priority_policy !== PriorityPolicy.PinnedClient && pg.priority_policy !== PriorityPolicy.Prioritized) {
      throw InvalidArgumentError.format(["priority_policy"], "must be 'none', 'prioritized', 'overflow', or 'pinned_client'");
    }
  }
}

// ../../agent_board/viewer/node_modules/@nats-io/jetstream/lib/esm/jsmsg.js
var ACK = Uint8Array.of(43, 65, 67, 75);
var NAK = Uint8Array.of(45, 78, 65, 75);
var WPI = Uint8Array.of(43, 87, 80, 73);
var NXT = Uint8Array.of(43, 78, 88, 84);
var TERM = Uint8Array.of(43, 84, 69, 82, 77);
var SPACE = Uint8Array.of(32);
function toJsMsg(m, ackTimeout = 5e3) {
  return new JsMsgImpl(m, ackTimeout);
}
function parseInfo2(s) {
  const tokens = s.split(".");
  if (tokens.length === 9) {
    tokens.splice(2, 0, "_", "");
  }
  if (tokens.length < 11 || tokens[0] !== "$JS" || tokens[1] !== "ACK") {
    throw new Error(`unable to parse delivery info - not a jetstream message`);
  }
  const di = {};
  di.domain = tokens[2] === "_" ? "" : tokens[2];
  di.account_hash = tokens[3];
  di.stream = tokens[4];
  di.consumer = tokens[5];
  di.deliveryCount = parseInt(tokens[6], 10);
  di.redelivered = di.deliveryCount > 1;
  di.streamSequence = parseInt(tokens[7], 10);
  di.deliverySequence = parseInt(tokens[8], 10);
  di.timestampNanos = parseInt(tokens[9], 10);
  di.pending = parseInt(tokens[10], 10);
  return di;
}
function parseTimestampNanos(s) {
  const tokens = s.split(".");
  if (tokens.length === 9) {
    tokens.splice(2, 0, "_", "");
  }
  if (tokens.length < 11 || tokens[0] !== "$JS" || tokens[1] !== "ACK") {
    throw new Error(`unable to parse delivery info - not a jetstream message`);
  }
  return BigInt(tokens[9]);
}
var JsMsgImpl = class {
  msg;
  di;
  didAck;
  timeout;
  constructor(msg, timeout2) {
    this.msg = msg;
    this.didAck = false;
    this.timeout = timeout2;
  }
  get subject() {
    return this.msg.subject;
  }
  get sid() {
    return this.msg.sid;
  }
  get data() {
    return this.msg.data;
  }
  get headers() {
    return this.msg.headers;
  }
  get info() {
    if (!this.di) {
      this.di = parseInfo2(this.reply);
    }
    return this.di;
  }
  get redelivered() {
    return this.info.deliveryCount > 1;
  }
  get reply() {
    return this.msg.reply || "";
  }
  get seq() {
    return this.info.streamSequence;
  }
  get time() {
    const ms = millis(this.info.timestampNanos);
    return new Date(ms);
  }
  get timestamp() {
    return this.time.toISOString();
  }
  get timestampNanos() {
    return parseTimestampNanos(this.reply);
  }
  doAck(payload) {
    if (!this.didAck) {
      this.didAck = !this.isWIP(payload);
      this.msg.respond(payload);
    }
  }
  isWIP(p) {
    return p.length === 4 && p[0] === WPI[0] && p[1] === WPI[1] && p[2] === WPI[2] && p[3] === WPI[3];
  }
  async ackAck(opts) {
    const d = deferred();
    if (!this.didAck) {
      this.didAck = true;
      if (this.msg.reply) {
        opts = opts || {};
        opts.timeout = opts.timeout || this.timeout;
        try {
          await this.msg.respondRequest(ACK, { timeout: opts.timeout });
          d.resolve(true);
        } catch (err) {
          d.reject(err);
        }
      } else {
        d.resolve(false);
      }
    } else {
      d.resolve(false);
    }
    return d;
  }
  ack() {
    this.doAck(ACK);
  }
  nak(millis2) {
    let payload = NAK;
    if (millis2) {
      payload = new TextEncoder().encode(`-NAK ${JSON.stringify({ delay: nanos(millis2) })}`);
    }
    this.doAck(payload);
  }
  working() {
    this.doAck(WPI);
  }
  next(subj, opts = { batch: 1 }) {
    const args = {};
    args.batch = opts.batch || 1;
    args.no_wait = opts.no_wait || false;
    if (opts.expires && opts.expires > 0) {
      args.expires = nanos(opts.expires);
    }
    const data = new TextEncoder().encode(JSON.stringify(args));
    const payload = DataBuffer.concat(NXT, SPACE, data);
    const reqOpts = subj ? { reply: subj } : void 0;
    this.msg.respond(payload, reqOpts);
  }
  term(reason = "") {
    let term = TERM;
    if (reason?.length > 0) {
      term = new TextEncoder().encode(`+TERM ${reason}`);
    }
    this.doAck(term);
  }
  json(reviver) {
    return this.msg.json(reviver);
  }
  string() {
    return this.msg.string();
  }
};

// ../../agent_board/viewer/node_modules/@nats-io/jetstream/lib/esm/consumer.js
var PullConsumerType = {
  Unset: "",
  Consume: "consume",
  Fetch: "fetch"
};
function isOverflowOptions(opts) {
  const oo = opts;
  return oo && typeof oo.group === "string" || typeof oo.min_pending === "number" || typeof oo.min_ack_pending === "number";
}
function isPrioritizedOptions(opts) {
  const oo = opts;
  return oo && typeof oo.group === "string" && typeof oo.priority === "number";
}
var PullConsumerMessagesImpl = class extends QueuedIteratorImpl {
  consumer;
  opts;
  sub;
  monitor;
  pending;
  isConsume;
  callback;
  listeners;
  statusIterator;
  abortOnMissingResource;
  bind;
  inboxPrefix;
  inbox;
  cancelables;
  inReset;
  closeListener;
  isPinned;
  isPriority;
  natsPinId;
  // callback: ConsumerCallbackFn;
  constructor(c, opts, refilling = false) {
    super();
    this.consumer = c;
    this.isConsume = refilling;
    this.cancelables = [];
    this.inboxPrefix = createInbox(this.consumer.api.nc.options.inboxPrefix);
    this.inbox = `${this.inboxPrefix}.${this.consumer.serial}`;
    this.inReset = false;
    this.isPinned = false;
    this.isPriority = false;
    this.natsPinId = "";
    if (this.consumer.ordered) {
      if (isOverflowOptions(opts)) {
        throw errors.InvalidArgumentError.format([
          "group",
          "min_pending",
          "min_ack_pending"
        ], "cannot be specified for ordered consumers");
      }
      if (this.consumer.orderedConsumerState === void 0) {
        const ocs = {};
        const iopts = c.opts;
        ocs.namePrefix = iopts.name_prefix ?? `oc_${nuid2.next()}`;
        ocs.opts = iopts;
        ocs.cursor = { stream_seq: 1, deliver_seq: 0 };
        const startSeq = c._info.config.opt_start_seq || 0;
        ocs.cursor.stream_seq = startSeq > 0 ? startSeq - 1 : 0;
        ocs.createFails = 0;
        this.consumer.orderedConsumerState = ocs;
      }
    }
    const copts = opts;
    this.opts = this.parseOptions(opts, this.isConsume);
    this.callback = copts.callback || null;
    this.noIterator = typeof this.callback === "function";
    this.monitor = null;
    this.pending = { msgs: 0, bytes: 0, requests: 0 };
    this.listeners = [];
    this.abortOnMissingResource = copts.abort_on_missing_resource === true;
    this.bind = copts.bind === true;
    if (copts.group) {
      const { min_pending, min_ack_pending } = copts;
      this.isPinned = min_pending === void 0 && min_ack_pending === void 0;
      const { priority } = copts;
      this.isPriority = typeof priority === "number";
    }
    this.closeListener = {
      // we don't propagate the error here
      connectionClosedCallback: () => {
        this._push(() => {
          this.stop();
        });
      }
    };
    this.consumer.api.nc.addCloseListener(this.closeListener);
    this.start();
  }
  start() {
    const { max_messages, max_bytes, idle_heartbeat, threshold_bytes, threshold_messages } = this.opts;
    this.sub = this.consumer.api.nc.subscribe(this.inbox, {
      callback: (err, msg) => {
        if (err) {
          this.stop(err);
          return;
        }
        this.monitor?.work();
        const isProtocol = this.consumer.ordered ? msg.subject.indexOf(this?.inboxPrefix) === 0 : msg.subject === this.inbox;
        if (isProtocol) {
          if (msg.subject !== this.sub.getSubject()) {
            return;
          }
          const status2 = new JetStreamStatus(msg);
          const hb = status2.parseHeartbeat();
          if (hb) {
            this.notify(hb);
            if (this.consumer.ordered && hb.lastConsumerSequence !== this.consumer.orderedConsumerState.cursor.deliver_seq) {
              this.reset();
            }
            return;
          }
          const code = status2.code;
          const description = status2.description;
          const { msgsLeft, bytesLeft } = status2.parseDiscard();
          if (msgsLeft && msgsLeft > 0 || bytesLeft && bytesLeft > 0) {
            this.pending.msgs -= msgsLeft;
            this.pending.bytes -= bytesLeft;
            this.pending.requests--;
            this.notify({
              type: "discard",
              messagesLeft: msgsLeft,
              bytesLeft
            });
          }
          switch (code) {
            case 400:
              this.stop(status2.toError());
              return;
            case 409: {
              const err2 = this.handle409(status2);
              if (err2) {
                this.stop(err2);
                return;
              }
              if (status2.isMessageSizeExceedsMaxBytes() && this.yields.length > 0) {
                break;
              }
              return;
            }
            case 423:
              this.natsPinId = "";
              this.notify({ type: "consumer_unpinned" });
              break;
            case 503:
              this.notify({ type: "no_responders", code });
              if (this.consumer.ordered) {
                const ocs = this.consumer.orderedConsumerState;
                ocs.needsReset = true;
              }
              if (!this.isConsume) {
                this.stop(status2.toError());
                return;
              }
              break;
            default:
              this.notify({ type: "debug", code, description });
          }
        } else {
          const m = toJsMsg(msg, this.consumer.api.timeout);
          if (this.isPinned) {
            const pinID = m?.headers?.get("Nats-Pin-Id");
            if (pinID && this.natsPinId === "") {
              this.natsPinId = pinID;
              this.notify({ type: "consumer_pinned", id: pinID });
            }
          }
          if (this.consumer.ordered) {
            const cursor = this.consumer.orderedConsumerState.cursor;
            const dseq = m.info.deliverySequence;
            const sseq = m.info.streamSequence;
            const expected_dseq = cursor.deliver_seq + 1;
            if (dseq !== expected_dseq || sseq <= cursor.stream_seq) {
              this.reset();
              return;
            }
            cursor.deliver_seq = dseq;
            cursor.stream_seq = sseq;
          }
          this._push(m);
          this.received++;
          if (this.pending.msgs) {
            this.pending.msgs--;
          }
          if (this.pending.bytes) {
            this.pending.bytes -= msg.size();
          }
        }
        if (this.pending.msgs === 0 && this.pending.bytes === 0) {
          this.pending.requests = 0;
        }
        if (this.isConsume) {
          if (max_messages && this.pending.msgs <= threshold_messages || max_bytes && this.pending.bytes <= threshold_bytes) {
            const batch = this.pullOptions();
            this.pull(batch);
          }
        } else if (this.pending.requests === 0) {
          this._push(() => {
            this.stop();
          });
        }
      }
    });
    if (idle_heartbeat) {
      this.monitor = new IdleHeartbeatMonitor(idle_heartbeat, (count) => {
        this.notify({ type: "heartbeats_missed", count });
        if (!this.isConsume && !this.consumer.ordered) {
          this.stop(new JetStreamError("heartbeats missed"));
          return true;
        }
        this.resetPending().then(() => {
        }).catch(() => {
        });
        return false;
      }, { maxOut: 2 });
    }
    (async () => {
      const status2 = this.consumer.api.nc.status();
      this.statusIterator = status2;
      for await (const s of status2) {
        switch (s.type) {
          case "disconnect":
            this.monitor?.cancel();
            break;
          case "reconnect":
            this.resetPending().then((ok) => {
              if (ok) {
                this.monitor?.restart();
              }
            }).catch(() => {
            });
            break;
          default:
        }
      }
    })();
    this.sub.closed.then(() => {
      if (this.sub.isDraining()) {
        this._push(() => {
          this.stop();
        });
      }
    });
    this.pull(this.pullOptions());
  }
  /**
   * Handle the notification of 409 error and whether
   * it should reject the operation by returning an Error or null
   * @param status
   */
  handle409(status2) {
    const { code, description } = status2;
    if (status2.isConsumerDeleted()) {
      this.notify({ type: "consumer_deleted", code, description });
    } else if (status2.isExceededLimit()) {
      this.notify({ type: "exceeded_limits", code, description });
    }
    if (!this.isConsume) {
      return status2.toError();
    }
    if (status2.isConsumerDeleted() && this.abortOnMissingResource) {
      return status2.toError();
    }
    return null;
  }
  reset() {
    this.monitor?.cancel();
    const ocs = this.consumer.orderedConsumerState;
    const { name } = this.consumer._info?.config;
    if (name) {
      this.notify({ type: "reset", name });
      this.consumer.api.delete(this.consumer.stream, name).catch(() => {
      });
    }
    const config = this.consumer.getConsumerOpts();
    const current = config.name;
    this.inbox = `${this.inboxPrefix}.${this.consumer.serial}`;
    ocs.cursor.deliver_seq = 0;
    this.pending.msgs = 0;
    this.pending.bytes = 0;
    this.pending.requests = 0;
    this.consumer.name = config.name;
    this.consumer.api.nc._resub(this.sub, this.inbox);
    this.consumer.api.add(this.consumer.stream, config).then((ci) => {
      if (current !== this.consumer.name) {
        return;
      }
      ocs.createFails = 0;
      this.consumer._info = ci;
      this.notify({ type: "ordered_consumer_recreated", name: ci.name });
      this.monitor?.restart();
      this.pull(this.pullOptions());
    }).catch((err) => {
      if (current !== this.consumer.name) {
        return;
      }
      ocs.createFails++;
      if (err.message === "stream not found") {
        this.notify({
          type: "stream_not_found",
          consumerCreateFails: ocs.createFails,
          name: this.consumer.stream
        });
        if (this.abortOnMissingResource) {
          this.stop(err);
          return;
        }
      }
      if (ocs.createFails >= 30 && this.received === 0) {
        this.stop(err);
      }
      const bo = backoff();
      const c = delay(bo.backoff(ocs.createFails));
      c.then(() => {
        const idx = this.cancelables.indexOf(c);
        if (idx !== -1) {
          this.cancelables = this.cancelables.splice(idx, idx);
        }
        if (!this.done) {
          this.reset();
        }
      }).catch((_) => {
      });
      this.cancelables.push(c);
    });
  }
  _push(r) {
    if (!this.callback) {
      super.push(r);
    } else {
      if (typeof r === "function") {
        try {
          r();
        } catch (err) {
          this.stop(err);
        }
        return;
      }
      try {
        const p = this.callback(r);
        if (typeof p?.then === "function") {
          p.then(void 0, (err) => {
            reportCallbackError(consumerCallbackName(this.consumer), err);
          });
        }
      } catch (err) {
        reportCallbackError(consumerCallbackName(this.consumer), err);
      }
    }
  }
  notify(n) {
    if (this.listeners.length > 0) {
      (() => {
        this.listeners.forEach((l) => {
          const qi = l;
          if (!qi.done) {
            qi.push(n);
          }
        });
      })();
    }
  }
  async resetPending() {
    if (this.inReset || this.consumer.isResetting()) {
      return Promise.resolve(true);
    }
    this.inReset = true;
    const v = this.bind ? this.resetPendingNoInfo() : this.resetPendingWithInfo();
    const tf = await v;
    this.inReset = false;
    return tf;
  }
  resetPendingNoInfo() {
    this.pending.msgs = 0;
    this.pending.bytes = 0;
    this.pending.requests = 0;
    this.pull(this.pullOptions());
    return Promise.resolve(true);
  }
  async resetPendingWithInfo() {
    let notFound = 0;
    let streamNotFound = 0;
    const bo = backoff([this.opts.expires || 3e4]);
    let attempt = 0;
    while (true) {
      if (this.done) {
        return false;
      }
      if (this.consumer.api.nc.isClosed()) {
        return false;
      }
      try {
        await this.consumer.info();
        notFound = 0;
        this.pending.msgs = 0;
        this.pending.bytes = 0;
        this.pending.requests = 0;
        this.pull(this.pullOptions());
        return true;
      } catch (err) {
        if (err instanceof errors.ClosedConnectionError) {
          this.stop(err);
          return false;
        }
        if (err.message === "stream not found") {
          streamNotFound++;
          this.notify({ type: "stream_not_found", name: this.consumer.stream });
          if (!this.isConsume || this.abortOnMissingResource) {
            this.stop(err);
            return false;
          }
        } else if (err.message === "consumer not found") {
          notFound++;
          this.notify({
            type: "consumer_not_found",
            name: this.consumer.name,
            stream: this.consumer.stream,
            count: notFound
          });
          if (!this.isConsume || this.abortOnMissingResource) {
            if (this.consumer.ordered) {
              const ocs = this.consumer.orderedConsumerState;
              ocs.needsReset = true;
            }
            this.stop(err);
            return false;
          }
          if (this.consumer.ordered) {
            this.reset();
            return false;
          }
        } else {
          notFound = 0;
          streamNotFound = 0;
        }
        const to = bo.backoff(attempt);
        const de = delay(to);
        await Promise.race([de, this.consumer.api.nc.closed()]);
        de.cancel();
        attempt++;
      }
    }
  }
  pull(opts) {
    if (this.consumer.isResetting()) {
      return;
    }
    this.pending.bytes += opts.max_bytes ?? 0;
    this.pending.msgs += opts.batch ?? 0;
    this.pending.requests++;
    const nc = this.consumer.api.nc;
    const subj = `${this.consumer.api.prefix}.CONSUMER.MSG.NEXT.${this.consumer.stream}.${this.consumer.name}`;
    const reply = this.inbox;
    const serial = this.consumer.serial;
    this._push(() => {
      if (serial !== this.consumer.serial) {
        return;
      }
      nc.publish(subj, JSON.stringify(opts), { reply });
      this.notify({ type: "next", options: opts });
    });
  }
  pullOptions() {
    const batch = this.opts.max_messages - this.pending.msgs;
    const max_bytes = this.opts.max_bytes - this.pending.bytes;
    const idle_heartbeat = nanos(this.opts.idle_heartbeat);
    const expires = nanos(this.opts.expires);
    const opts = { batch, max_bytes, idle_heartbeat, expires };
    if (this.isPinned && this.natsPinId !== "") {
      opts.id = this.natsPinId;
    }
    if (isOverflowOptions(this.opts)) {
      opts.group = this.opts.group;
      if (this.opts.min_pending) {
        opts.min_pending = this.opts.min_pending;
      }
      if (this.opts.min_ack_pending) {
        opts.min_ack_pending = this.opts.min_ack_pending;
      }
    }
    if (isPrioritizedOptions(this.opts)) {
      opts.group = this.opts.group;
      opts.priority = this.opts.priority;
    }
    return opts;
  }
  close() {
    this.stop();
    return this.iterClosed;
  }
  closed() {
    return this.iterClosed;
  }
  clearTimers() {
    this.monitor?.cancel();
    this.monitor = null;
  }
  stop(err) {
    if (this.done) {
      return;
    }
    this.consumer.api.nc.removeCloseListener(this.closeListener);
    this.sub?.unsubscribe();
    this.clearTimers();
    this.statusIterator?.stop();
    this._push(() => {
      super.stop(err);
      this.listeners.forEach((iter) => {
        iter.stop();
      });
    });
  }
  parseOptions(opts, refilling = false) {
    const args = opts || {};
    args.max_messages = args.max_messages || 0;
    args.max_bytes = args.max_bytes || 0;
    if (args.max_messages !== 0 && args.max_bytes !== 0) {
      throw errors.InvalidArgumentError.format(["max_messages", "max_bytes"], "are mutually exclusive");
    }
    if (args.max_messages === 0) {
      args.max_messages = 100;
    }
    args.expires = args.expires || 3e4;
    if (args.expires < 1e3) {
      throw errors.InvalidArgumentError.format("expires", "must be at least 1000ms");
    }
    args.idle_heartbeat = args.idle_heartbeat || args.expires / 2;
    args.idle_heartbeat = args.idle_heartbeat > 3e4 ? 3e4 : args.idle_heartbeat;
    if (args.idle_heartbeat < 500) {
      args.idle_heartbeat = 500;
    }
    if (refilling) {
      const minMsgs = Math.round(args.max_messages * 0.75) || 1;
      args.threshold_messages = args.threshold_messages || minMsgs;
      const minBytes = Math.round(args.max_bytes * 0.75) || 1;
      args.threshold_bytes = args.threshold_bytes || minBytes;
    }
    if (isOverflowOptions(opts)) {
      const { min, ok } = this.consumer.api.nc.features.get(Feature.JS_PRIORITY_GROUPS);
      if (!ok) {
        throw new Error(`priority_groups require server ${min}`);
      }
      validateOverflowPullOptions(opts);
      if (opts.group) {
        args.group = opts.group;
      }
      if (opts.min_ack_pending) {
        args.min_ack_pending = opts.min_ack_pending;
      }
      if (opts.min_pending) {
        args.min_pending = opts.min_pending;
      }
    } else if (isPrioritizedOptions(opts)) {
      validatePrioritizedPullOptions(opts);
      if (opts.group) {
        args.group = opts.group;
      }
      if (typeof opts.priority === "number") {
        args.priority = opts.priority;
      }
    }
    return args;
  }
  status() {
    const iter = new QueuedIteratorImpl();
    this.listeners.push(iter);
    return iter;
  }
};
var PullConsumerImpl = class {
  api;
  _info;
  stream;
  name;
  opts;
  type;
  messages;
  // an ordered fetch is recreating the consumer before it has its messages
  fetching = false;
  ordered;
  serial;
  orderedConsumerState;
  constructor(api, info, opts = null) {
    this.api = api;
    this._info = info;
    this.name = info.name;
    this.stream = info.stream_name;
    this.ordered = opts !== null;
    this.opts = opts || {};
    this.serial = 1;
    this.type = PullConsumerType.Unset;
  }
  debug() {
    console.log({
      serial: this.serial,
      cursor: this.orderedConsumerState?.cursor
    });
  }
  isPullConsumer() {
    return true;
  }
  isPushConsumer() {
    return false;
  }
  consume(opts = {
    max_messages: 100,
    expires: 3e4
  }) {
    opts = { ...opts };
    if (this.ordered) {
      if (opts.bind) {
        return Promise.reject(errors.InvalidArgumentError.format("bind", "is not supported"));
      }
      if (this.type === PullConsumerType.Fetch) {
        return Promise.reject(new errors.InvalidOperationError("ordered consumer initialized as fetch"));
      }
      if (this.type === PullConsumerType.Consume) {
        return Promise.reject(new errors.InvalidOperationError("ordered consumer doesn't support concurrent consume"));
      }
      this.type = PullConsumerType.Consume;
    }
    return Promise.resolve(new PullConsumerMessagesImpl(this, opts, true));
  }
  async fetch(opts = {
    max_messages: 100,
    expires: 3e4
  }) {
    opts = { ...opts };
    if (this.ordered) {
      if (opts.group) {
        return Promise.reject(errors.InvalidArgumentError.format("group", "ordered consumers don't support priority groups"));
      }
      if (opts.bind) {
        return Promise.reject(errors.InvalidArgumentError.format("bind", "is not supported"));
      }
      if (this.type === PullConsumerType.Consume) {
        return Promise.reject(new errors.InvalidOperationError("ordered consumer already initialized as consume"));
      }
      if (this.fetching || this.messages?.done === false) {
        return Promise.reject(new errors.InvalidOperationError("ordered consumer doesn't support concurrent fetch"));
      }
      if (this.ordered) {
        if (this.orderedConsumerState?.cursor?.deliver_seq) {
          this._info.config.opt_start_seq = this.orderedConsumerState?.cursor.stream_seq + 1;
        }
        if (this.orderedConsumerState?.needsReset === true || this.isResetting()) {
          this.fetching = true;
          try {
            await this._reset();
          } finally {
            this.fetching = false;
          }
        }
      }
      this.type = PullConsumerType.Fetch;
    }
    const m = new PullConsumerMessagesImpl(this, opts);
    if (this.ordered) {
      this.messages = m;
    }
    return Promise.resolve(m);
  }
  async next(opts = { expires: 3e4 }) {
    opts = { ...opts };
    const fopts = opts;
    fopts.max_messages = 1;
    const iter = await this.fetch(fopts);
    try {
      for await (const m of iter) {
        return m;
      }
    } catch (err) {
      return Promise.reject(err);
    }
    return null;
  }
  delete() {
    const { stream_name, name } = this._info;
    return this.api.delete(stream_name, name);
  }
  /**
   * True while an ordered consumer is being recreated: the name for the
   * new consumer is set, but the server hasn't created it yet.
   */
  isResetting() {
    return this.ordered && this._info.name !== this.name;
  }
  getConsumerOpts() {
    const ocs = this.orderedConsumerState;
    this.serial++;
    this.name = `${ocs.namePrefix}_${this.serial}`;
    const conf = Object.assign({}, this._info.config, {
      name: this.name,
      deliver_policy: DeliverPolicy.StartSequence,
      opt_start_seq: ocs.cursor.stream_seq + 1,
      ack_policy: AckPolicy.None,
      num_replicas: 1
    });
    delete conf.metadata;
    return conf;
  }
  async _reset() {
    if (this.messages === void 0) {
      throw new Error("not possible to reset");
    }
    this.delete().catch(() => {
    });
    const conf = this.getConsumerOpts();
    const ci = await this.api.add(this.stream, conf);
    this._info = ci;
    const ocs = this.orderedConsumerState;
    ocs.cursor.deliver_seq = 0;
    ocs.needsReset = false;
    return ci;
  }
  async info(cached = false) {
    if (cached) {
      return Promise.resolve(this._info);
    }
    const { stream_name, name } = this._info;
    const ci = await this.api.info(stream_name, name);
    if (ci.name === this._info.name) {
      this._info = ci;
    }
    return ci;
  }
};
function validateOverflowPullOptions(opts) {
  if (isOverflowOptions(opts)) {
    minValidation("group", opts.group);
    if (opts.group.length > 16) {
      throw errors.InvalidArgumentError.format("group", "must be 16 characters or less");
    }
    const { min_pending, min_ack_pending } = opts;
    if (min_pending && typeof min_pending !== "number") {
      throw errors.InvalidArgumentError.format(["min_pending"], "must be a number");
    }
    if (min_ack_pending && typeof min_ack_pending !== "number") {
      throw errors.InvalidArgumentError.format(["min_ack_pending"], "must be a number");
    }
  }
}
function validatePrioritizedPullOptions(opts) {
  if (isPrioritizedOptions(opts)) {
    minValidation("group", opts.group);
    if (opts.group.length > 16) {
      throw errors.InvalidArgumentError.format("group", "must be 16 characters or less");
    }
    const { priority } = opts;
    if (priority && typeof priority !== "number") {
      throw errors.InvalidArgumentError.format(["priority"], "must be a number");
    }
  }
}

// ../../agent_board/viewer/node_modules/@nats-io/jetstream/lib/esm/pushconsumer.js
var PushConsumerMessagesImpl = class extends QueuedIteratorImpl {
  consumer;
  sub;
  monitor;
  listeners;
  abortOnMissingResource;
  callback;
  ordered;
  cursor;
  namePrefix;
  deliverPrefix;
  serial;
  createFails;
  statusIterator;
  cancelables;
  lastFlowControlSubject;
  // set as soon as stop() is called - done is only set once the iterator
  // processes the stop
  stopping;
  constructor(c, userOptions = {}, internalOptions = {}) {
    super();
    this.consumer = c;
    this.monitor = null;
    this.listeners = [];
    this.cancelables = [];
    this.stopping = false;
    this.lastFlowControlSubject = null;
    this.abortOnMissingResource = userOptions.abort_on_missing_resource === true;
    this.callback = userOptions.callback || null;
    this.noIterator = this.callback !== null;
    this.namePrefix = null;
    this.deliverPrefix = null;
    this.ordered = internalOptions.ordered === true;
    this.serial = 1;
    if (this.ordered) {
      this.namePrefix = internalOptions.name_prefix ?? `oc_${nuid2.next()}`;
      this.deliverPrefix = internalOptions.deliver_prefix ?? createInbox(this.consumer.api.nc.options.inboxPrefix);
      this.cursor = { stream_seq: 1, deliver_seq: 0 };
      const startSeq = c._info.config.opt_start_seq || 0;
      this.cursor.stream_seq = startSeq > 0 ? startSeq - 1 : 0;
      this.createFails = 0;
    }
    this.start();
  }
  reset() {
    const { name } = this.consumer._info?.config;
    if (name) {
      this.consumer.api.delete(this.consumer.stream, name).catch(() => {
      });
    }
    const config = this.getConsumerOpts();
    this.cursor.deliver_seq = 0;
    this.consumer.name = config.name;
    this.consumer.serial = this.serial;
    this.consumer.api.nc._resub(this.sub, config.deliver_subject);
    this.consumer.api.add(this.consumer.stream, config).then((ci) => {
      this.createFails = 0;
      this.consumer._info = ci;
      this.notify({ type: "ordered_consumer_recreated", name: ci.name });
    }).catch((err) => {
      if (this.stopping) {
        return;
      }
      this.createFails++;
      if (err.message === "stream not found") {
        this.notify({
          type: "stream_not_found",
          name: this.consumer.stream,
          consumerCreateFails: this.createFails
        });
        if (this.abortOnMissingResource) {
          this.stop(err);
          return;
        }
      }
      if (this.createFails >= 30 && this.received === 0) {
        this.stop(err);
        return;
      }
      const bo = backoff();
      const c = delay(bo.backoff(this.createFails));
      c.then(() => {
        if (!this.stopping) {
          this.reset();
        }
      }).catch(() => {
      }).finally(() => {
        const idx = this.cancelables.indexOf(c);
        if (idx !== -1) {
          this.cancelables.splice(idx, 1);
        }
      });
      this.cancelables.push(c);
    });
  }
  getConsumerOpts() {
    const src = Object.assign({}, this.consumer._info.config);
    this.serial++;
    const name = `${this.namePrefix}_${this.serial}`;
    return Object.assign(src, {
      name,
      deliver_policy: DeliverPolicy.StartSequence,
      opt_start_seq: this.cursor.stream_seq + 1,
      ack_policy: AckPolicy.None,
      num_replicas: 1,
      flow_control: true,
      idle_heartbeat: nanos(30 * 1e3),
      deliver_subject: `${this.deliverPrefix}.${this.serial}`
    });
  }
  closed() {
    return this.iterClosed;
  }
  close() {
    this.stop();
    return this.iterClosed;
  }
  stop(err) {
    if (this.done || this.stopping) {
      return;
    }
    this.stopping = true;
    this.statusIterator?.stop();
    this.monitor?.cancel();
    this.monitor = null;
    this.cancelables.forEach((c) => {
      c.cancel();
    });
    Promise.all(this.cancelables).then(() => {
      this.cancelables = [];
    }).catch(() => {
    }).finally(() => {
      this._push(() => {
        super.stop(err);
        this.listeners.forEach((n) => {
          n.stop();
        });
      });
    });
  }
  _push(r) {
    if (!this.callback) {
      super.push(r);
    } else {
      if (typeof r === "function") {
        try {
          r();
        } catch (err) {
          this.stop(err);
        }
        return;
      }
      this.received++;
      try {
        const p = this.callback(r);
        if (typeof p?.then === "function") {
          p.then(void 0, (err) => {
            reportCallbackError(consumerCallbackName(this.consumer), err);
          });
        }
        this.processed++;
      } catch (err) {
        reportCallbackError(consumerCallbackName(this.consumer), err);
      }
    }
  }
  status() {
    const iter = new QueuedIteratorImpl();
    this.listeners.push(iter);
    return iter;
  }
  start() {
    const { deliver_subject: subject, deliver_group: queue, idle_heartbeat: hbNanos } = this.consumer._info.config;
    if (!subject) {
      throw new Error("bad consumer info");
    }
    if (hbNanos) {
      const ms = millis(hbNanos);
      this.monitor = new IdleHeartbeatMonitor(ms, (count) => {
        this.notify({ type: "heartbeats_missed", count });
        if (this.ordered) {
          this.reset();
        }
        return false;
      }, { maxOut: 2 });
    }
    this.statusIterator = this.consumer.api.nc.status();
    (async () => {
      for await (const s of this.statusIterator) {
        switch (s.type) {
          case "disconnect":
            this.monitor?.cancel();
            break;
          case "reconnect":
            this.monitor?.restart();
            break;
          case "error":
            if (this.isFlowControlViolation(s.error)) {
              this.stop(s.error);
            }
            break;
          default:
        }
      }
    })();
    this.sub = this.consumer.api.nc.subscribe(subject, {
      queue,
      callback: (err, msg) => {
        if (err) {
          this.stop(err);
          return;
        }
        this.monitor?.work();
        const isProtocol = this.ordered ? msg.subject.indexOf(this?.deliverPrefix) === 0 : msg.subject === subject;
        if (isProtocol) {
          if (msg.subject !== this.sub.getSubject()) {
            return;
          }
          const status2 = new JetStreamStatus(msg);
          if (status2.isFlowControlRequest()) {
            this._push(() => {
              this.lastFlowControlSubject = msg.reply || null;
              msg.respond();
              this.notify({ type: "flow_control" });
            });
            return;
          }
          if (status2.isIdleHeartbeat()) {
            const lastConsumerSequence = parseInt(msg.headers?.get(JsHeaders.LastConsumerSeqHdr) || "0");
            const lastStreamSequence = parseInt(msg.headers?.get(JsHeaders.LastStreamSeqHdr) ?? "0");
            const maybeStuck = msg.headers?.get(JsHeaders.ConsumerStalledHdr);
            const stalled = typeof maybeStuck === "string" && maybeStuck !== "";
            this.notify({
              type: "heartbeat",
              lastStreamSequence,
              lastConsumerSequence,
              stalled
            });
            if (stalled) {
              this.lastFlowControlSubject = maybeStuck;
              msg.publisher.publish(maybeStuck, Empty);
            } else if (this.ordered && lastConsumerSequence !== this.cursor.deliver_seq) {
              this.reset();
            }
            return;
          }
          const code = status2.code;
          const description = status2.description;
          if (status2.isConsumerDeleted()) {
            this.notify({ type: "consumer_deleted", code, description });
          }
          if (this.abortOnMissingResource) {
            this._push(() => {
              this.stop(status2.toError());
            });
            return;
          }
        } else {
          const m = toJsMsg(msg);
          if (this.ordered) {
            const dseq = m.info.deliverySequence;
            if (dseq !== this.cursor.deliver_seq + 1) {
              this.reset();
              return;
            }
            this.cursor.deliver_seq = dseq;
            this.cursor.stream_seq = m.info.streamSequence;
          }
          this._push(m);
        }
      }
    });
    this.sub.closed.then(() => {
      this._push(() => {
        this.stop();
      });
    });
    this.closed().then(() => {
      this.sub?.unsubscribe();
    });
  }
  // returns true if the error is a publish permissions violation
  // for a flow control response or stalled notification for this consumer
  isFlowControlViolation(err) {
    if (!(err instanceof errors.PermissionViolationError)) {
      return false;
    }
    if (err.operation !== "publish" || !err.subject) {
      return false;
    }
    return err.subject === this.lastFlowControlSubject;
  }
  notify(n) {
    if (this.listeners.length > 0) {
      (() => {
        this.listeners.forEach((l) => {
          const qi = l;
          if (!qi.done) {
            qi.push(n);
          }
        });
      })();
    }
  }
};
var PushConsumerImpl = class {
  api;
  _info;
  stream;
  name;
  bound;
  ordered;
  started;
  serial;
  opts;
  constructor(api, info, opts = {}) {
    this.api = api;
    this._info = info;
    this.stream = info.stream_name;
    this.name = info.name;
    this.bound = opts.bound === true;
    this.started = false;
    this.opts = opts;
    this.serial = 0;
    this.ordered = opts.ordered || false;
    if (this.ordered) {
      this.serial = 1;
    }
  }
  consume(userOptions = {}) {
    userOptions = { ...userOptions };
    if (this.started) {
      return Promise.reject(new errors.InvalidOperationError("consumer already started"));
    }
    if (!this._info.config.deliver_subject) {
      return Promise.reject(new Error("deliver_subject is not set, not a push consumer"));
    }
    if (!this._info.config.deliver_group && this._info.push_bound) {
      return Promise.reject(new errors.InvalidOperationError("consumer is already bound"));
    }
    const v = new PushConsumerMessagesImpl(this, userOptions, this.opts);
    this.started = true;
    v.closed().then(() => {
      this.started = false;
    });
    return Promise.resolve(v);
  }
  delete() {
    if (this.bound) {
      return Promise.reject(new errors.InvalidOperationError("bound consumers cannot delete"));
    }
    const { stream_name, name } = this._info;
    return this.api.delete(stream_name, name);
  }
  async info(cached) {
    if (this.bound) {
      return Promise.reject(new errors.InvalidOperationError("bound consumers cannot info"));
    }
    if (cached) {
      return Promise.resolve(this._info);
    }
    const info = await this.api.info(this.stream, this.name);
    this._info = info;
    return info;
  }
  isPullConsumer() {
    return false;
  }
  isPushConsumer() {
    return true;
  }
};
var DeliveryTracker = class {
  // consumer that is currently delivering - changes when the ordered
  // consumer is recreated (delivery sequences restart)
  current;
  // consumer and delivery sequence of the last received message
  consumer;
  seq;
  done;
  constructor(name) {
    this.current = name;
    this.consumer = name;
    this.seq = 0;
    this.done = false;
  }
  received(m) {
    this.consumer = m.info.consumer;
    this.seq = m.info.deliverySequence;
  }
  // returns true if the notification confirms all messages were received
  isComplete(s) {
    if (s.type === "ordered_consumer_recreated") {
      this.current = s.name;
      return false;
    }
    if (s.type === "heartbeat" && !s.stalled) {
      const seq2 = this.consumer === this.current ? this.seq : 0;
      return s.lastConsumerSequence === seq2;
    }
    return false;
  }
  // the consumer can close without an error (ie the connection closed) -
  // if that happens before all messages were received, that is an error
  closeError(err, msg) {
    if (err) {
      return err;
    }
    return this.done ? void 0 : new Error(msg);
  }
};

// ../../agent_board/viewer/node_modules/@nats-io/jetstream/lib/esm/jsmstream_api.js
function convertStreamSourceDomain(s) {
  if (s === void 0) {
    return void 0;
  }
  const { domain } = s;
  if (domain === void 0) {
    return s;
  }
  const copy2 = Object.assign({}, s);
  delete copy2.domain;
  if (domain === "") {
    return copy2;
  }
  if (copy2.external) {
    throw InvalidArgumentError.format(["domain", "external"], "are mutually exclusive");
  }
  copy2.external = { api: `$JS.${domain}.API` };
  return copy2;
}
var ConsumersImpl = class {
  api;
  notified;
  constructor(api) {
    this.api = api;
    this.notified = false;
  }
  checkVersion() {
    const fv = this.api.nc.features.get(Feature.JS_SIMPLIFICATION);
    if (!fv.ok) {
      return Promise.reject(new Error(`consumers framework is only supported on servers ${fv.min} or better`));
    }
    return Promise.resolve();
  }
  async getPushConsumer(stream, name) {
    await this.checkVersion();
    minValidation("stream", stream);
    if (typeof name === "string") {
      minValidation("name", name);
      const ci = await this.api.info(stream, name);
      if (typeof ci.config.deliver_subject !== "string") {
        return Promise.reject(new Error("not a push consumer"));
      }
      return new PushConsumerImpl(this.api, ci);
    } else if (name === void 0) {
      return this.getOrderedPushConsumer(stream);
    } else if (isOrderedPushConsumerOptions(name)) {
      const opts = name;
      return this.getOrderedPushConsumer(stream, opts);
    }
    return Promise.reject(new Error("unsupported push consumer type"));
  }
  async getOrderedPushConsumer(stream, opts = {}) {
    opts = Object.assign({}, opts);
    let { name_prefix, deliver_prefix, filter_subjects } = opts;
    delete opts.deliver_prefix;
    delete opts.name_prefix;
    delete opts.filter_subjects;
    if (typeof opts.opt_start_seq === "number") {
      opts.deliver_policy = DeliverPolicy.StartSequence;
    }
    if (typeof opts.opt_start_time === "string") {
      opts.deliver_policy = DeliverPolicy.StartTime;
    }
    name_prefix = name_prefix || `oc_${nuid2.next()}`;
    minValidation("name_prefix", name_prefix);
    deliver_prefix = deliver_prefix || createInbox(this.api.getOptions().watcherPrefix);
    const cc2 = Object.assign({}, opts);
    cc2.ack_policy = AckPolicy.None;
    cc2.inactive_threshold = nanos(typeof opts.inactive_threshold === "number" && opts.inactive_threshold > 0 ? opts.inactive_threshold : 5 * 60 * 1e3);
    cc2.num_replicas = 1;
    cc2.max_deliver = 1;
    cc2.flow_control = true;
    cc2.idle_heartbeat = nanos(3e4);
    if (Array.isArray(filter_subjects)) {
      cc2.filter_subjects = filter_subjects;
    }
    if (typeof filter_subjects === "string") {
      cc2.filter_subject = filter_subjects;
    }
    if (typeof cc2.filter_subjects === "undefined" && typeof cc2.filter_subject === "undefined") {
      cc2.filter_subject = ">";
    }
    cc2.name = `${name_prefix}_1`;
    cc2.deliver_subject = `${deliver_prefix}.1`;
    const ci = await this.api.add(stream, cc2);
    const iopts = {
      name_prefix,
      deliver_prefix,
      ordered: true
    };
    return new PushConsumerImpl(this.api, ci, iopts);
  }
  getBoundPushConsumer(opts) {
    if (isBoundPushConsumerOptions(opts)) {
      const ci = { config: opts };
      return Promise.resolve(new PushConsumerImpl(this.api, ci, { bound: true }));
    } else {
      return Promise.reject(errors.InvalidArgumentError.format("deliver_subject", "is required"));
    }
  }
  async get(stream, name) {
    await this.checkVersion();
    if (typeof name === "string") {
      const ci = await this.api.info(stream, name);
      if (typeof ci.config.deliver_subject === "string") {
        return Promise.reject(new Error("not a pull consumer"));
      } else {
        return new PullConsumerImpl(this.api, ci);
      }
    } else {
      return this.ordered(stream, name);
    }
  }
  getConsumerFromInfo(ci) {
    if (typeof ci.config.deliver_subject === "string") {
      throw new Error("not a pull consumer");
    }
    return new PullConsumerImpl(this.api, ci);
  }
  async ordered(stream, opts = {}) {
    await this.checkVersion();
    const impl = this.api;
    const sapi = new StreamAPIImpl(impl.nc, impl.opts);
    await sapi.info(stream);
    if (typeof opts.name_prefix === "string") {
      minValidation("name_prefix", opts.name_prefix);
    }
    opts.name_prefix = opts.name_prefix || nuid2.next();
    const name = `${opts.name_prefix}_1`;
    const config = {
      name,
      deliver_policy: DeliverPolicy.StartSequence,
      opt_start_seq: opts.opt_start_seq || 1,
      ack_policy: AckPolicy.None,
      inactive_threshold: nanos(5 * 60 * 1e3),
      num_replicas: 1,
      max_deliver: 1,
      mem_storage: true
    };
    if (opts.headers_only === true) {
      config.headers_only = true;
    }
    if (Array.isArray(opts.filter_subjects)) {
      config.filter_subjects = opts.filter_subjects;
    }
    if (typeof opts.filter_subjects === "string") {
      config.filter_subject = opts.filter_subjects;
    }
    if (opts.replay_policy) {
      config.replay_policy = opts.replay_policy;
    }
    config.deliver_policy = opts.deliver_policy || DeliverPolicy.StartSequence;
    if (opts.deliver_policy === DeliverPolicy.All || opts.deliver_policy === DeliverPolicy.LastPerSubject || opts.deliver_policy === DeliverPolicy.New || opts.deliver_policy === DeliverPolicy.Last) {
      delete config.opt_start_seq;
      config.deliver_policy = opts.deliver_policy;
    }
    if (config.deliver_policy === DeliverPolicy.LastPerSubject) {
      if (typeof config.filter_subjects === "undefined" && typeof config.filter_subject === "undefined") {
        config.filter_subject = ">";
      }
    }
    if (opts.opt_start_time) {
      delete config.opt_start_seq;
      config.deliver_policy = DeliverPolicy.StartTime;
      config.opt_start_time = opts.opt_start_time;
    }
    if (opts.inactive_threshold) {
      config.inactive_threshold = nanos(opts.inactive_threshold);
    }
    const ci = await this.api.add(stream, config);
    return Promise.resolve(new PullConsumerImpl(this.api, ci, opts));
  }
};
var StreamImpl = class _StreamImpl {
  api;
  _info;
  constructor(api, info) {
    this.api = api;
    this._info = info;
  }
  get name() {
    return this._info.config.name;
  }
  alternates() {
    return this.info().then((si) => {
      return si.alternates ? si.alternates : [];
    });
  }
  async best() {
    await this.info();
    if (this._info.alternates) {
      const asi = await this.api.info(this._info.alternates[0].name);
      return new _StreamImpl(this.api, asi);
    } else {
      return this;
    }
  }
  info(cached = false, opts) {
    if (cached) {
      return Promise.resolve(this._info);
    }
    return this.api.info(this.name, opts).then((si) => {
      this._info = si;
      return this._info;
    });
  }
  getConsumer(name) {
    return new ConsumersImpl(new ConsumerAPIImpl(this.api.nc, this.api.opts)).get(this.name, name);
  }
  getPushConsumer(name) {
    return new ConsumersImpl(new ConsumerAPIImpl(this.api.nc, this.api.opts)).getPushConsumer(this.name, name);
  }
  getMessage(query) {
    return this.api.getMessage(this.name, query);
  }
  deleteMessage(seq2, erase = true) {
    return this.api.deleteMessage(this.name, seq2, erase);
  }
  resetConsumer(name, seq2) {
    return new ConsumerAPIImpl(this.api.nc, this.api.opts).reset(this.name, name, seq2);
  }
};
var StreamAPIImpl = class extends BaseApiClientImpl {
  constructor(nc, opts) {
    super(nc, opts);
  }
  checkStreamConfigVersions(cfg) {
    const nci = this.nc;
    if (cfg.metadata) {
      const { min, ok } = nci.features.get(Feature.JS_STREAM_CONSUMER_METADATA);
      if (!ok) {
        throw new Error(`stream 'metadata' requires server ${min}`);
      }
    }
    if (cfg.first_seq) {
      const { min, ok } = nci.features.get(Feature.JS_STREAM_FIRST_SEQ);
      if (!ok) {
        throw new Error(`stream 'first_seq' requires server ${min}`);
      }
    }
    if (cfg.subject_transform) {
      const { min, ok } = nci.features.get(Feature.JS_STREAM_SUBJECT_TRANSFORM);
      if (!ok) {
        throw new Error(`stream 'subject_transform' requires server ${min}`);
      }
    }
    if (cfg.compression) {
      const { min, ok } = nci.features.get(Feature.JS_STREAM_COMPRESSION);
      if (!ok) {
        throw new Error(`stream 'compression' requires server ${min}`);
      }
    }
    if (cfg.consumer_limits) {
      const { min, ok } = nci.features.get(Feature.JS_DEFAULT_CONSUMER_LIMITS);
      if (!ok) {
        throw new Error(`stream 'consumer_limits' requires server ${min}`);
      }
    }
    function validateStreamSource(context, src) {
      const count = src?.subject_transforms?.length || 0;
      if (count > 0) {
        const { min, ok } = nci.features.get(Feature.JS_STREAM_SOURCE_SUBJECT_TRANSFORM);
        if (!ok) {
          throw new Error(`${context} 'subject_transforms' requires server ${min}`);
        }
      }
    }
    if (cfg.sources) {
      cfg.sources.forEach((src) => {
        validateStreamSource("stream sources", src);
      });
    }
    if (cfg.mirror) {
      validateStreamSource("stream mirror", cfg.mirror);
    }
  }
  // mirrors server/jetstream_versioning.go:setStaticStreamMetadata
  minStreamApi(c) {
    if (c.allow_batched === true || c.mirror?.consumer || c.sources?.some((s) => s.consumer))
      return 4;
    if (c.allow_msg_counter === true || c.allow_atomic === true || c.allow_msg_schedules === true || c.persist_mode === PersistMode.Async)
      return 2;
    if (c.allow_msg_ttl === true || typeof c.subject_delete_marker_ttl === "number" && c.subject_delete_marker_ttl > 0)
      return 1;
    return 0;
  }
  requiredApiOpts(c) {
    if (!this.sendRequiredApiLevel())
      return {};
    const minApiVersion = this.minStreamApi(c);
    return minApiVersion > 0 ? { minApiVersion } : {};
  }
  async add(cfg) {
    this.checkStreamConfigVersions(cfg);
    validateStreamName(cfg.name);
    cfg.mirror = convertStreamSourceDomain(cfg.mirror);
    cfg.sources = cfg.sources?.map(convertStreamSourceDomain);
    const r = await this._request(`${this.prefix}.STREAM.CREATE.${cfg.name}`, cfg, this.requiredApiOpts(cfg));
    const si = r;
    this._fixInfo(si);
    return si;
  }
  async delete(stream) {
    validateStreamName(stream);
    const r = await this._request(`${this.prefix}.STREAM.DELETE.${stream}`);
    const cr = r;
    return cr.success;
  }
  async update(name, cfg = {}) {
    if (typeof name === "object") {
      const sc = name;
      name = sc.name;
      cfg = sc;
      console.trace(`\x1B[33m >> streams.update(config: StreamConfig) api changed to streams.update(name: string, config: StreamUpdateConfig) - this shim will be removed - update your code.  \x1B[0m`);
    }
    this.checkStreamConfigVersions(cfg);
    validateStreamName(name);
    const old = await this.info(name);
    const update = Object.assign(old.config, cfg);
    update.mirror = convertStreamSourceDomain(update.mirror);
    update.sources = update.sources?.map(convertStreamSourceDomain);
    const r = await this._request(`${this.prefix}.STREAM.UPDATE.${name}`, update, this.requiredApiOpts(cfg));
    const si = r;
    this._fixInfo(si);
    return si;
  }
  async info(name, data) {
    validateStreamName(name);
    const subj = `${this.prefix}.STREAM.INFO.${name}`;
    const r = await this._request(subj, data);
    let si = r;
    let { total, limit } = si;
    let have = si.state.subjects ? Object.getOwnPropertyNames(si.state.subjects).length : 1;
    if (total && total > have) {
      const infos = [si];
      const paged = data || {};
      let i = 0;
      while (total > have) {
        i++;
        paged.offset = limit * i;
        const r2 = await this._request(subj, paged);
        total = r2.total;
        infos.push(r2);
        const count = Object.getOwnPropertyNames(r2.state.subjects).length;
        have += count;
        if (count < limit) {
          break;
        }
      }
      let subjects = {};
      for (let i2 = 0; i2 < infos.length; i2++) {
        si = infos[i2];
        if (si.state.subjects) {
          subjects = Object.assign(subjects, si.state.subjects);
        }
      }
      si.offset = 0;
      si.total = 0;
      si.limit = 0;
      si.state.subjects = subjects;
    }
    this._fixInfo(si);
    return si;
  }
  list(subject = "") {
    const payload = subject?.length ? { subject } : {};
    const listerFilter = (v) => {
      const slr = v;
      slr.streams.forEach((si) => {
        this._fixInfo(si);
      });
      return slr.streams;
    };
    const subj = `${this.prefix}.STREAM.LIST`;
    return new ListerImpl(subj, listerFilter, this, payload);
  }
  // FIXME: init of sealed, deny_delete, deny_purge shouldn't be necessary
  //  https://github.com/nats-io/nats-server/issues/2633
  _fixInfo(si) {
    si.config.sealed = si.config.sealed || false;
    si.config.deny_delete = si.config.deny_delete || false;
    si.config.deny_purge = si.config.deny_purge || false;
    si.config.allow_rollup_hdrs = si.config.allow_rollup_hdrs || false;
  }
  async purge(name, opts) {
    if (opts) {
      const { keep, seq: seq2 } = opts;
      if (typeof keep === "number" && typeof seq2 === "number") {
        throw InvalidArgumentError.format(["keep", "seq"], "are mutually exclusive");
      }
    }
    validateStreamName(name);
    const v = await this._request(`${this.prefix}.STREAM.PURGE.${name}`, opts);
    return v;
  }
  async deleteMessage(stream, seq2, erase = true) {
    validateStreamName(stream);
    const dr = { seq: seq2 };
    if (!erase) {
      dr.no_erase = true;
    }
    const r = await this._request(`${this.prefix}.STREAM.MSG.DELETE.${stream}`, dr);
    const cr = r;
    return cr.success;
  }
  async getMessage(stream, query) {
    validateStreamName(stream);
    try {
      const r = await this._request(`${this.prefix}.STREAM.MSG.GET.${stream}`, query);
      const sm = r;
      return new StoredMsgImpl(sm);
    } catch (err) {
      if (err instanceof JetStreamApiError && err.code === JetStreamApiCodes.NoMessageFound) {
        return null;
      }
      return Promise.reject(err);
    }
  }
  find(subject) {
    return this.findStream(subject);
  }
  names(subject = "") {
    const payload = subject?.length ? { subject } : {};
    const listerFilter = (v) => {
      const sr = v;
      return sr.streams;
    };
    const subj = `${this.prefix}.STREAM.NAMES`;
    return new ListerImpl(subj, listerFilter, this, payload);
  }
  async get(name) {
    const si = await this.info(name);
    return Promise.resolve(new StreamImpl(this, si));
  }
};
var StoredMsgImpl = class {
  _header;
  smr;
  static jc;
  constructor(smr) {
    this.smr = smr;
  }
  get pending() {
    return 0;
  }
  get lastSequence() {
    return 0;
  }
  get subject() {
    return this.smr.message.subject;
  }
  get seq() {
    return this.smr.message.seq;
  }
  get timestamp() {
    return this.smr.message.time;
  }
  get time() {
    return new Date(Date.parse(this.timestamp));
  }
  get data() {
    return this.smr.message.data ? this._parse(this.smr.message.data) : Empty;
  }
  get header() {
    if (!this._header) {
      if (this.smr.message.hdrs) {
        const hd = this._parse(this.smr.message.hdrs);
        this._header = MsgHdrsImpl.decode(hd);
      } else {
        this._header = headers();
      }
    }
    return this._header;
  }
  _parse(s) {
    const bs = atob(s);
    const len = bs.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = bs.charCodeAt(i);
    }
    return bytes;
  }
  json(reviver) {
    return JSON.parse(new TextDecoder().decode(this.data), reviver);
  }
  string() {
    return TD.decode(this.data);
  }
};
var StreamsImpl = class {
  api;
  constructor(api) {
    this.api = api;
  }
  get(stream) {
    return this.api.info(stream).then((si) => {
      return new StreamImpl(this.api, si);
    });
  }
};

// ../../agent_board/viewer/node_modules/@nats-io/jetstream/lib/esm/jsm_direct.js
var DirectStreamAPIImpl = class extends BaseApiClientImpl {
  constructor(nc, opts) {
    super(nc, opts);
  }
  async getMessage(stream, query) {
    validateStreamName(stream);
    if ("start_time" in query) {
      const { min, ok } = this.nc.features.get(Feature.JS_BATCH_DIRECT_GET);
      if (!ok) {
        throw new Error(`start_time direct option require server ${min}`);
      }
    }
    let qq = query;
    const { last_by_subj } = qq;
    if (last_by_subj) {
      qq = null;
    }
    const payload = qq ? JSON.stringify(qq) : Empty;
    const pre = this.opts.apiPrefix || "$JS.API";
    const subj = last_by_subj ? `${pre}.DIRECT.GET.${stream}.${last_by_subj}` : `${pre}.DIRECT.GET.${stream}`;
    const r = await this.nc.request(subj, payload, { timeout: this.timeout });
    if (r.headers?.code !== 0) {
      const status2 = new JetStreamStatus(r);
      if (status2.isMessageNotFound()) {
        return Promise.resolve(null);
      } else {
        return Promise.reject(status2.toError());
      }
    }
    const dm = new DirectMsgImpl(r);
    return Promise.resolve(dm);
  }
  getBatch(stream, opts) {
    return this.get(stream, { ...opts, batch: opts.batch || 1024 });
  }
  getLastMessagesFor(stream, opts) {
    return this.get(stream, opts);
  }
  get(stream, opts) {
    const { timeout: timeout2, callback: cb, ...req } = opts;
    const { min, ok } = this.nc.features.get(Feature.JS_BATCH_DIRECT_GET);
    if (!ok) {
      return Promise.reject(new Error(`batch direct require server ${min}`));
    }
    validateStreamName(stream);
    const callback = typeof cb === "function" ? cb : null;
    const iter = new QueuedIteratorImpl();
    function pushIter(done, d) {
      if (done) {
        iter.push(() => {
          done.err ? iter.stop(done.err) : iter.stop();
        });
        return;
      }
      iter.push(d);
    }
    function pushCb(done, m) {
      const cb2 = callback;
      if (typeof m === "function") {
        m();
        return;
      }
      try {
        const p = cb2(done, m);
        if (typeof p?.then === "function") {
          p.then(void 0, (err) => {
            reportCallbackError(`direct get on stream "${stream}" callback`, err);
          });
        }
      } catch (err) {
        reportCallbackError(`direct get on stream "${stream}" callback`, err);
      }
    }
    const push = callback ? pushCb : pushIter;
    let complete = false;
    let batchSupported = false;
    const strategy = (msg) => {
      const status2 = JetStreamStatus.maybeParseStatus(msg);
      if (status2) {
        if (status2.isEndOfBatch() || status2.isNoResults()) {
          complete = true;
          return false;
        }
        return status2.toError();
      }
      if (!batchSupported) {
        if (!msg.headers?.has("Nats-Num-Pending")) {
          complete = true;
          return false;
        }
        batchSupported = true;
      }
      return true;
    };
    const pre = this.opts.apiPrefix || "$JS.API";
    const subj = `${pre}.DIRECT.GET.${stream}`;
    const payload = JSON.stringify(req, (key, value) => {
      if ((key === "up_to_time" || key === "start_time") && value instanceof Date) {
        return value.toISOString();
      }
      return value;
    });
    const ms = timeout2 || this.timeout;
    const stalled = new TimeoutError();
    return this.nc.requestMany(subj, payload, {
      strategy,
      timeout: ms,
      stall: ms,
      maxWait: Infinity
    }).then((replies) => {
      iter.iterClosed.then((err) => {
        replies.stop();
        if (callback) {
          push({ err: err ? err : void 0 }, {});
        }
      });
      (async () => {
        for await (const m of replies) {
          if (iter.done) {
            break;
          }
          if (!JetStreamStatus.maybeParseStatus(m)) {
            push(null, new DirectMsgImpl(m));
          }
        }
        if (!complete && !iter.done) {
          throw stalled;
        }
      })().then(() => {
        push({}, () => {
          iter.stop();
        });
      }).catch((err) => {
        push({ err }, () => {
          iter.stop(err);
        });
      });
      return iter;
    });
  }
};
var DirectMsgImpl = class {
  data;
  header;
  constructor(m) {
    if (!m.headers) {
      throw new Error("headers expected");
    }
    this.data = m.data;
    this.header = m.headers;
  }
  get subject() {
    return this.header.last(DirectMsgHeaders.Subject);
  }
  get seq() {
    const v = this.header.last(DirectMsgHeaders.Sequence);
    return typeof v === "string" ? parseInt(v) : 0;
  }
  get time() {
    return new Date(Date.parse(this.timestamp));
  }
  get timestamp() {
    return this.header.last(DirectMsgHeaders.TimeStamp);
  }
  get stream() {
    return this.header.last(DirectMsgHeaders.Stream);
  }
  get lastSequence() {
    const v = this.header.last(DirectMsgHeaders.LastSequence);
    return typeof v === "string" ? parseInt(v) : 0;
  }
  get pending() {
    const v = this.header.last(DirectMsgHeaders.NumPending);
    return typeof v === "string" ? parseInt(v) : -1;
  }
  json(reviver) {
    return JSON.parse(new TextDecoder().decode(this.data), reviver);
  }
  string() {
    return TD.decode(this.data);
  }
};

// ../../agent_board/viewer/node_modules/@nats-io/jetstream/lib/esm/jsclient.js
function buildPublishHeaders(opts) {
  const expect = opts.expect || {};
  const mh = opts.headers || headers();
  if (opts.msgID) {
    mh.set(PubHeaders.MsgIdHdr, opts.msgID);
  }
  if (expect.lastMsgID) {
    mh.set(PubHeaders.ExpectedLastMsgIdHdr, expect.lastMsgID);
  }
  if (expect.streamName) {
    mh.set(PubHeaders.ExpectedStreamHdr, expect.streamName);
  }
  if (typeof expect.lastSequence === "number") {
    mh.set(PubHeaders.ExpectedLastSeqHdr, `${expect.lastSequence}`);
  }
  if (typeof expect.lastSubjectSequence === "number") {
    mh.set(PubHeaders.ExpectedLastSubjectSequenceHdr, `${expect.lastSubjectSequence}`);
  }
  if (expect.lastSubjectSequenceSubject) {
    mh.set(PubHeaders.ExpectedLastSubjectSequenceSubjectHdr, expect.lastSubjectSequenceSubject);
  }
  if (opts.ttl) {
    mh.set(PubHeaders.MessageTTL, `${opts.ttl}`);
  }
  if (opts.schedule && opts.cancelSchedule) {
    throw new Error("schedule and cancelSchedule are mutually exclusive");
  }
  if (opts.schedule) {
    const so = opts.schedule;
    if (so.specification) {
      mh.set(PubHeaders.Schedule, scheduleSpecToHeader(so.specification));
    }
    if (so.target) {
      mh.set(PubHeaders.ScheduleTarget, so.target);
    }
    if (so.source) {
      mh.set(PubHeaders.ScheduleSource, so.source);
    }
    if (so.ttl) {
      mh.set(PubHeaders.ScheduleTTL, so.ttl);
    }
    if (so.timezone) {
      mh.set(PubHeaders.ScheduleTimeZone, so.timezone);
    }
    if (so.rollup) {
      mh.set(PubHeaders.ScheduleRollup, so.rollup);
    }
  }
  if (opts.cancelSchedule) {
    mh.set(PubHeaders.Scheduler, opts.cancelSchedule.scheduleSubject);
    mh.set(PubHeaders.ScheduleNext, "purge");
  }
  return mh;
}
function toJetStreamClient(nc) {
  if (typeof nc.nc === "undefined") {
    return jetstream(nc);
  }
  return nc;
}
function jetstream(nc, opts = {}) {
  return new JetStreamClientImpl(nc, opts);
}
async function jetstreamManager(nc, opts = {}) {
  const adm = new JetStreamManagerImpl(nc, opts);
  if (opts.checkAPI !== false) {
    try {
      await adm.getAccountInfo();
    } catch (err) {
      throw err;
    }
  }
  return adm;
}
var JetStreamManagerImpl = class extends BaseApiClientImpl {
  streams;
  consumers;
  direct;
  constructor(nc, opts) {
    super(nc, opts);
    this.streams = new StreamAPIImpl(nc, opts);
    this.consumers = new ConsumerAPIImpl(nc, opts);
    this.direct = new DirectStreamAPIImpl(nc, opts);
  }
  async getAccountInfo() {
    const r = await this._request(`${this.prefix}.INFO`);
    return r;
  }
  jetstream() {
    return jetstream(this.nc, this.getOptions());
  }
  advisories() {
    const iter = new QueuedIteratorImpl();
    this.nc.subscribe(`$JS.EVENT.ADVISORY.>`, {
      callback: (err, msg) => {
        if (err) {
          throw err;
        }
        try {
          const d = this.parseJsResponse(msg);
          const chunks = d.type.split(".");
          const kind = chunks[chunks.length - 1];
          iter.push({ kind, data: d });
        } catch (err2) {
          iter.stop(err2);
        }
      }
    });
    return iter;
  }
};
function scheduleSpecToHeader(spec) {
  if (typeof spec === "string") {
    return spec;
  }
  if (spec instanceof Date) {
    return `@at ${spec.toISOString()}`;
  }
  if ("at" in spec) {
    const iso = spec.at instanceof Date ? spec.at.toISOString() : spec.at;
    return `@at ${iso}`;
  }
  if ("every" in spec) {
    assertEveryAtLeastOneSecond(spec.every);
    return `@every ${spec.every}`;
  }
  if ("cron" in spec) {
    return spec.cron;
  }
  if ("predefined" in spec) {
    return spec.predefined;
  }
  throw new Error("invalid schedule specification");
}
function assertEveryAtLeastOneSecond(d) {
  const trimmed = d.trim();
  const re = /(\d+(?:\.\d+)?)(ns|us|µs|ms|s|m|h)/g;
  let totalMs = 0;
  let pos2 = 0;
  let m;
  while ((m = re.exec(trimmed)) !== null) {
    if (m.index !== pos2)
      break;
    pos2 += m[0].length;
    const n = parseFloat(m[1]);
    const unit = m[2];
    totalMs += unit === "ns" ? n / 1e6 : unit === "us" || unit === "\xB5s" ? n / 1e3 : unit === "ms" ? n : unit === "s" ? n * 1e3 : unit === "m" ? n * 6e4 : n * 36e5;
  }
  if (trimmed === "" || pos2 !== trimmed.length) {
    throw new Error(`@every: unrecognized duration format: "${d}"`);
  }
  if (totalMs < 1e3) {
    throw new Error("@every interval must be at least 1s");
  }
}
var JetStreamClientImpl = class extends BaseApiClientImpl {
  consumers;
  streams;
  consumerAPI;
  streamAPI;
  constructor(nc, opts) {
    super(nc, opts);
    this.consumerAPI = new ConsumerAPIImpl(nc, opts);
    this.streamAPI = new StreamAPIImpl(nc, opts);
    this.consumers = new ConsumersImpl(this.consumerAPI);
    this.streams = new StreamsImpl(this.streamAPI);
  }
  jetstreamManager(checkAPI) {
    if (checkAPI === void 0) {
      checkAPI = this.opts.checkAPI;
    }
    const opts = Object.assign({}, this.opts, { checkAPI });
    try {
      createInbox(opts.watcherPrefix);
    } catch (err) {
      return Promise.reject(err);
    }
    return jetstreamManager(this.nc, opts);
  }
  get apiPrefix() {
    return this.prefix;
  }
  startBatch(subj, payload, opts) {
    const d = deferred();
    const bp = new BatchPublisherImpl(this);
    bp.first(subj, payload, opts).then(() => {
      d.resolve(bp);
    }).catch((err) => {
      d.reject(err);
    });
    return d;
  }
  async _publish(subj, data = Empty, opts) {
    opts = opts || {};
    opts = { ...opts };
    if (opts.cancelSchedule && opts.cancelSchedule.scheduleSubject === subj) {
      throw new Error("cancelSchedule.scheduleSubject must not equal the publish subject");
    }
    const mh = buildPublishHeaders(opts);
    const to = opts.timeout || this.timeout;
    const ro = {};
    if (to) {
      ro.timeout = to;
    }
    if (opts) {
      ro.headers = mh;
    }
    let { retries } = opts;
    retries = retries || 1;
    const bo = backoff();
    let r = null;
    for (let i = 0; i < retries; i++) {
      try {
        r = await this.nc.request(subj, data, ro);
        break;
      } catch (err) {
        const re = err instanceof RequestError ? err : null;
        if ((err instanceof errors.TimeoutError || re?.isNoResponders()) && i + 1 < retries) {
          await delay(bo.backoff(i));
        } else {
          throw re?.isNoResponders() ? new JetStreamNotEnabled(`jetstream is not enabled`, {
            cause: err
          }) : err;
        }
      }
    }
    return r;
  }
  async publish(subj, data = Empty, opts) {
    const r = await this._publish(subj, data, opts);
    const pa = this.parseJsResponse(r);
    if (pa.stream === "") {
      throw new JetStreamError("invalid ack response");
    }
    pa.duplicate = pa.duplicate ? pa.duplicate : false;
    return pa;
  }
};
var BatchPublisherImpl = class {
  nc;
  js;
  id;
  count;
  done;
  constructor(js) {
    this.count = 0;
    this.id = nuid2.next();
    this.js = js;
    this.nc = this.js.nc;
    this.done = false;
  }
  async first(subj, payload, opts) {
    opts = opts || {};
    opts.headers = opts?.headers || headers();
    opts.headers.set("Nats-Batch-Id", this.id);
    this.count++;
    opts.headers.set("Nats-Batch-Sequence", this.count.toString());
    const r = await this.js._publish(subj, payload, opts);
    if (r.data.length > 0) {
      this.js.parseJsResponse(r);
    }
  }
  add(subj, payload, opts = { ack: false }) {
    if (this.done) {
      throw new Error("batch publisher is done");
    }
    opts.headers = opts?.headers || headers();
    opts.headers.set("Nats-Batch-Id", this.id);
    this.count++;
    opts.headers.set("Nats-Batch-Sequence", this.count.toString());
    const hasAck = "ack" in opts && opts.ack === true;
    if (hasAck) {
      const d = deferred();
      this.js._publish(subj, payload, {
        headers: opts.headers,
        timeout: opts.timeout
      }).then((m) => {
        if (m.data.length > 0) {
          this.js.parseJsResponse(m);
        }
        d.resolve();
      }).catch((err) => {
        this.done = true;
        d.reject(err);
      });
      return d;
    } else {
      return this.nc.publish(subj, payload, { headers: opts.headers });
    }
  }
  async commit(subj, payload, opts = {}) {
    if (this.done) {
      throw new Error("batch publisher is done");
    } else {
      this.done = true;
    }
    opts.headers = opts?.headers || headers();
    opts.headers.set("Nats-Batch-Id", this.id);
    this.count++;
    opts.headers.set("Nats-Batch-Sequence", this.count.toString());
    opts.headers.set("Nats-Batch-Commit", "1");
    const r = await this.js._publish(subj, payload, {
      headers: opts.headers,
      timeout: opts.timeout || 0
    });
    const ack = this.js.parseJsResponse(r);
    if (ack.count !== this.count) {
      throw new Error("batch didn't contain number of published messages");
    }
    return ack;
  }
};

// ../../agent_board/viewer/node_modules/@nats-io/kv/lib/esm/types.js
var KvWatchInclude = {
  /**
   * Include the last value for all the keys
   */
  LastValue: "",
  /**
   * Include all available history for all keys
   */
  AllHistory: "history",
  /**
   * Don't include history or last values, only notify
   * of updates
   */
  UpdatesOnly: "updates"
};
var kvPrefix = "KV_";

// ../../agent_board/viewer/node_modules/@nats-io/kv/lib/esm/kv.js
function NoopKvCodecs() {
  return {
    key: {
      encode(k) {
        return k;
      },
      decode(k) {
        return k;
      }
    },
    value: {
      encode(v) {
        return typeof v === "string" ? new TextEncoder().encode(v) : v;
      },
      decode(v) {
        return v;
      }
    }
  };
}
function defaultBucketOpts() {
  return {
    replicas: 1,
    history: 1,
    max_bytes: -1,
    maxValueSize: -1,
    codec: NoopKvCodecs(),
    storage: StorageType.File
  };
}
var kvOperationHdr = "KV-Operation";
var kvSubjectPrefix = "$KV";
var validKeyRe = /^[-/=.\w]+$/;
var validSearchKey = /^[-/=.>*\w]+$/;
var validBucketRe = /^[-\w]+$/;
function validateKey(k) {
  if (k.startsWith(".") || k.endsWith(".") || !validKeyRe.test(k)) {
    throw new Error(`invalid key: ${k}`);
  }
}
function validateSearchKey(k) {
  if (k.startsWith(".") || k.endsWith(".") || k.includes("..") || !validSearchKey.test(k)) {
    throw new Error(`invalid key: ${k}`);
  }
}
function hasWildcards(k) {
  if (k.startsWith(".") || k.endsWith(".")) {
    throw new Error(`invalid key: ${k}`);
  }
  const chunks = k.split(".");
  let hasWildcards2 = false;
  for (let i = 0; i < chunks.length; i++) {
    switch (chunks[i]) {
      case "*":
        hasWildcards2 = true;
        break;
      case ">":
        if (i !== chunks.length - 1) {
          throw new Error(`invalid key: ${k}`);
        }
        hasWildcards2 = true;
        break;
      default:
    }
  }
  return hasWildcards2;
}
function validateBucket(name) {
  if (!validBucketRe.test(name)) {
    throw new Error(`invalid bucket name: ${name}`);
  }
}
var Kvm = class {
  js;
  /**
   * Creates an instance of the Kv that allows you to create and access KV stores.
   * Note that if the argument is a NatsConnection, default JetStream Options are
   * used. If you want to set some options, please provide a JetStreamClient instead.
   * @param nc
   */
  constructor(nc) {
    this.js = toJetStreamClient(nc);
  }
  /**
   * Creates and opens the specified KV. If the KV already exists, it opens the existing KV.
   * @param name
   * @param opts
   */
  create(name, opts = {}) {
    return this.#maybeCreate(name, opts);
  }
  /**
   * Open to the specified KV. If the KV doesn't exist, this API will fail on accessing
   * the KV.
   * @param name
   * @param opts
   */
  open(name, opts = {}) {
    opts.bindOnly = true;
    return this.#maybeCreate(name, opts);
  }
  #maybeCreate(name, opts = {}) {
    const { ok, min } = this.js.nc.features.get(Feature.JS_KV);
    if (!ok) {
      return Promise.reject(new Error(`kv is only supported on servers ${min} or better`));
    }
    const js = !opts.timeout ? this.js : jetstream(this.js.nc, {
      ...this.js.getOptions(),
      timeout: opts.timeout
    });
    if (opts.bindOnly) {
      return Bucket.bind(js, name, opts);
    }
    return Bucket.create(js, name, opts);
  }
  /**
   * Lists all available KVs
   */
  list() {
    const filter = (v) => {
      const slr = v;
      const kvStreams = slr.streams.filter((v2) => {
        return v2.config.name.startsWith(kvPrefix);
      });
      kvStreams.forEach((si) => {
        si.config.sealed = si.config.sealed || false;
        si.config.deny_delete = si.config.deny_delete || false;
        si.config.deny_purge = si.config.deny_purge || false;
        si.config.allow_rollup_hdrs = si.config.allow_rollup_hdrs || false;
      });
      let cluster = "";
      if (kvStreams.length) {
        cluster = this.js.nc.info?.cluster ?? "";
      }
      return kvStreams.map((si) => {
        return new KvStatusImpl(si, cluster);
      });
    };
    const subj = `${this.js.prefix}.STREAM.LIST`;
    return new ListerImpl(subj, filter, this.js);
  }
};
var Bucket = class _Bucket {
  js;
  jsm;
  stream;
  bucket;
  direct;
  codec;
  prefix;
  editPrefix;
  useJsPrefix;
  _prefixLen;
  constructor(bucket, js, jsm) {
    validateBucket(bucket);
    this.js = js;
    this.jsm = jsm;
    this.bucket = bucket;
    this.prefix = kvSubjectPrefix;
    this.editPrefix = "";
    this.useJsPrefix = false;
    this._prefixLen = 0;
  }
  /** @internal */
  static async create(js, name, opts = {}) {
    validateBucket(name);
    const jsm = await js.jetstreamManager();
    const bucket = new _Bucket(name, js, jsm);
    await bucket.init(opts);
    return bucket;
  }
  /** @internal */
  static async bind(js, name, opts = {}) {
    const checkAPI = js.getOptions()?.checkAPI || opts.bindOnly === false;
    const jsm = await js.jetstreamManager(checkAPI);
    const info = {
      config: {
        allow_direct: opts.allow_direct
      }
    };
    validateBucket(name);
    const bucket = new _Bucket(name, js, jsm);
    info.config.name = opts.streamName ?? bucket.bucketName();
    Object.assign(bucket, info);
    bucket.stream = info.config.name;
    bucket.codec = opts.codec || NoopKvCodecs();
    bucket.direct = info.config.allow_direct ?? false;
    bucket.initializePrefixes(info);
    return bucket;
  }
  async init(opts = {}) {
    const bo = Object.assign(defaultBucketOpts(), opts);
    this.codec = bo.codec;
    const sc = {};
    this.stream = sc.name = opts.streamName ?? this.bucketName();
    sc.retention = RetentionPolicy.Limits;
    sc.max_msgs_per_subject = bo.history;
    if (bo.max_bytes) {
      sc.max_bytes = bo.max_bytes;
    }
    sc.max_msg_size = bo.maxValueSize;
    sc.storage = bo.storage;
    if (opts.placement) {
      sc.placement = opts.placement;
    }
    if (opts.republish) {
      sc.republish = opts.republish;
    }
    if (opts.description) {
      sc.description = opts.description;
    }
    if (opts.markerTTL) {
      sc.allow_msg_ttl = true;
      sc.subject_delete_marker_ttl = nanos(bo.markerTTL);
    }
    if (opts.mirror) {
      const mirror = Object.assign({}, opts.mirror);
      if (!mirror.name.startsWith(kvPrefix)) {
        mirror.name = `${kvPrefix}${mirror.name}`;
      }
      sc.mirror = mirror;
      sc.mirror_direct = true;
    } else if (opts.sources) {
      const sources = opts.sources.map((s) => {
        const c = Object.assign({}, s);
        const srcBucketName = c.name.startsWith(kvPrefix) ? c.name.substring(kvPrefix.length) : c.name;
        if (!c.name.startsWith(kvPrefix)) {
          c.name = `${kvPrefix}${c.name}`;
        }
        if (!s.external && srcBucketName !== this.bucket) {
          c.subject_transforms = [
            { src: `$KV.${srcBucketName}.>`, dest: `$KV.${this.bucket}.>` }
          ];
        }
        return c;
      });
      sc.sources = sources;
      sc.subjects = [this.subjectForBucket()];
    } else {
      sc.subjects = [this.subjectForBucket()];
    }
    if (opts.metadata) {
      sc.metadata = opts.metadata;
    }
    if (typeof opts.compression === "boolean") {
      sc.compression = opts.compression ? StoreCompression.S2 : StoreCompression.None;
    }
    const nci = this.js.nc;
    const have = nci.getServerVersion();
    const discardNew = have ? compare(have, parseSemVer("2.7.2")) >= 0 : false;
    sc.discard = discardNew ? DiscardPolicy.New : DiscardPolicy.Old;
    const { ok: direct, min } = nci.features.get(Feature.JS_ALLOW_DIRECT);
    if (!direct && opts.allow_direct === true) {
      const v = have ? `${have.major}.${have.minor}.${have.micro}` : "unknown";
      return Promise.reject(new Error(`allow_direct is not available on server version ${v} - requires ${min}`));
    }
    opts.allow_direct = typeof opts.allow_direct === "boolean" ? opts.allow_direct : direct;
    sc.allow_direct = opts.allow_direct;
    this.direct = sc.allow_direct;
    sc.num_replicas = bo.replicas;
    if (bo.ttl) {
      sc.max_age = nanos(bo.ttl);
    }
    sc.allow_rollup_hdrs = true;
    let info;
    try {
      info = await this.jsm.streams.info(sc.name);
      if (!info.config.allow_direct && this.direct === true) {
        this.direct = false;
      }
    } catch (err) {
      if (err.message === "stream not found") {
        info = await this.jsm.streams.add(sc);
      } else {
        throw err;
      }
    }
    this.initializePrefixes(info);
  }
  initializePrefixes(info) {
    this._prefixLen = 0;
    this.prefix = `$KV.${this.bucket}`;
    this.useJsPrefix = this.js.apiPrefix !== "$JS.API";
    const { mirror } = info.config;
    if (mirror) {
      let n = mirror.name;
      if (n.startsWith(kvPrefix)) {
        n = n.substring(kvPrefix.length);
      }
      if (mirror.external && mirror.external.api !== "") {
        const mb = mirror.name.substring(kvPrefix.length);
        this.useJsPrefix = false;
        this.prefix = `$KV.${mb}`;
        this.editPrefix = `${mirror.external.api}.$KV.${n}`;
      } else {
        this.editPrefix = this.prefix;
      }
    }
  }
  bucketName() {
    return this.stream ?? `${kvPrefix}${this.bucket}`;
  }
  subjectForBucket() {
    return `${this.prefix}.${this.bucket}.>`;
  }
  subjectForKey(k, edit = false) {
    const builder = [];
    if (edit) {
      if (this.useJsPrefix) {
        builder.push(this.js.apiPrefix);
      }
      if (this.editPrefix !== "") {
        builder.push(this.editPrefix);
      } else {
        builder.push(this.prefix);
      }
    } else {
      if (this.prefix) {
        builder.push(this.prefix);
      }
    }
    builder.push(k);
    return builder.join(".");
  }
  fullKeyName(k) {
    if (this.prefix !== "") {
      return `${this.prefix}.${k}`;
    }
    return `${kvSubjectPrefix}.${this.bucket}.${k}`;
  }
  get prefixLen() {
    if (this._prefixLen === 0) {
      this._prefixLen = this.prefix.length + 1;
    }
    return this._prefixLen;
  }
  encodeKey(key) {
    const chunks = [];
    for (const t of key.split(".")) {
      switch (t) {
        case ">":
        case "*":
          chunks.push(t);
          break;
        default:
          chunks.push(this.codec.key.encode(t));
          break;
      }
    }
    return chunks.join(".");
  }
  decodeKey(ekey) {
    const chunks = [];
    for (const t of ekey.split(".")) {
      switch (t) {
        case ">":
        case "*":
          chunks.push(t);
          break;
        default:
          chunks.push(this.codec.key.decode(t));
          break;
      }
    }
    return chunks.join(".");
  }
  validateKey = validateKey;
  validateSearchKey = validateSearchKey;
  hasWildcards = hasWildcards;
  close() {
    return Promise.resolve();
  }
  dataLen(data, h) {
    const slen = h ? h.get(JsHeaders.MessageSizeHdr) || "" : "";
    if (slen !== "") {
      return parseInt(slen, 10);
    }
    return data.length;
  }
  smToEntry(sm) {
    return new KvStoredEntryImpl(this.bucket, this.prefixLen, sm, this.codec);
  }
  jmToWatchEntry(jm, isUpdate) {
    return new KvJsMsgEntryImpl(this.bucket, this.prefixLen, jm, isUpdate, this.codec);
  }
  async create(k, data, ttl) {
    let firstErr;
    try {
      const opts = { previousSeq: 0 };
      const n = await this._put(k, data, opts, ttl);
      return Promise.resolve(n);
    } catch (err) {
      firstErr = err;
      if (err instanceof JetStreamApiError) {
        const jserr = err;
        if (jserr.code !== JetStreamApiCodes.StreamWrongLastSequence && jserr.code !== JetStreamApiCodes.StreamWrongLastSequenceUnknown) {
          return Promise.reject(err);
        }
      }
    }
    let rev = 0;
    try {
      const e = await this.get(k);
      if (e?.operation === "DEL" || e?.operation === "PURGE") {
        rev = e !== null ? e.revision : 0;
        return this._put(k, data, { previousSeq: rev }, ttl);
      } else {
        return Promise.reject(firstErr);
      }
    } catch (err) {
      return Promise.reject(err);
    }
  }
  update(k, data, version2, timeout2) {
    if (version2 <= 0) {
      throw new Error("version must be greater than 0");
    }
    return this.put(k, data, { previousSeq: version2, timeout: timeout2 });
  }
  async _put(k, data, opts = {}, ttl) {
    const ek = this.encodeKey(k);
    this.validateKey(ek);
    data = this.codec.value.encode(data);
    const o = { timeout: opts?.timeout };
    if (opts.previousSeq !== void 0) {
      const h = headers();
      o.headers = h;
      h.set(PubHeaders.ExpectedLastSubjectSequenceHdr, `${opts.previousSeq}`);
    }
    if (ttl) {
      const h = o.headers || headers();
      h.set(PubHeaders.MessageTTL, ttl);
    }
    try {
      const pa = await this.js.publish(this.subjectForKey(ek, true), data, o);
      return pa.seq;
    } catch (err) {
      return Promise.reject(err);
    }
  }
  put(k, data, opts = {}) {
    return this._put(k, data, opts);
  }
  async get(k, opts) {
    const ek = this.encodeKey(k);
    this.validateKey(ek);
    let arg = { last_by_subj: this.subjectForKey(ek) };
    if (opts && opts.revision > 0) {
      arg = { seq: opts.revision };
    }
    let sm = null;
    try {
      if (this.direct) {
        const direct = this.jsm.direct;
        sm = await direct.getMessage(this.bucketName(), arg);
      } else {
        sm = await this.jsm.streams.getMessage(this.bucketName(), arg);
      }
      if (sm === null) {
        return null;
      }
      const ke = this.smToEntry(sm);
      if (ke.rawKey !== ek) {
        return null;
      }
      return ke;
    } catch (err) {
      throw err;
    }
  }
  purge(k, opts) {
    return this._deleteOrPurge(k, "PURGE", opts);
  }
  delete(k, opts) {
    return this._deleteOrPurge(k, "DEL", opts);
  }
  async purgeDeletes(olderMillis = 30 * 60 * 1e3) {
    const buf = [];
    const i = await this.history({
      key: ">"
    });
    await (async () => {
      for await (const e of i) {
        if (e.operation === "DEL" || e.operation === "PURGE") {
          buf.push(e);
        }
      }
    })().then();
    i.stop();
    const min = Date.now() - olderMillis;
    const proms = buf.map((e) => {
      const subj = this.subjectForKey(e.key);
      if (e.created.getTime() >= min) {
        return this.jsm.streams.purge(this.stream, { filter: subj, keep: 1 });
      } else {
        return this.jsm.streams.purge(this.stream, { filter: subj, keep: 0 });
      }
    });
    const purged = await Promise.all(proms);
    purged.unshift({ success: true, purged: 0 });
    return purged.reduce((pv, cv) => {
      pv.purged += cv.purged;
      return pv;
    });
  }
  async _deleteOrPurge(k, op, opts) {
    if (!this.hasWildcards(k)) {
      return this._doDeleteOrPurge(k, op, opts);
    }
    const iter = await this.keys(k);
    const buf = [];
    for await (const k2 of iter) {
      buf.push(this._doDeleteOrPurge(k2, op));
      if (buf.length === 100) {
        await Promise.all(buf);
        buf.length = 0;
      }
    }
    if (buf.length > 0) {
      await Promise.all(buf);
    }
  }
  async _doDeleteOrPurge(k, op, opts) {
    const ek = this.encodeKey(k);
    this.validateKey(ek);
    const h = headers();
    h.set(kvOperationHdr, op);
    if (op === "PURGE") {
      const popts = opts;
      h.set(JsHeaders.RollupHdr, JsHeaders.RollupValueSubject);
      if (typeof popts?.ttl === "string" && popts.ttl !== "") {
        h.set(PubHeaders.MessageTTL, `${popts.ttl}`);
      }
    }
    if (opts?.previousSeq) {
      h.set(PubHeaders.ExpectedLastSubjectSequenceHdr, `${opts.previousSeq}`);
    }
    await this.js.publish(this.subjectForKey(ek, true), Empty, { headers: h });
  }
  _buildCC(k, content, opts = {}) {
    const a = !Array.isArray(k) ? [k] : k;
    let filter_subjects = a.map((k2) => {
      const ek = this.encodeKey(k2);
      this.validateSearchKey(k2);
      return this.fullKeyName(ek);
    });
    let deliver_policy = DeliverPolicy.LastPerSubject;
    if (content === KvWatchInclude.AllHistory) {
      deliver_policy = DeliverPolicy.All;
    }
    if (content === KvWatchInclude.UpdatesOnly) {
      deliver_policy = DeliverPolicy.New;
    }
    let filter_subject = void 0;
    if (filter_subjects.length === 1) {
      filter_subject = filter_subjects[0];
      filter_subjects = void 0;
    }
    return Object.assign({
      deliver_policy,
      "ack_policy": AckPolicy.None,
      filter_subjects,
      filter_subject,
      "flow_control": true,
      "idle_heartbeat": nanos(5 * 1e3)
    }, opts);
  }
  remove(k) {
    return this.purge(k);
  }
  async history(opts = {}) {
    const k = opts.key ?? ">";
    const co = {};
    co.headers_only = opts.headers_only || false;
    const qi = new QueuedIteratorImpl();
    const fn = () => {
      qi.stop();
    };
    const cc2 = this._buildCC(k, KvWatchInclude.AllHistory, co);
    const oc = await this.js.consumers.getPushConsumer(this.stream, cc2);
    qi._data = oc;
    const info = await oc.info(true);
    if (info.num_pending === 0) {
      qi.push(fn);
      return qi;
    }
    const tracker = new DeliveryTracker(info.name);
    const done = () => {
      tracker.done = true;
      qi.push(fn);
    };
    const iter = await oc.consume({
      callback: (m) => {
        try {
          tracker.received(m);
          const e = this.jmToWatchEntry(m, false);
          qi.push(e);
          qi.received++;
          if (m.info.pending === 0) {
            done();
          }
        } catch (err) {
          iter.stop(err);
        }
      }
    });
    iter.closed().then((err) => {
      qi.push(() => {
        qi.stop(tracker.closeError(err, "history incomplete"));
      });
    });
    (async () => {
      for await (const s of iter.status()) {
        if (tracker.isComplete(s)) {
          done();
        }
      }
    })().then();
    qi.iterClosed.then(() => {
      iter.stop();
    });
    return qi;
  }
  canSetWatcherName() {
    const nci = this.js.nc;
    const { ok } = nci.features.get(Feature.JS_NEW_CONSUMER_CREATE_API);
    return ok;
  }
  async watch(opts = {}) {
    const k = opts.key ?? ">";
    const qi = new QueuedIteratorImpl();
    const co = {};
    co.headers_only = opts.headers_only || false;
    let content = KvWatchInclude.LastValue;
    if (opts.include === KvWatchInclude.AllHistory) {
      content = KvWatchInclude.AllHistory;
    } else if (opts.include === KvWatchInclude.UpdatesOnly) {
      content = KvWatchInclude.UpdatesOnly;
    }
    const ignoreDeletes = opts.ignoreDeletes === true;
    const cc2 = this._buildCC(k, content, co);
    cc2.name = `KV_WATCHER_${nuid2.next()}`;
    if (opts.resumeFromRevision && opts.resumeFromRevision > 0) {
      cc2.deliver_policy = DeliverPolicy.StartSequence;
      cc2.opt_start_seq = opts.resumeFromRevision;
    }
    const oc = await this.js.consumers.getPushConsumer(this.stream, cc2);
    const info = await oc.info(true);
    const count = info.num_pending;
    let isUpdate = content === KvWatchInclude.UpdatesOnly || count === 0;
    qi._data = oc;
    let i = 0;
    const iter = await oc.consume({
      callback: (m) => {
        try {
          if (!isUpdate) {
            i++;
            isUpdate = i >= count;
          }
          const e = this.jmToWatchEntry(m, isUpdate);
          if (ignoreDeletes && e.operation === "DEL") {
            return;
          }
          qi.push(e);
          qi.received++;
        } catch (err) {
          iter.stop(err);
        }
      }
    });
    qi.iterClosed.then(() => {
      iter.stop();
    });
    iter.closed().then((err) => {
      qi.push(() => {
        qi.stop(err ? err : void 0);
      });
    });
    return qi;
  }
  async keys(k = ">") {
    const keys = new QueuedIteratorImpl();
    const cc2 = this._buildCC(k, KvWatchInclude.LastValue, {
      headers_only: true
    });
    const oc = await this.js.consumers.getPushConsumer(this.stream, cc2);
    const info = await oc.info();
    if (info.num_pending === 0) {
      keys.stop();
      return keys;
    }
    keys._data = oc;
    const tracker = new DeliveryTracker(info.name);
    const done = () => {
      tracker.done = true;
      iter.stop();
    };
    const iter = await oc.consume({
      callback: (m) => {
        try {
          tracker.received(m);
          const op = m.headers?.get(kvOperationHdr);
          if (op !== "DEL" && op !== "PURGE") {
            const key = this.decodeKey(m.subject.substring(this.prefixLen));
            keys.push(key);
          }
          if (m.info.pending === 0) {
            done();
          }
        } catch (err) {
          iter.stop(err);
        }
      }
    });
    (async () => {
      for await (const s of iter.status()) {
        if (tracker.isComplete(s)) {
          done();
        }
      }
    })().then();
    iter.closed().then((err) => {
      keys.push(() => {
        keys.stop(tracker.closeError(err, "keys incomplete"));
      });
    });
    keys.iterClosed.then(() => {
      iter.stop();
    });
    return keys;
  }
  purgeBucket(opts) {
    return this.jsm.streams.purge(this.bucketName(), opts);
  }
  destroy() {
    return this.jsm.streams.delete(this.bucketName());
  }
  async status() {
    const nc = this.js.nc;
    const cluster = nc.info?.cluster ?? "";
    const bn = this.bucketName();
    const si = await this.jsm.streams.info(bn);
    return new KvStatusImpl(si, cluster);
  }
};
var KvStatusImpl = class {
  si;
  cluster;
  constructor(si, cluster = "") {
    this.si = si;
    this.cluster = cluster;
  }
  get bucket() {
    return this.si.config.name.startsWith(kvPrefix) ? this.si.config.name.substring(kvPrefix.length) : this.si.config.name;
  }
  get values() {
    return this.si.state.messages;
  }
  get history() {
    return this.si.config.max_msgs_per_subject;
  }
  get ttl() {
    return millis(this.si.config.max_age);
  }
  get markerTTL() {
    if (typeof this.si.config.subject_delete_marker_ttl === "number") {
      return millis(this.si.config.subject_delete_marker_ttl);
    }
    return 0;
  }
  get bucket_location() {
    return this.cluster;
  }
  get backingStore() {
    return this.si.config.storage;
  }
  get storage() {
    return this.si.config.storage;
  }
  get replicas() {
    return this.si.config.num_replicas;
  }
  get description() {
    return this.si.config.description ?? "";
  }
  get maxBucketSize() {
    return this.si.config.max_bytes;
  }
  get maxValueSize() {
    return this.si.config.max_msg_size;
  }
  get max_bytes() {
    return this.si.config.max_bytes;
  }
  get placement() {
    return this.si.config.placement || { cluster: "", tags: [] };
  }
  get placementCluster() {
    return this.si.config.placement?.cluster ?? "";
  }
  get republish() {
    return this.si.config.republish ?? { src: "", dest: "" };
  }
  get streamInfo() {
    return this.si;
  }
  get size() {
    return this.si.state.bytes;
  }
  get metadata() {
    return this.si.config.metadata ?? {};
  }
  get compression() {
    if (this.si.config.compression) {
      return this.si.config.compression !== StoreCompression.None;
    }
    return false;
  }
};
var KvStoredEntryImpl = class {
  bucket;
  sm;
  prefixLen;
  codec;
  constructor(bucket, prefixLen, sm, codec) {
    this.bucket = bucket;
    this.prefixLen = prefixLen;
    this.sm = sm;
    this.codec = codec;
  }
  get rawKey() {
    return this.sm.subject.substring(this.prefixLen);
  }
  get key() {
    return this.codec.key.decode(this.rawKey);
  }
  get value() {
    return this.codec.value.decode(this.sm.data);
  }
  get delta() {
    return 0;
  }
  get created() {
    return this.sm.time;
  }
  get revision() {
    return this.sm.seq;
  }
  get operation() {
    if (this.sm.header?.has("Nats-Marker-Reason")) {
      const op = this.sm.header?.get("Nats-Marker-Reason");
      if (op === "MaxAge") {
        return "PURGE";
      }
    }
    return this.sm.header?.get(kvOperationHdr) || "PUT";
  }
  get length() {
    const slen = this.sm.header.get(JsHeaders.MessageSizeHdr) || "";
    if (slen !== "") {
      return parseInt(slen, 10);
    }
    return this.sm.data.length;
  }
  json(reviver) {
    return JSON.parse(TD.decode(this.value), reviver);
  }
  string() {
    return TD.decode(this.value);
  }
};
var KvJsMsgEntryImpl = class {
  bucket;
  sm;
  prefixLen;
  update;
  codec;
  constructor(bucket, prefixLen, sm, isUpdate, codec) {
    this.bucket = bucket;
    this.prefixLen = prefixLen;
    this.sm = sm;
    this.update = isUpdate;
    this.codec = codec;
  }
  get rawKey() {
    return this.sm.subject.substring(this.prefixLen);
  }
  get key() {
    return this.codec.key.decode(this.rawKey);
  }
  get value() {
    return this.codec.value.decode(this.sm.data);
  }
  get created() {
    return new Date(millis(this.sm.info.timestampNanos));
  }
  get revision() {
    return this.sm.seq;
  }
  get operation() {
    if (this.sm.headers?.has("Nats-Marker-Reason")) {
      const op = this.sm.headers?.get("Nats-Marker-Reason");
      if (op === "MaxAge") {
        return "PURGE";
      }
    }
    return this.sm.headers?.get(kvOperationHdr) || "PUT";
  }
  get delta() {
    return this.sm.info.pending;
  }
  get length() {
    const slen = this.sm.headers?.get(JsHeaders.MessageSizeHdr) || "";
    if (slen !== "") {
      return parseInt(slen, 10);
    }
    return this.sm.data.length;
  }
  get isUpdate() {
    return this.update;
  }
  json(reviver) {
    return JSON.parse(TD.decode(this.value), reviver);
  }
  string() {
    return TD.decode(this.value);
  }
};

// src/data.js
var nsOf = (name) => name.replace(/[^A-Za-z0-9_-]/g, "_");
function signalEvent(m) {
  const raw = m.string();
  let body = null;
  try {
    body = JSON.parse(raw);
  } catch {
  }
  return {
    type: "signal",
    id: "s" + m.seq,
    seq: m.seq,
    t: m.time.getTime(),
    subject: m.subject,
    to: m.subject.split(".")[3] ?? "?",
    // p.<ns>.board.<to>.inbox
    from: body?.from ?? "?",
    kind: body?.kind ?? "signal",
    task: body?.task,
    round: body?.round,
    verdict: body?.verdict,
    raw
  };
}
function boardEvent(e) {
  return {
    type: "board",
    id: "b" + e.revision,
    rev: e.revision,
    t: e.created.getTime(),
    key: e.key,
    op: e.operation,
    value: e.operation === "PUT" ? e.string() : ""
  };
}
function chatEvent(m) {
  let body;
  try {
    body = JSON.parse(m.string());
  } catch {
    body = { text: m.string() };
  }
  return {
    type: "chat",
    id: "c" + m.seq,
    seq: m.seq,
    t: m.time.getTime(),
    from: body.from ?? m.subject.split(".")[3] ?? "?",
    kind: body.kind ?? "message",
    text: body.text ?? "",
    session: body.session,
    ref: body.ref
  };
}
async function connect({ url, onStatus, onNotice, onRegistry: onRegistry2, onProject: onProject2 }) {
  onStatus({ state: "connecting" });
  const nc = await wsconnect({ servers: url });
  onStatus({ state: "connected" });
  let closing = false;
  (async () => {
    for await (const s of nc.status()) {
      if (s.type === "disconnect") onStatus({ state: "disconnected" });
      if (s.type === "reconnect") onStatus({ state: "connected" });
    }
  })().catch(() => {
  });
  nc.closed().then((err) => {
    if (!closing) onStatus({ state: "closed", error: err?.message });
  });
  const js = jetstream(nc);
  const kvm = new Kvm(js);
  const watchGlobal = async (bucketName, handler) => {
    const kv = await kvm.open(bucketName);
    const w = await kv.watch();
    for await (const e of w) handler(e);
  };
  watchGlobal("registry", (e) => {
    if (e.operation === "PUT") onRegistry2(JSON.parse(e.string()));
  }).catch((e) => onNotice(`registry unavailable: ${e.message}`));
  watchGlobal("projects", (e) => onProject2(e.key, e.operation === "PUT" ? e.string() : null)).catch(
    (e) => onNotice(`projects unavailable: ${e.message}`)
  );
  let feed = null;
  const detach = () => {
    if (!feed) return;
    feed.stopped = true;
    for (const stop of feed.stops) {
      try {
        stop();
      } catch {
      }
    }
    feed = null;
  };
  const attach = (ns, { onEvent: onEvent2, onActivity: onActivity2 }) => {
    detach();
    const f = { ns, stopped: false, stops: [] };
    feed = f;
    const fail = (what) => (e) => {
      if (!f.stopped) onNotice(`${what} for project workspace '${ns}': ${e.message}`);
    };
    const consume = async (stream, handle) => {
      const consumer = await js.consumers.get(stream);
      const msgs = await consumer.consume();
      f.stops.push(() => msgs.stop());
      for await (const m of msgs) {
        if (f.stopped) break;
        handle(m);
      }
    };
    consume(`SIGNALS_${ns}`, (m) => onEvent2(signalEvent(m))).catch(fail("signals unavailable"));
    consume(`CHAT_${ns}`, (m) => onEvent2(chatEvent(m))).catch(fail("chat unavailable"));
    consume(`ACTIVITY_${ns}`, (m) => {
      try {
        onActivity2({ ...JSON.parse(m.string()), seq: m.seq });
      } catch {
      }
    }).catch(() => {
    });
    (async () => {
      const kv = await kvm.open(`boards_${ns}`);
      const watch = await kv.watch({ include: KvWatchInclude.AllHistory });
      f.stops.push(() => watch.stop());
      for await (const e of watch) {
        if (f.stopped) break;
        onEvent2(boardEvent(e));
      }
    })().catch(fail("boards unavailable"));
  };
  const now = () => Date.now();
  const current = () => {
    if (!feed) throw new Error("no active project");
    return feed.ns;
  };
  return {
    attach,
    detach,
    close: async () => {
      closing = true;
      detach();
      await nc.close().catch(() => {
      });
    },
    // Content goes to the chat stream first, then a content-free signal wakes the General.
    sendMessage: async ({ text, session, round, ref }) => {
      const ns = current();
      await js.publish(`p.${ns}.chat.user`, JSON.stringify({ from: "user", kind: "message", text, session, ref, ts: now() }));
      await js.publish(`p.${ns}.board.general.inbox`, JSON.stringify({ task: session, from: "user", kind: "user_message", round }));
    },
    execute: async ({ session, specRev, review, round = 0 }) => {
      const ns = current();
      await js.publish(`p.${ns}.chat.user`, JSON.stringify({ from: "user", kind: "execute", text: review ? "Execute (review each task)" : "Execute", session, ts: now() }));
      await js.publish(`p.${ns}.board.general.inbox`, JSON.stringify({ task: session, from: "user", kind: "execute", round, spec_rev: specRev ?? null, review: !!review }));
    },
    // The human's review of a task: the decision and comment go to a board, a note goes to the chat, then the General is woken.
    decide: async ({ task, decision, comment, round }) => {
      const ns = current();
      const kv = await kvm.open(`boards_${ns}`);
      await kv.put(`decision.${task}`, JSON.stringify({ task, decision, comment, round, by: "user", ts: now() }));
      const text = decision === "approved" ? `Approved ${task}` : `Changes requested on ${task}: ${comment || "(no comment)"}`;
      await js.publish(`p.${ns}.chat.user`, JSON.stringify({ from: "user", kind: "decision", text, ts: now() }));
      await js.publish(`p.${ns}.board.general.inbox`, JSON.stringify({ task, from: "user", kind: decision === "approved" ? "task_approved" : "changes_requested", round, n: now() }));
    },
    // The human edits a diagram: a new revision (by "user"), the approval resets, the General is woken.
    saveDiagram: async ({ id, title, kind, source, baseRev }) => {
      const ns = current();
      const kv = await kvm.open(`boards_${ns}`);
      let rev = (baseRev ?? 0) + 1;
      try {
        rev = JSON.parse((await kv.get(`diagram.${id}`)).string()).rev + 1;
      } catch {
      }
      const ts = now();
      await kv.put(`diagram.${id}`, JSON.stringify({ id, title, kind, source, rev, by: "user", ts }));
      await kv.put("design.state", JSON.stringify({ approved: false, revs: {}, by: "user", ts }));
      await js.publish(`p.${ns}.chat.user`, JSON.stringify({ from: "user", kind: "decision", text: `Edited diagram ${title || id} (revision ${rev})`, ts }));
      await js.publish(`p.${ns}.board.general.inbox`, JSON.stringify({ task: id, from: "user", kind: "diagram_edited", round: rev, n: ts }));
    },
    approveDesign: async ({ revs }) => {
      const ns = current();
      const kv = await kvm.open(`boards_${ns}`);
      const ts = now();
      await kv.put("design.state", JSON.stringify({ approved: true, revs, by: "user", ts }));
      await js.publish(`p.${ns}.chat.user`, JSON.stringify({ from: "user", kind: "decision", text: `Approved the design (${Object.keys(revs).length} diagram${Object.keys(revs).length === 1 ? "" : "s"})`, ts }));
      await js.publish(`p.${ns}.board.general.inbox`, JSON.stringify({ task: "design", from: "user", kind: "design_approved", round: 0, n: ts }));
    },
    request: async (subject, payload, timeoutMs = 1e4) => {
      const reply = await nc.request(subject, JSON.stringify(payload ?? {}), { timeout: timeoutMs });
      return JSON.parse(reply.string());
    },
    saveProject: async (rec) => {
      const kv = await kvm.open("projects");
      await kv.put(`project.${rec.name}`, JSON.stringify(rec));
    }
  };
}

// src/model.js
var TASK_PREFIX = "task.";
var RANK = { board: 0, chat: 1, signal: 2 };
function cmp(a, b) {
  if (a.t !== b.t) return a.t - b.t;
  if (a.type !== b.type) return RANK[a.type] - RANK[b.type];
  return (a.seq ?? a.rev) - (b.seq ?? b.rev);
}
var Store = class {
  events = [];
  ids = /* @__PURE__ */ new Set();
  version = 0;
  clear() {
    this.events = [];
    this.ids = /* @__PURE__ */ new Set();
    this.version++;
  }
  add(ev) {
    if (this.ids.has(ev.id)) return -1;
    this.ids.add(ev.id);
    let i = this.events.length;
    while (i > 0 && cmp(this.events[i - 1], ev) > 0) i--;
    this.events.splice(i, 0, ev);
    this.annotate();
    this.version++;
    return i;
  }
  // A signal is a duplicate when the same (task, kind, round, from, to) was seen earlier.
  annotate() {
    const seen = /* @__PURE__ */ new Set();
    for (const ev of this.events) {
      if (ev.type !== "signal") continue;
      const key = [ev.task, ev.kind, ev.round, ev.from, ev.to].join("|");
      ev.dup = seen.has(key);
      seen.add(key);
    }
  }
};
function isTaskKey(key) {
  return key.startsWith(TASK_PREFIX);
}
var RESERVED = ["task.", "spec", "review.", "decision.", "feedback.", "git.", "diagram.", "design."];
function isAgentBoard(key) {
  return key !== "run" && !RESERVED.some((r) => key === r || key.startsWith(r.endsWith(".") ? r : r + "."));
}
function agentsOf(events, extra = []) {
  const set = new Set(extra);
  for (const ev of events) {
    if (ev.type === "signal") {
      if (ev.from && ev.from !== "?") set.add(ev.from);
      if (ev.to && ev.to !== "?") set.add(ev.to);
    } else if (ev.type === "chat") {
      if (ev.from && ev.from !== "?") set.add(ev.from);
    } else if (isAgentBoard(ev.key)) {
      set.add(ev.key);
    }
  }
  const list = [...set];
  for (const name of ["general", "user"]) {
    const i = list.indexOf(name);
    if (i > 0) list.unshift(...list.splice(i, 1));
  }
  return list;
}
function edgesOf(events) {
  const set = /* @__PURE__ */ new Set();
  for (const ev of events) {
    if (ev.type === "signal" && ev.from !== "?" && ev.to !== "?" && ev.from !== ev.to) {
      set.add(ev.from + ">" + ev.to);
    }
  }
  return [...set].map((s) => s.split(">"));
}
function stateAt(events, pos2) {
  const boards = /* @__PURE__ */ new Map();
  const tasks = /* @__PURE__ */ new Map();
  for (let i = 0; i < pos2 && i < events.length; i++) {
    const ev = events[i];
    if (ev.type === "chat") {
      if (ev.from === "user" && ev.kind === "message") boards.set("user", { value: ev.text, rev: ev.seq, t: ev.t, label: "msg" });
      continue;
    }
    if (ev.type !== "board") continue;
    if (isTaskKey(ev.key)) {
      if (ev.op !== "PUT") {
        tasks.delete(ev.key);
        continue;
      }
      let rec = {};
      try {
        rec = JSON.parse(ev.value);
      } catch {
        rec = { status: ev.value };
      }
      tasks.set(ev.key, { id: ev.key.slice(TASK_PREFIX.length), rev: ev.rev, t: ev.t, ...rec });
    } else if (ev.op !== "PUT") {
      boards.delete(ev.key);
    } else {
      boards.set(ev.key, { value: ev.value, rev: ev.rev, t: ev.t });
    }
  }
  return { boards, tasks };
}
var PALETTE = ["#38bdf8", "#f472b6", "#34d399", "#c084fc", "#fb923c", "#facc15", "#2dd4bf"];
function agentColor(name, agents) {
  if (name === "general") return "#f59e0b";
  const others = agents.filter((a) => a !== "general");
  const i = others.indexOf(name);
  return PALETTE[(i < 0 ? 0 : i) % PALETTE.length];
}
function kindColor(ev) {
  if (ev.type === "chat") return "#e879f9";
  if (ev.type === "board") return isTaskKey(ev.key) ? "#22d3ee" : "#94a3b8";
  switch (ev.kind) {
    case "task_assigned":
      return "#38bdf8";
    case "review_request":
      return "#fbbf24";
    case "review_done":
      return ev.verdict === "approved" ? "#4ade80" : "#fb7185";
    case "user_message":
      return "#e879f9";
    case "execute":
      return "#34d399";
    case "diagram_edited":
      return "#e879f9";
    case "design_approved":
      return "#4ade80";
    case "task_done":
      return ev.verdict === "approved" ? "#4ade80" : "#fb923c";
    default:
      return "#94a3b8";
  }
}
function signalLabel(ev) {
  const k = ev.kind.replaceAll("_", " ");
  return ev.round !== void 0 ? `${k} r${ev.round}` : k;
}
function fmtTime(t) {
  const d = new Date(t);
  const p = (n, w = 2) => String(n).padStart(w, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
}
function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

// src/graph.js
var FONT = "ui-sans-serif, system-ui, sans-serif";
var MONO = "ui-monospace, SFMono-Regular, Menlo, monospace";
var FLASH_MS = 1200;
function ease(p) {
  return p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
}
function fit(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + "\u2026").width > maxWidth) t = t.slice(0, -1);
  return t + "\u2026";
}
function wrap(ctx, text, maxWidth, maxLines) {
  const lines2 = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/)) {
      const next = line ? line + " " + word : word;
      if (ctx.measureText(next).width > maxWidth && line) {
        lines2.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    lines2.push(line);
  }
  if (lines2.length > maxLines) {
    lines2.length = maxLines;
    lines2[maxLines - 1] = lines2[maxLines - 1].replace(/.{0,2}$/, "\u2026");
  }
  return lines2;
}
var Graph = class {
  agents = [];
  edges = [];
  boards = /* @__PURE__ */ new Map();
  info = /* @__PURE__ */ new Map();
  selected = null;
  dots = [];
  flashes = /* @__PURE__ */ new Map();
  rects = /* @__PURE__ */ new Map();
  scheduled = false;
  constructor(canvas, { onSelect }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.onSelect = onSelect;
    new ResizeObserver(() => this.draw()).observe(canvas);
    canvas.addEventListener("click", (e) => {
      const r = canvas.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      let hit = null;
      for (const [name, c] of this.rects) {
        if (x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) hit = name;
      }
      this.onSelect(hit);
    });
  }
  update({ agents, edges, boards, selected, info }) {
    this.info = info ?? /* @__PURE__ */ new Map();
    this.agents = agents;
    this.edges = edges;
    this.boards = boards;
    this.selected = selected;
    this.request();
  }
  launch(ev, duration) {
    if (!this.rects.has(ev.from) || !this.rects.has(ev.to)) return;
    this.dots.push({
      from: ev.from,
      to: ev.to,
      color: kindColor(ev),
      label: signalLabel(ev) + (ev.dup ? " (dup)" : ""),
      t0: performance.now(),
      dur: duration
    });
    this.request();
  }
  flash(agent, color) {
    this.flashes.set(agent, { t0: performance.now(), color });
    this.request();
  }
  request() {
    if (this.scheduled) return;
    this.scheduled = true;
    requestAnimationFrame(() => {
      this.scheduled = false;
      this.draw();
    });
  }
  layout(w, h) {
    const rects = /* @__PURE__ */ new Map();
    const cardH = Math.max(140, Math.min(200, (h - 70) / 2));
    const hasGeneral = this.agents.includes("general");
    const hasUser = hasGeneral && this.agents.includes("user");
    const bottom = this.agents.filter((a) => !(hasGeneral && a === "general") && !(hasUser && a === "user"));
    const cardW = Math.max(150, Math.min(260, w / (bottom.length + 1) - 16));
    const place = (name, cx, cy) => rects.set(name, { x: cx - cardW / 2, y: cy - cardH / 2, w: cardW, h: cardH });
    if (hasGeneral) place("general", w / 2, cardH / 2 + 18);
    if (hasUser) place("user", Math.max(cardW / 2 + 8, Math.min(cardW / 2 + 24, w / 2 - cardW - 24)), cardH / 2 + 18);
    const by = hasGeneral ? h - cardH / 2 - 18 : h / 2;
    bottom.forEach((name, i) => place(name, w * (i + 1) / (bottom.length + 1), by));
    return { rects, cardH };
  }
  edgePoints(a, b, side) {
    const ra = this.rects.get(a);
    const rb = this.rects.get(b);
    const ca = { x: ra.x + ra.w / 2, y: ra.y + ra.h / 2 };
    const cb = { x: rb.x + rb.w / 2, y: rb.y + rb.h / 2 };
    const dx = cb.x - ca.x;
    const dy = cb.y - ca.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len * side;
    const ny = dx / len * side;
    const clip = (r, c, sx, sy) => {
      const tx = sx === 0 ? Infinity : r.w / 2 / Math.abs(sx);
      const ty = sy === 0 ? Infinity : r.h / 2 / Math.abs(sy);
      const t = Math.min(tx, ty);
      return { x: c.x + sx * t + nx, y: c.y + sy * t + ny };
    };
    const m = 8;
    return {
      p: clip(ra, ca, dx / len, dy / len),
      q: clip(rb, cb, -dx / len, -dy / len),
      m,
      dir: { x: dx / len, y: dy / len }
    };
  }
  draw() {
    const canvas = this.canvas;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const now = performance.now();
    if (!this.agents.length) {
      ctx.fillStyle = "#64748b";
      ctx.font = `14px ${FONT}`;
      ctx.textAlign = "center";
      ctx.fillText("No agents yet. Connect to a NATS server with boards or signals.", w / 2, h / 2);
      ctx.textAlign = "left";
      return;
    }
    const { rects, cardH } = this.layout(w, h);
    this.rects = rects;
    for (const [a, b] of this.edges) {
      if (!rects.has(a) || !rects.has(b)) continue;
      const { p, q, dir } = this.edgePoints(a, b, 9);
      ctx.strokeStyle = "#334155";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(q.x, q.y);
      ctx.stroke();
      ctx.fillStyle = "#475569";
      ctx.beginPath();
      ctx.moveTo(q.x, q.y);
      ctx.lineTo(q.x - dir.x * 9 - dir.y * 4.5, q.y - dir.y * 9 + dir.x * 4.5);
      ctx.lineTo(q.x - dir.x * 9 + dir.y * 4.5, q.y - dir.y * 9 - dir.x * 4.5);
      ctx.closePath();
      ctx.fill();
    }
    let active = false;
    for (const [name, r] of rects) {
      const color = agentColor(name, this.agents);
      const f = this.flashes.get(name);
      let glow = 0;
      if (f) {
        glow = 1 - (now - f.t0) / FLASH_MS;
        if (glow <= 0) this.flashes.delete(name);
        else active = true;
      }
      ctx.save();
      if (glow > 0) {
        ctx.shadowColor = f.color;
        ctx.shadowBlur = 28 * glow;
      }
      ctx.fillStyle = "#0f172a";
      ctx.beginPath();
      ctx.roundRect(r.x, r.y, r.w, r.h, 10);
      ctx.fill();
      ctx.restore();
      ctx.lineWidth = this.selected === name ? 2.5 : 1.5;
      ctx.strokeStyle = glow > 0 ? f.color : this.selected === name ? color : color + "88";
      ctx.beginPath();
      ctx.roundRect(r.x, r.y, r.w, r.h, 10);
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(r.x + 16, r.y + 19, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = `600 14px ${FONT}`;
      ctx.fillStyle = "#e2e8f0";
      ctx.fillText(name, r.x + 28, r.y + 24);
      const board = this.boards.get(name);
      const meta = this.info.get(name);
      ctx.font = `11px ${FONT}`;
      ctx.fillStyle = "#64748b";
      ctx.textAlign = "right";
      ctx.fillText(board ? `${board.label ?? "rev"} ${board.rev}` : "no board", r.x + r.w - 10, r.y + 23);
      ctx.textAlign = "left";
      if (meta) {
        const light = !meta.online ? "#475569" : meta.status && meta.status !== "idle" ? "#fbbf24" : "#34d399";
        ctx.fillStyle = light;
        ctx.beginPath();
        ctx.arc(r.x + r.w - 14, r.y + 41, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = `600 11px ${MONO}`;
        ctx.fillStyle = color;
        ctx.fillText(fit(ctx, meta.model, r.w - 44), r.x + 12, r.y + 44);
        ctx.font = `10px ${FONT}`;
        ctx.fillStyle = "#94a3b8";
        ctx.fillText(fit(ctx, meta.where, r.w - 24), r.x + 12, r.y + 58);
      }
      const lineY = r.y + (meta ? 66 : 34);
      ctx.strokeStyle = "#1e293b";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(r.x + 10, lineY);
      ctx.lineTo(r.x + r.w - 10, lineY);
      ctx.stroke();
      ctx.font = `12px ${MONO}`;
      const bodyY = lineY + 20;
      const maxLines = Math.max(2, Math.floor((r.y + r.h - bodyY - 4) / 15) + 1);
      if (board && board.value) {
        ctx.fillStyle = "#cbd5e1";
        wrap(ctx, board.value, r.w - 24, maxLines).forEach((line, i) => ctx.fillText(line, r.x + 12, bodyY + i * 15));
      } else {
        ctx.fillStyle = "#475569";
        ctx.fillText(name === "user" ? "(nothing said yet)" : "(empty)", r.x + 12, bodyY);
      }
    }
    this.dots = this.dots.filter((d) => {
      const p = (now - d.t0) / d.dur;
      if (p >= 1) {
        this.flashes.set(d.to, { t0: now, color: d.color });
        return false;
      }
      if (!rects.has(d.from) || !rects.has(d.to)) return false;
      const { p: a, q: b } = this.edgePoints(d.from, d.to, 9);
      const e = ease(Math.max(0, p));
      const x = a.x + (b.x - a.x) * e;
      const y = a.y + (b.y - a.y) * e;
      ctx.save();
      ctx.shadowColor = d.color;
      ctx.shadowBlur = 16;
      ctx.fillStyle = d.color;
      ctx.beginPath();
      ctx.arc(x, y, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.font = `600 11px ${FONT}`;
      const tw = ctx.measureText(d.label).width;
      ctx.fillStyle = "#020617dd";
      ctx.beginPath();
      ctx.roundRect(x - tw / 2 - 6, y - 30, tw + 12, 18, 6);
      ctx.fill();
      ctx.strokeStyle = d.color;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = d.color;
      ctx.textAlign = "center";
      ctx.fillText(d.label, x, y - 17);
      ctx.textAlign = "left";
      return true;
    });
    if (this.dots.length || active || this.flashes.size) this.request();
  }
};

// src/sequence.js
var FONT2 = "ui-sans-serif, system-ui, sans-serif";
var LABEL_W = 92;
var COL_W = 42;
var Sequence = class {
  events = [];
  agents = [];
  pos = 0;
  scroll = 0;
  hover = -1;
  info = /* @__PURE__ */ new Map();
  scheduled = false;
  constructor(canvas, { onJump, onHover, onLeave }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    new ResizeObserver(() => this.request()).observe(canvas);
    const indexAt = (e) => {
      const r = canvas.getBoundingClientRect();
      const x = e.clientX - r.left;
      if (x < LABEL_W) return -1;
      const i = Math.floor((x - LABEL_W + this.scroll) / COL_W);
      return i >= 0 && i < this.events.length ? i : -1;
    };
    canvas.addEventListener("click", (e) => {
      const i = indexAt(e);
      if (i >= 0) onJump(i);
    });
    canvas.addEventListener("mousemove", (e) => {
      const i = indexAt(e);
      if (i !== this.hover) {
        this.hover = i;
        this.request();
      }
      if (i >= 0) onHover(this.events[i], e.clientX, e.clientY);
      else onLeave();
    });
    canvas.addEventListener("mouseleave", () => {
      this.hover = -1;
      onLeave();
      this.request();
    });
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      this.scroll = this.clampScroll(this.scroll + e.deltaY + e.deltaX);
      this.manual = true;
      this.request();
    }, { passive: false });
  }
  clampScroll(s) {
    const avail = this.canvas.clientWidth - LABEL_W - 16;
    return Math.max(0, Math.min(s, Math.max(0, this.events.length * COL_W - avail)));
  }
  update({ events, agents, pos: pos2, info }) {
    this.info = info ?? /* @__PURE__ */ new Map();
    this.events = events;
    this.agents = agents;
    this.pos = pos2;
    this.manual = false;
    this.request();
  }
  request() {
    if (this.scheduled) return;
    this.scheduled = true;
    requestAnimationFrame(() => {
      this.scheduled = false;
      this.draw();
    });
  }
  lanes() {
    const lanes = [...this.agents];
    if (this.events.some((e) => e.type === "board" && isTaskKey(e.key))) lanes.push("tasks");
    return lanes;
  }
  draw() {
    const canvas = this.canvas;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const lanes = this.lanes();
    if (!lanes.length) return;
    const top = 30;
    const gap = Math.min(64, (h - top - 22) / Math.max(1, lanes.length - 1));
    const laneY = new Map(lanes.map((l, i) => [l, top + i * gap]));
    const avail = w - LABEL_W - 16;
    const total = this.events.length * COL_W;
    let target = 0;
    if (total > avail) target = this.clampScroll((this.pos - 0.5) * COL_W - avail * 0.6);
    if (!this.manual) {
      const diff = target - this.scroll;
      if (Math.abs(diff) > 0.5) {
        this.scroll += diff * 0.25;
        this.request();
      } else {
        this.scroll = target;
      }
    }
    const colX = (i) => LABEL_W + (i + 0.5) * COL_W - this.scroll;
    ctx.save();
    ctx.beginPath();
    ctx.rect(LABEL_W, 0, w - LABEL_W, h);
    ctx.clip();
    ctx.strokeStyle = "#1e293b";
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 5]);
    for (const [lane, y] of laneY) {
      ctx.beginPath();
      ctx.moveTo(LABEL_W, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    const current = this.pos - 1;
    if (current >= 0) {
      ctx.fillStyle = "#ffffff0d";
      ctx.fillRect(colX(current) - COL_W / 2, 8, COL_W, h - 16);
    }
    if (this.hover >= 0) {
      ctx.fillStyle = "#ffffff08";
      ctx.fillRect(colX(this.hover) - COL_W / 2, 8, COL_W, h - 16);
    }
    this.events.forEach((ev, i) => {
      const x = colX(i);
      if (x < LABEL_W - COL_W || x > w + COL_W) return;
      const color = kindColor(ev);
      ctx.globalAlpha = i < this.pos ? 1 : 0.28;
      if (ev.type === "signal") {
        const y1 = laneY.get(ev.from);
        const y2 = laneY.get(ev.to);
        if (y2 === void 0) return;
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = i === current ? 3 : 2;
        if (y1 !== void 0 && y1 !== y2) {
          ctx.setLineDash(ev.dup ? [3, 3] : []);
          ctx.beginPath();
          ctx.moveTo(x, y1);
          ctx.lineTo(x, y2);
          ctx.stroke();
          ctx.setLineDash([]);
          const s = y2 > y1 ? 1 : -1;
          ctx.beginPath();
          ctx.moveTo(x, y2);
          ctx.lineTo(x - 5, y2 - s * 9);
          ctx.lineTo(x + 5, y2 - s * 9);
          ctx.closePath();
          ctx.fill();
          ctx.beginPath();
          ctx.arc(x, y1, 3, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(x, y2, 5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.font = `600 10px ${FONT2}`;
        ctx.textAlign = "center";
        const my = y1 !== void 0 ? (y1 + y2) / 2 : y2 - 12;
        const txt = (ev.round !== void 0 ? "r" + ev.round : "") + (ev.dup ? " dup" : "");
        ctx.fillStyle = "#020617cc";
        const tw = ctx.measureText(txt).width;
        if (txt) ctx.fillRect(x - tw / 2 - 2, my - 7, tw + 4, 13);
        ctx.fillStyle = color;
        ctx.fillText(txt, x, my + 3);
        ctx.textAlign = "left";
      } else if (ev.type === "chat") {
        const y = laneY.get(ev.from);
        if (y === void 0) return;
        ctx.fillStyle = "#0f172a";
        ctx.strokeStyle = color;
        ctx.lineWidth = i === current ? 3 : 2;
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const lane = isTaskKey(ev.key) ? "tasks" : ev.key;
        const y = laneY.get(lane);
        if (y === void 0) return;
        const r = i === current ? 7 : 5.5;
        ctx.fillStyle = "#0f172a";
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x, y - r);
        ctx.lineTo(x + r, y);
        ctx.lineTo(x, y + r);
        ctx.lineTo(x - r, y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    });
    ctx.globalAlpha = 1;
    const cx = LABEL_W + this.pos * COL_W - this.scroll;
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(cx, 6);
    ctx.lineTo(cx, h - 6);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
    ctx.font = `600 12px ${FONT2}`;
    for (const [lane, y] of laneY) {
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(0, y - 11, LABEL_W - 4, 22);
      const color = lane === "tasks" ? "#22d3ee" : agentColor(lane, this.agents);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(14, y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#cbd5e1";
      const meta = this.info.get(lane);
      ctx.fillText(lane, 26, meta && gap >= 34 ? y - 1 : y + 4);
      if (meta && gap >= 34) {
        ctx.font = `9px ${FONT2}`;
        ctx.fillStyle = "#64748b";
        ctx.fillText(meta.model.length > 15 ? meta.model.slice(0, 14) + "\u2026" : meta.model, 26, y + 11);
        ctx.font = `600 12px ${FONT2}`;
      }
    }
    ctx.fillStyle = "#475569";
    ctx.font = `10px ${FONT2}`;
    ctx.fillText("event order \u2192", LABEL_W + 4, 14);
  }
};

// src/activity.js
var ICON = { read: "&#128196;", edit: "&#9998;", write: "&#128221;", shell: "$", bash: "$", grep: "&#128269;", glob: "&#128269;" };
function shortModel(model) {
  return (model ?? "").split("/").slice(1).join("/") || model || "";
}
function lines(s) {
  return s ? String(s).split("\n").length : 0;
}
function firstLine(s, n = 110) {
  const l = String(s ?? "").split("\n")[0];
  return l.length > n ? l.slice(0, n) + "\u2026" : l;
}
function summarize(a) {
  const i = a.input ?? {};
  const path = i.path ?? i.filePath ?? i.file ?? "";
  switch (a.tool) {
    case "shell":
    case "bash":
      return `<span class="text-slate-400">$</span> ${esc(firstLine(i.command))}`;
    case "read":
      return `read ${esc(path)}`;
    case "edit":
      return `edit ${esc(path)} <span class="text-emerald-400">+${lines(i.newString)}</span> <span class="text-rose-400">&minus;${lines(i.oldString)}</span>`;
    case "write":
      return `write ${esc(path)} <span class="text-emerald-400">+${lines(i.content)}</span>`;
    case "grep":
    case "glob":
      return `${esc(a.tool)} ${esc(i.pattern ?? "")}`;
    default:
      return `${esc(a.tool ?? "tool")} ${esc(firstLine(JSON.stringify(i), 80))}`;
  }
}
function diffHtml(oldS, newS) {
  const del = String(oldS ?? "").split("\n").filter((_, k, arr) => !(k === arr.length - 1 && arr[k] === ""));
  const add = String(newS ?? "").split("\n").filter((_, k, arr) => !(k === arr.length - 1 && arr[k] === ""));
  return del.map((l) => `<div class="bg-rose-500/10 text-rose-300">&minus; ${esc(l)}</div>`).join("") + add.map((l) => `<div class="bg-emerald-500/10 text-emerald-300">+ ${esc(l)}</div>`).join("");
}
function toolBody(a) {
  const i = a.input ?? {};
  if (a.tool === "edit") {
    return `<div class="font-mono text-[11px] leading-snug">${diffHtml(i.oldString, i.newString)}</div>`;
  }
  if (a.tool === "write") {
    const body = String(i.content ?? "");
    const preview = body.split("\n").slice(0, 60).join("\n");
    return `<pre class="whitespace-pre-wrap break-all font-mono text-[11px] text-emerald-300/90">${esc(preview)}${lines(body) > 60 ? "\n\u2026" : ""}</pre>`;
  }
  const inp = a.tool === "shell" || a.tool === "bash" ? i.command : JSON.stringify(i, null, 1);
  return `<pre class="whitespace-pre-wrap break-all font-mono text-[11px] text-slate-300">${esc(inp ?? "")}</pre>
    ${a.output ? `<div class="mt-1 text-[10px] uppercase tracking-wide text-slate-500">output${a.exit !== void 0 && a.exit !== null ? ` &middot; exit ${a.exit}` : ""}</div><pre class="max-h-60 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px] text-slate-400">${esc(a.output)}</pre>` : ""}`;
}
function fmtTokens(n) {
  return n >= 1e3 ? (n / 1e3).toFixed(1) + "k" : String(n ?? 0);
}
function groupWakes(recs) {
  const groups = [];
  let cur = null;
  for (const a of recs) {
    if (a.kind === "wake" || !cur) {
      cur = { wake: a.kind === "wake" ? a : null, items: [], input: 0, output: 0, cost: 0, end: null };
      groups.push(cur);
    }
    if (a.kind === "wake") continue;
    if (a.kind === "end") cur.end = a;
    else if (a.kind === "step") {
      cur.input += (a.tokens?.input ?? 0) + (a.tokens?.cache?.read ?? 0);
      cur.output += (a.tokens?.output ?? 0) + (a.tokens?.reasoning ?? 0);
      cur.cost += a.cost ?? 0;
    } else cur.items.push(a);
  }
  return groups;
}
function changesOf(recs) {
  const files = /* @__PURE__ */ new Map();
  for (const a of recs) {
    if (a.kind !== "tool" || a.tool !== "edit" && a.tool !== "write" || a.status === "error") continue;
    const path = a.input?.path ?? a.input?.filePath ?? a.input?.file ?? "?";
    if (!files.has(path)) files.set(path, []);
    files.get(path).push(a);
  }
  return files;
}
function renderActivity(recs, openState2) {
  if (!recs.length) return '<div class="text-slate-500">No tool calls recorded for this agent yet.</div>';
  const isOpen = (id, def = false) => openState2.has(id) ? openState2.get(id) : def;
  const open = (id, def = false) => isOpen(id, def) ? " open" : "";
  const files = changesOf(recs);
  const changes = files.size ? `<details data-id="changes"${open("changes")} class="mb-2 rounded-md border border-slate-800 bg-slate-950/60">
        <summary class="cursor-pointer px-2 py-1.5 font-medium text-slate-200">Changes <span class="text-slate-500">(${files.size} file${files.size === 1 ? "" : "s"})</span></summary>
        <div class="px-2 pb-2">${[...files.entries()].map(
    ([path, list]) => `<details data-id="f:${esc(path)}"${open("f:" + path)} class="mt-1">
              <summary class="cursor-pointer truncate font-mono text-[11px] text-slate-300">${esc(path)} <span class="text-slate-500">&times;${list.length}</span></summary>
              <div class="mt-1 space-y-1.5 border-l border-slate-700 pl-2">${list.map((a) => `<div>${toolBody(a)}</div>`).join("")}</div>
            </details>`
  ).join("")}</div>
      </details>` : "";
  const groups = groupWakes(recs);
  const wakeCount = groups.length;
  const wakes = groups.map((g, gi) => {
    const head = g.wake ? `${fmtTime(g.wake.ts).slice(0, 8)} &middot; ${g.wake.signals.length} signal${g.wake.signals.length === 1 ? "" : "s"} (${esc(g.wake.signals.map((s) => s.kind).join(", "))})` : "earlier activity";
    const tokens = g.input || g.output ? ` &middot; ${fmtTokens(g.input)} in / ${fmtTokens(g.output)} out${g.cost ? " &middot; $" + g.cost.toFixed(4) : ""}` : "";
    const done = g.end ? ` &middot; ${g.end.code === 0 ? "done" : "failed (exit " + g.end.code + ")"} in ${g.end.secs}s` : ' &middot; <span class="text-amber-300">running</span>';
    const rows = g.items.map((a, k) => {
      const id = `t:${a.seq ?? gi + "." + k}`;
      if (a.kind === "text") {
        return `<details data-id="${id}"${open(id)} class="py-0.5"><summary class="cursor-pointer truncate text-slate-300">&#128172; ${esc(firstLine(a.text, 90))}</summary><div class="mt-1 whitespace-pre-wrap break-words pl-4 text-slate-300">${esc(a.text)}</div></details>`;
      }
      if (a.kind === "log") {
        return `<div class="truncate py-0.5 text-slate-500">${esc(a.text)}</div>`;
      }
      const bad = a.status === "error" || a.exit !== void 0 && a.exit !== null && a.exit !== 0;
      return `<details data-id="${id}"${open(id)} class="py-0.5">
            <summary class="flex cursor-pointer items-baseline gap-2 ${bad ? "text-rose-300" : "text-slate-300"}">
              <span class="w-4 shrink-0 text-center text-slate-500">${ICON[a.tool] ?? "&#9881;"}</span>
              <span class="min-w-0 flex-1 truncate">${summarize(a)}</span>
              <span class="shrink-0 text-[10px] text-slate-600">${a.ms != null ? a.ms + "ms" : ""}</span>
            </summary>
            <div class="mt-1 rounded border border-slate-800 bg-slate-950/70 p-2">${toolBody(a)}</div>
          </details>`;
    }).join("");
    return `<details data-id="w:${gi}"${open("w:" + gi, gi === wakeCount - 1)} class="mb-1">
        <summary class="cursor-pointer rounded bg-slate-800/60 px-2 py-1 text-[11px] text-slate-400">${head}${tokens}${done}</summary>
        <div class="mt-1 space-y-0.5 border-l border-slate-800 pl-2">${rows || '<div class="text-slate-600">no tool calls</div>'}</div>
      </details>`;
  }).join("");
  return changes + wakes;
}

// src/branches.js
var FONT3 = "ui-sans-serif, system-ui, sans-serif";
var LABEL_W2 = 178;
var COL_W2 = 60;
var TOP = 46;
function laneColor(lane, agents) {
  if (lane.kind === "main") return "#94a3b8";
  if (lane.kind === "feature") return "#f59e0b";
  return lane.bot ? agentColor(lane.bot, agents) : "#38bdf8";
}
var BranchGraph = class {
  graph = null;
  agents = [];
  info = /* @__PURE__ */ new Map();
  scroll = 0;
  manual = false;
  hover = -1;
  pos = [];
  scheduled = false;
  constructor(canvas, { onHover, onLeave }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    new ResizeObserver(() => this.request()).observe(canvas);
    canvas.addEventListener("mousemove", (e) => {
      const r = canvas.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      let best = -1;
      let bestD = 14;
      this.pos.forEach((p, i) => {
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      });
      if (best !== this.hover) {
        this.hover = best;
        this.request();
      }
      if (best >= 0) onHover(this.graph.commits[best], e.clientX, e.clientY);
      else onLeave();
    });
    canvas.addEventListener("mouseleave", () => {
      this.hover = -1;
      onLeave();
      this.request();
    });
    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.scroll = this.clamp(this.scroll + e.deltaY + e.deltaX);
        this.manual = true;
        this.request();
      },
      { passive: false }
    );
  }
  clamp(s) {
    const n = this.graph?.commits.length ?? 0;
    const avail = this.canvas.clientWidth - LABEL_W2 - 24;
    return Math.max(0, Math.min(s, Math.max(0, n * COL_W2 - avail)));
  }
  update(graph2, agents, info) {
    this.graph = graph2;
    this.agents = agents;
    this.info = info ?? /* @__PURE__ */ new Map();
    this.manual = false;
    this.request();
  }
  request() {
    if (this.scheduled) return;
    this.scheduled = true;
    requestAnimationFrame(() => {
      this.scheduled = false;
      this.draw();
    });
  }
  draw() {
    const canvas = this.canvas;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    this.pos = [];
    const g = this.graph;
    if (!g || !g.feature) {
      ctx.fillStyle = "#64748b";
      ctx.font = `14px ${FONT3}`;
      ctx.textAlign = "center";
      ctx.fillText("No branches yet.", w / 2, h / 2 - 8);
      ctx.font = `12px ${FONT3}`;
      ctx.fillText("When the run starts, the General creates the feature branch and every bot branch shows up here.", w / 2, h / 2 + 14);
      ctx.textAlign = "left";
      return;
    }
    const lanes = g.lanes;
    const gap = Math.max(34, Math.min(70, (h - TOP - 30) / Math.max(1, lanes.length - 1)));
    const laneY = new Map(lanes.map((l, i) => [l.name, TOP + i * gap]));
    const colors = new Map(lanes.map((l) => [l.name, laneColor(l, this.agents)]));
    const avail = w - LABEL_W2 - 24;
    const total = g.commits.length * COL_W2;
    if (!this.manual) this.scroll = this.clamp(total - avail);
    const index = new Map(g.commits.map((c, i) => [c.sha, i]));
    const px = (i) => LABEL_W2 + (i + 0.5) * COL_W2 - this.scroll;
    ctx.save();
    ctx.beginPath();
    ctx.rect(LABEL_W2, 0, w - LABEL_W2, h);
    ctx.clip();
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 6]);
    for (const l of lanes) {
      ctx.strokeStyle = "#1e293b";
      ctx.beginPath();
      ctx.moveTo(LABEL_W2, laneY.get(l.name));
      ctx.lineTo(w, laneY.get(l.name));
      ctx.stroke();
    }
    ctx.setLineDash([]);
    g.commits.forEach((c, i) => {
      const x = px(i);
      const y = laneY.get(c.lane);
      c.parents.forEach((p, k) => {
        const pi = index.get(p);
        if (pi === void 0) return;
        const parent = g.commits[pi];
        const x0 = px(pi);
        const y0 = laneY.get(parent.lane);
        const merge = k > 0;
        ctx.strokeStyle = merge ? colors.get(parent.lane) : colors.get(parent.lane === c.lane ? c.lane : c.lane);
        ctx.lineWidth = merge ? 3 : 2.5;
        ctx.globalAlpha = merge ? 0.95 : 0.8;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        if (y0 === y) ctx.lineTo(x, y);
        else ctx.bezierCurveTo(x0 + (x - x0) * 0.55, y0, x0 + (x - x0) * 0.45, y, x, y);
        ctx.stroke();
      });
    });
    ctx.globalAlpha = 1;
    g.commits.forEach((c, i) => {
      const x = px(i);
      const y = laneY.get(c.lane);
      this.pos.push({ x, y });
      const isMerge = c.parents.filter((p) => index.has(p)).length > 1;
      const color = colors.get(c.lane);
      const r = isMerge ? 8 : 6;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = isMerge ? color : "#0f172a";
      ctx.fill();
      ctx.lineWidth = this.hover === i ? 3.5 : 2.5;
      ctx.strokeStyle = this.hover === i ? "#ffffff" : isMerge ? "#0f172a" : color;
      ctx.stroke();
      const m = c.subject.match(/^Merge (\S+?):/);
      if (m) {
        ctx.font = `700 11px ${FONT3}`;
        const tw = ctx.measureText(m[1]).width;
        ctx.fillStyle = "#020617dd";
        ctx.beginPath();
        ctx.roundRect(x - tw / 2 - 5, y - 30, tw + 10, 17, 5);
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.textAlign = "center";
        ctx.fillText(m[1], x, y - 17.5);
        ctx.textAlign = "left";
      }
    });
    ctx.font = `600 10px ${FONT3}`;
    for (const l of lanes) {
      const tip2 = g.commits.findIndex((c) => c.sha.startsWith(l.tip ?? "#"));
      if (tip2 < 0) continue;
      const x = px(tip2) + 12;
      const y = laneY.get(l.name);
      const label = (g.head === l.name ? "HEAD \u2192 " : "") + (l.kind === "bot" ? l.name.split("/").slice(2).join("/") || l.name : l.name);
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = "#020617cc";
      ctx.beginPath();
      ctx.roundRect(x - 3, y - 8, tw + 10, 16, 5);
      ctx.fill();
      ctx.fillStyle = colors.get(l.name);
      ctx.fillText(label, x + 2, y + 3);
      if (l.kind === "feature" && g.delivered) {
        ctx.fillStyle = "#34d399";
        const t = "delivered to your repo";
        const tw2 = ctx.measureText(t).width;
        ctx.fillStyle = "#064e3bcc";
        ctx.beginPath();
        ctx.roundRect(x - 3, y + 10, tw2 + 10, 16, 5);
        ctx.fill();
        ctx.fillStyle = "#6ee7b7";
        ctx.fillText(t, x + 2, y + 22);
      }
    }
    ctx.restore();
    for (const l of lanes) {
      const y = laneY.get(l.name);
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(0, y - 20, LABEL_W2 - 6, 40);
      ctx.fillStyle = colors.get(l.name);
      ctx.beginPath();
      ctx.arc(14, y - 3, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = `600 12px ${FONT3}`;
      ctx.fillStyle = "#e2e8f0";
      let name = l.name;
      while (name.length > 3 && ctx.measureText(name).width > LABEL_W2 - 40) name = name.slice(0, -2);
      ctx.fillText(name === l.name ? name : name + "\u2026", 26, y);
      ctx.font = `10px ${FONT3}`;
      ctx.fillStyle = "#64748b";
      const meta = l.kind === "main" ? "your base branch" : l.kind === "feature" ? "the General's branch" : this.info.get(l.bot)?.model ?? l.bot ?? "";
      ctx.fillText(meta, 26, y + 13);
    }
    ctx.font = `10px ${FONT3}`;
    ctx.fillStyle = "#475569";
    ctx.fillText("time \u2192", LABEL_W2 + 6, 14);
  }
};
function describeCommit(c) {
  return `<div class="font-mono text-amber-300">${c.short}</div><div class="text-slate-100">${c.subject.replace(/</g, "&lt;")}</div>
    <div class="text-slate-400">${c.author.replace(/</g, "&lt;")} &middot; ${fmtTime(c.ts).slice(0, 8)} &middot; on ${c.lane.replace(/</g, "&lt;")}</div>`;
}

// src/design.js
function sanitizeSvg(text) {
  const doc = new DOMParser().parseFromString(text, "image/svg+xml");
  const root = doc.documentElement;
  if (!root || root.nodeName.toLowerCase() !== "svg" || doc.querySelector("parsererror")) return null;
  for (const el of [...root.querySelectorAll("script, foreignObject, iframe, object, embed")]) el.remove();
  for (const el of root.querySelectorAll("*")) {
    for (const a of [...el.attributes]) {
      const n = a.name.toLowerCase();
      if (n.startsWith("on") || n === "href" || n === "xlink:href") el.removeAttribute(a.name);
    }
  }
  for (const st of root.querySelectorAll("style")) st.textContent = st.textContent.replace(/@import[^;]*;?/gi, "").replace(/url\([^)]*\)/gi, "");
  return root;
}
function fit2(svg, maxScale) {
  const w = parseFloat(svg.getAttribute("width"));
  const h = parseFloat(svg.getAttribute("height"));
  if (w && h && !svg.getAttribute("viewBox")) svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
  svg.removeAttribute("width");
  svg.removeAttribute("height");
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  svg.style.width = "100%";
  svg.style.height = "auto";
  svg.style.maxWidth = w ? `${Math.round(w * maxScale)}px` : "100%";
  svg.style.display = "block";
  svg.style.margin = "0 auto";
}
function pickInfo(target, root) {
  const g = target.closest?.("g[id]");
  if (!g || !root.contains(g)) return null;
  const id = g.id;
  const text = [...g.querySelectorAll("text")].map((t) => t.textContent.trim()).filter(Boolean).join(" ");
  if (id.startsWith("link_")) return { g, what: "arrow", id, label: text || id.slice(5).replaceAll("_", " ") };
  if (id.startsWith("cluster_")) return { g, what: "group", id, label: id.slice(8) };
  if (id.startsWith("elem_")) return { g, what: "component", id, label: id.slice(5) };
  return { g, what: "state", id, label: id };
}
function showSvg(container, svgText, onPick, maxScale = 1) {
  const svg = svgText ? sanitizeSvg(svgText) : null;
  container.replaceChildren();
  if (!svg) {
    container.textContent = "The picture could not be shown.";
    return null;
  }
  fit2(svg, maxScale);
  const node = document.importNode(svg, true);
  container.appendChild(node);
  let picked = null;
  if (onPick) {
    node.style.cursor = "pointer";
    node.addEventListener("click", (e) => {
      const info = pickInfo(e.target, node);
      if (!info) return;
      if (picked) picked.style.filter = "";
      picked = info.g;
      picked.style.filter = "drop-shadow(0 0 5px #d946ef)";
      onPick(info);
    });
  }
  return node;
}
var cache = /* @__PURE__ */ new Map();
async function renderPlantUml(conn2, source) {
  if (cache.has(source)) return cache.get(source);
  if (!conn2) return { ok: false, error: { message: "Not connected." } };
  let res;
  try {
    res = await conn2.request("ops.diagram.render", { source }, 25e3);
  } catch {
    return { ok: false, error: { message: "The General's runner did not answer, and it does the rendering. Is it running?" }, transient: true };
  }
  if (cache.size > 80) cache.delete(cache.keys().next().value);
  cache.set(source, res);
  return res;
}
var STATUS_COLOR = {
  planned: "#E2E8F0",
  assigned: "#BAE6FD",
  in_progress: "#BAE6FD",
  done: "#DDD6FE",
  in_review: "#F5D0FE",
  changes_requested: "#FECDD3",
  needs_rebase: "#FED7AA",
  merged: "#BBF7D0",
  blocked: "#FCA5A5",
  failed: "#FCA5A5"
};
var STATUS_LABEL = { planned: "planned", in_progress: "working", done: "done, awaiting merge", in_review: "waiting for review", changes_requested: "changes requested", needs_rebase: "conflict", merged: "merged", blocked: "blocked", failed: "failed" };
function wrap2(text, width) {
  const words = String(text ?? "").replaceAll('"', "'").split(/\s+/);
  const lines2 = [];
  let line = "";
  for (const w of words) {
    if ((line + " " + w).trim().length > width && line) {
      lines2.push(line);
      line = w;
    } else line = (line + " " + w).trim();
  }
  if (line) lines2.push(line);
  return lines2.join("\\n");
}
function planToPlantUml(tasks) {
  const list = [...tasks].sort((a, b) => String(a.id).localeCompare(String(b.id), void 0, { numeric: true }));
  const safe = (id) => "t_" + String(id).replace(/[^A-Za-z0-9]/g, "_");
  const ids = new Set(list.map((t) => t.id));
  const out = ["@startuml", "left to right direction", "skinparam shadowing false", "skinparam defaultFontName sans-serif", "skinparam rectangle {", "  RoundCorner 14", "  FontSize 12", "}"];
  for (const t of list) {
    const who = t.assignee ? `\\n(${t.assignee})` : "";
    out.push(`rectangle "<b>${t.id}</b>\\n${wrap2(t.title, 22)}${who}" as ${safe(t.id)} ${STATUS_COLOR[t.status] ?? STATUS_COLOR.planned}`);
  }
  for (const t of list) for (const d of t.depends_on ?? []) if (ids.has(d)) out.push(`${safe(d)} --> ${safe(t.id)}`);
  const used = [...new Set(list.map((t) => t.status ?? "planned"))];
  out.push("legend right");
  for (const s of used) out.push(`  |<${STATUS_COLOR[s] ?? STATUS_COLOR.planned}> ${STATUS_LABEL[s] ?? s} |`);
  out.push("endlegend", "@enduml");
  return out.join("\n");
}
var DesignPanel = class {
  diagrams = /* @__PURE__ */ new Map();
  // id -> { latest, revs: [] }
  state = null;
  selected = null;
  viewRev = null;
  // an older revision being looked at
  loadedRev = null;
  // the revision the editor text is based on
  dirty = false;
  shownKey = "";
  pick = null;
  timer = null;
  constructor(deps) {
    this.d = deps;
    const $2 = (id) => document.getElementById(id);
    this.el = {
      bar: $2("designBar"),
      view: $2("designView"),
      comment: $2("designComment"),
      cText: $2("designCommentText"),
      cTitle: $2("designCommentTitle"),
      src: $2("designSrc"),
      text: $2("designText"),
      err: $2("designErr"),
      save: $2("designSave"),
      revs: $2("designRevs"),
      banner: $2("designBanner"),
      modal: $2("diagramModal"),
      mBody: $2("dmBody"),
      mTitle: $2("dmTitle")
    };
    $2("designCommentSend").addEventListener("click", () => this.sendComment());
    $2("designCommentCancel").addEventListener("click", () => this.closeComment());
    this.el.text.addEventListener("input", () => {
      this.dirty = this.el.text.value.trim() !== (this.currentRecord()?.source ?? "").trim();
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.preview(), 600);
    });
    this.el.save.addEventListener("click", () => this.save());
    this.el.revs.addEventListener("change", () => {
      const v = this.el.revs.value;
      this.viewRev = v === "latest" ? null : Number(v);
      this.dirty = false;
      this.loadedRev = null;
      this.draw(true);
    });
    $2("dmClose").addEventListener("click", () => this.el.modal.classList.add("hidden"));
    $2("designExpand").addEventListener("click", () => this.expand());
    this.el.bar.addEventListener("click", (e) => {
      const b = e.target.closest("[data-diagram]");
      if (b) this.select(b.dataset.diagram);
      if (e.target.closest("#designApprove")) this.approve();
    });
  }
  currentRecord() {
    const d = this.diagrams.get(this.selected);
    if (!d) return null;
    return this.viewRev == null ? d.latest : d.revs.find((r) => r.rev === this.viewRev) ?? d.latest;
  }
  isApproved() {
    if (!this.state?.approved || !this.diagrams.size) return false;
    return [...this.diagrams.values()].every((d) => this.state.revs?.[d.latest.id] === d.latest.rev);
  }
  select(id) {
    if (!this.diagrams.has(id)) return;
    this.selected = id;
    this.viewRev = null;
    this.dirty = false;
    this.loadedRev = null;
    this.closeComment();
    this.draw(true);
  }
  update(diagrams, state) {
    this.diagrams = diagrams;
    this.state = state;
    if (!this.selected || !diagrams.has(this.selected)) this.selected = [...diagrams.keys()][0] ?? null;
    this.draw(false);
  }
  async draw(force) {
    const rec = this.currentRecord();
    this.drawBar();
    if (!rec) {
      this.el.view.innerHTML = '<div class="p-4 text-xs text-slate-500">No diagrams yet. When the requirements are clear the General draws the design here (component, state, sequence), and you can click any element to comment on it.</div>';
      this.el.src.classList.add("hidden");
      this.el.revs.innerHTML = "";
      return;
    }
    this.el.src.classList.remove("hidden");
    const d = this.diagrams.get(this.selected);
    const behind = this.loadedRev !== null && this.loadedRev !== rec.rev;
    if (this.loadedRev === null || behind && !this.dirty) {
      this.el.text.value = rec.source;
      this.loadedRev = rec.rev;
      this.dirty = false;
    }
    this.el.banner.classList.toggle("hidden", !(this.dirty && behind));
    this.el.banner.innerHTML = `${esc(d.latest.by === "user" ? "You" : d.latest.by)} saved revision ${d.latest.rev} while you were editing. <button id="designReload" class="underline">Discard my edits and load it</button>`;
    const reload = document.getElementById("designReload");
    if (reload) reload.onclick = () => {
      this.dirty = false;
      this.loadedRev = null;
      this.draw(true);
    };
    this.el.revs.innerHTML = [...d.revs].reverse().map((r, i) => `<option value="${i === 0 ? "latest" : r.rev}" ${(this.viewRev == null ? i === 0 : r.rev === this.viewRev) ? "selected" : ""}>rev ${r.rev} \xB7 ${r.by === "user" ? "you" : esc(r.by)} \xB7 ${fmtTime(r.ts).slice(0, 8)}</option>`).join("");
    const key = `${this.selected}:${rec.rev}:${this.dirty ? this.el.text.value : ""}`;
    if (force || key !== this.shownKey) {
      this.shownKey = key;
      await this.preview(rec);
    }
  }
  drawBar() {
    const items = [...this.diagrams.values()].map((d) => d.latest);
    const approved = this.isApproved();
    const pills = items.map((r) => {
      const ok = this.state?.approved && this.state.revs?.[r.id] === r.rev;
      return `<button data-diagram="${esc(r.id)}" class="rounded-full border px-2.5 py-1 text-[11px] ${r.id === this.selected ? "border-fuchsia-400 bg-fuchsia-500/20 text-fuchsia-100" : "border-slate-700 text-slate-300 hover:bg-slate-800"}">${esc(r.title || r.id)} <span class="text-slate-500">r${r.rev}${r.by === "user" ? " you" : ""}</span>${ok ? ' <span class="text-emerald-300">&#10003;</span>' : ""}</button>`;
    }).join("");
    this.el.bar.innerHTML = `<div class="flex flex-wrap items-center gap-1.5">${pills || '<span class="text-slate-500">no diagrams</span>'}</div>
      <div class="ml-auto flex items-center gap-2">
        ${items.length ? approved ? '<span class="rounded-full border border-emerald-500/50 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">design approved</span>' : '<button id="designApprove" class="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500">Approve design</button>' : ""}
      </div>`;
  }
  async preview(rec) {
    const r = rec ?? this.currentRecord();
    const source = this.dirty ? this.el.text.value : r?.source;
    if (!source) return;
    this.el.view.innerHTML = '<div class="p-4 text-xs text-slate-500">drawing\u2026</div>';
    const res = await renderPlantUml(this.d.conn(), source);
    if (source !== (this.dirty ? this.el.text.value : this.currentRecord()?.source)) return;
    this.el.save.disabled = !(this.dirty && res.ok);
    if (!res.ok) {
      const e = res.error;
      this.el.err.textContent = e.line ? `Line ${e.line}: ${e.message}` : e.message;
      this.el.err.classList.remove("hidden");
      this.el.view.innerHTML = `<div class="p-4 text-xs text-rose-300">${esc(e.line ? `Line ${e.line}: ${e.message}` : e.message)}</div>`;
      return;
    }
    this.el.err.classList.add("hidden");
    const host = document.createElement("div");
    host.className = "rounded-md bg-white p-2";
    this.el.view.replaceChildren(host);
    showSvg(host, res.svg, (info) => this.openComment(info));
    this.lastSvg = res.svg;
  }
  openComment(info) {
    const rec = this.currentRecord();
    this.pick = { diagram: rec.id, rev: rec.rev, what: info.what, id: info.id, label: info.label };
    this.el.cTitle.innerHTML = `Comment on ${esc(info.what)} <b class="text-fuchsia-200">${esc(info.label)}</b> <span class="text-slate-500">in ${esc(rec.title || rec.id)}, revision ${rec.rev}</span>`;
    this.el.comment.classList.remove("hidden");
    this.el.cText.value = "";
    this.el.cText.focus();
  }
  closeComment() {
    this.pick = null;
    this.el.comment.classList.add("hidden");
  }
  sendComment() {
    const text = this.el.cText.value.trim();
    if (!text || !this.pick) return;
    this.d.onComment(text, this.pick);
    this.closeComment();
  }
  save() {
    const rec = this.diagrams.get(this.selected)?.latest;
    if (!rec) return;
    this.d.onSave({ id: rec.id, title: rec.title, kind: rec.kind, source: this.el.text.value.trim() + "\n", baseRev: rec.rev });
    this.dirty = false;
    this.loadedRev = null;
    this.viewRev = null;
  }
  approve() {
    const revs = Object.fromEntries([...this.diagrams.values()].map((d) => [d.latest.id, d.latest.rev]));
    this.d.onApprove(revs);
  }
  async expand() {
    const rec = this.currentRecord();
    if (!rec || !this.lastSvg) return;
    this.el.mTitle.textContent = `${rec.title || rec.id} \xB7 revision ${rec.rev}`;
    const host = document.createElement("div");
    host.className = "rounded-md bg-white p-3";
    this.el.mBody.replaceChildren(host);
    showSvg(host, this.lastSvg, (info) => {
      this.el.modal.classList.add("hidden");
      this.openComment(info);
    }, 2);
    this.el.modal.classList.remove("hidden");
  }
};

// src/main.js
var $ = (id) => document.getElementById(id);
var SETTINGS_KEY = "agentboard.viewer.settings";
var store = new Store();
var pos = 0;
var playing = false;
var playTimer = null;
var conn = null;
var loaded = false;
var loadTimer = null;
var status = { state: "idle" };
var selAgent = null;
var selEvent = null;
var logVersion = -1;
var tab = "chat";
var gitGraph = null;
var unread = 0;
var notice = "";
var agentStatus = /* @__PURE__ */ new Map();
var registry = /* @__PURE__ */ new Map();
var projects = /* @__PURE__ */ new Map();
var activeProject = null;
var activity = [];
var openState = /* @__PURE__ */ new Map();
var rightTab = "req";
var planMode = "list";
var seenDiagrams = /* @__PURE__ */ new Set();
var planGraphSource = "";
var planGraphSvg = "";
var autoPlanRev = null;
var editingProject = null;
function entryOnline(e) {
  return !!e && e.online && Date.now() - e.lastSeen < 45e3;
}
function infoMap() {
  const m = /* @__PURE__ */ new Map();
  for (const e of registry.values()) {
    const online = entryOnline(e);
    m.set(e.name, {
      model: shortModel(e.model),
      fullModel: e.model,
      role: e.role,
      provider: e.provider,
      location: e.location,
      host: e.host,
      where: [e.provider, e.location].filter(Boolean).join(" \xB7 "),
      online,
      status: online ? e.status : "offline"
    });
  }
  m.set("user", { model: "human", fullModel: "human", role: "you", provider: "browser", location: "this web page", where: "browser \xB7 this web page", online: status.state === "connected", status: "idle" });
  return m;
}
function allAgents() {
  return agentsOf(store.events, [...registry.keys()]);
}
var softTimer = null;
function softRefresh() {
  clearTimeout(softTimer);
  softTimer = setTimeout(refresh, 120);
}
function onRegistry(entry) {
  registry.set(entry.name, entry);
  softRefresh();
}
function onActivity(rec) {
  activity.push(rec);
  softRefresh();
}
function switchWorkspace() {
  stopPlay();
  store.clear();
  pos = 0;
  loaded = false;
  selAgent = null;
  selEvent = null;
  activity = [];
  gitGraph = null;
  agentStatus.clear();
  openState.clear();
  rightTab = "req";
  autoPlanRev = null;
  seenDiagrams.clear();
  planGraphSource = "";
  planGraphSvg = "";
  designPanel?.update(/* @__PURE__ */ new Map(), null);
  notice = "";
  clearTimeout(loadTimer);
  if (conn && activeProject) {
    conn.attach(nsOf(activeProject), { onEvent, onActivity });
    loadTimer = setTimeout(finishLoad, 1500);
  } else if (conn) {
    conn.detach();
  }
  refresh();
}
function onProject(key, value) {
  if (key === "_active") {
    if (value !== activeProject) {
      activeProject = value;
      switchWorkspace();
    }
  } else if (key.startsWith("project.")) {
    const name = key.slice(8);
    if (value === null) projects.delete(name);
    else projects.set(name, JSON.parse(value));
  }
  renderProjects();
}
var graph = new Graph($("graph"), {
  onSelect: (agent) => {
    selAgent = agent;
    refresh();
  }
});
var tip = $("tip");
var seq = new Sequence($("seq"), {
  onJump: (i) => {
    stopPlay();
    selEvent = store.events[i];
    pos = i + 1;
    refresh();
  },
  onHover: (ev, x, y) => {
    tip.innerHTML = describe(ev, true);
    tip.classList.remove("hidden");
    const left = Math.min(x + 14, window.innerWidth - tip.offsetWidth - 8);
    tip.style.left = left + "px";
    tip.style.top = Math.max(8, y - tip.offsetHeight - 14) + "px";
  },
  onLeave: () => tip.classList.add("hidden")
});
var branchTip = $("branchTip");
var branchGraph = new BranchGraph($("branchCanvas"), {
  onHover: (c, x, y) => {
    branchTip.innerHTML = describeCommit(c);
    branchTip.classList.remove("hidden");
    branchTip.style.left = Math.min(x + 14, window.innerWidth - branchTip.offsetWidth - 8) + "px";
    branchTip.style.top = Math.max(8, y - branchTip.offsetHeight - 14) + "px";
  },
  onLeave: () => branchTip.classList.add("hidden")
});
function renderBranches() {
  branchGraph.update(gitGraph, allAgents(), infoMap());
  const g = gitGraph;
  const head = $("branchHeader");
  const table = $("branchTable");
  if (!g || !g.feature) {
    head.innerHTML = '<span class="text-slate-500">No run yet.</span>';
    table.innerHTML = "";
    return;
  }
  const merged = g.branches.filter((b) => b.kind === "bot" && b.merged).length;
  const bots = g.branches.filter((b) => b.kind === "bot").length;
  head.innerHTML = `Feature branch <span class="font-mono text-amber-300">${esc(g.feature)}</span> from <span class="font-mono text-slate-200">${esc(g.base)}</span> &middot; ${merged} of ${bots} bot branches merged${g.delivered ? ' &middot; <span class="rounded-full border border-emerald-500/50 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">delivered to your repo</span>' : ""}
    <span class="ml-2 text-xs text-slate-500">updated ${fmtTime(g.ts).slice(0, 8)} &middot; bots appear here when they push a finished task</span>`;
  const info = infoMap();
  table.innerHTML = `<table class="w-full text-left"><thead class="text-[11px] uppercase tracking-wide text-slate-500"><tr><th class="pb-1 pr-3">Branch</th><th class="pb-1 pr-3">Who</th><th class="pb-1 pr-3">Tip</th><th class="pb-1 pr-3">Commits</th><th class="pb-1">State</th></tr></thead><tbody>${g.branches.map((b) => {
    const meta = b.bot ? info.get(b.bot) : null;
    const color = b.kind === "feature" ? "#f59e0b" : b.bot ? agentColor(b.bot, allAgents()) : "#94a3b8";
    const state = b.kind === "feature" ? `${b.ahead} commit${b.ahead === 1 ? "" : "s"} ahead of ${esc(g.base)}` : b.merged ? '<span class="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-emerald-300">merged into feature</span>' : `<span class="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-amber-300">open, ${b.ahead} commit${b.ahead === 1 ? "" : "s"} not merged</span>`;
    return `<tr class="border-t border-slate-800"><td class="py-1.5 pr-3 font-mono" style="color:${color}">${esc(b.name)}</td><td class="py-1.5 pr-3 text-slate-300">${b.bot ? esc(b.bot) + (meta ? ` <span class="text-slate-500">(${esc(meta.model)})</span>` : "") : "General"}</td><td class="py-1.5 pr-3 font-mono text-slate-400">${esc(b.tip)}</td><td class="py-1.5 pr-3 text-slate-300">${b.ahead}</td><td class="py-1.5">${state}</td></tr>`;
  }).join("")}</tbody></table>`;
}
function speed() {
  return Number($("speed").value);
}
function describe(ev, long = false) {
  if (ev.type === "chat") {
    return `<div class="font-semibold" style="color:${kindColor(ev)}">chat &middot; ${esc(ev.from)}${ev.kind !== "message" ? " &middot; " + esc(ev.kind) : ""}</div>
      <div class="text-slate-500">${fmtTime(ev.t)} &middot; chat seq ${ev.seq}</div>
      <div class="mt-1 whitespace-pre-wrap break-words text-slate-300">${esc(ev.text)}</div>`;
  }
  if (ev.type === "signal") {
    const c = kindColor(ev);
    return `<div class="font-semibold" style="color:${c}">${esc(signalLabel(ev))}${ev.verdict ? " &middot; " + esc(ev.verdict) : ""}${ev.dup ? ' <span class="text-amber-300">duplicate</span>' : ""}</div>
      <div class="text-slate-300">${esc(ev.from)} &rarr; ${esc(ev.to)}${ev.task ? " &middot; task " + esc(ev.task) : ""}</div>
      <div class="text-slate-500">${fmtTime(ev.t)} &middot; stream seq ${ev.seq}</div>${long ? `<pre class="mt-1 whitespace-pre-wrap break-all text-slate-400">${esc(ev.raw)}</pre>` : ""}`;
  }
  return `<div class="font-semibold" style="color:${kindColor(ev)}">board write &middot; ${esc(ev.key)}</div>
    <div class="text-slate-500">${fmtTime(ev.t)} &middot; revision ${ev.rev}${ev.op !== "PUT" ? " &middot; " + ev.op : ""}</div>
    <pre class="mt-1 whitespace-pre-wrap break-all text-slate-300">${esc(ev.value.length > 4e3 ? ev.value.slice(0, 4e3) + "\n\u2026 [" + (ev.value.length - 4e3) + " more characters]" : ev.value)}</pre>`;
}
function setStatus(s) {
  status = s;
  const dot = $("dot");
  const label = $("status");
  const map = {
    idle: ["bg-slate-600", "not connected", "text-slate-400"],
    connecting: ["bg-amber-400", "connecting\u2026", "text-amber-300"],
    connected: ["bg-emerald-400", "connected", "text-emerald-300"],
    disconnected: ["bg-amber-400", "reconnecting\u2026", "text-amber-300"],
    closed: ["bg-rose-500", "closed", "text-rose-300"],
    error: ["bg-rose-500", "error", "text-rose-300"]
  };
  const [bg, text, fg] = map[s.state] ?? map.idle;
  dot.className = "inline-block size-2 rounded-full " + bg;
  label.className = fg;
  label.textContent = s.error ? `${text}: ${s.error}` : text;
  label.title = s.error ?? "";
  updateLive();
}
function updateLive() {
  const live = status.state === "connected" && pos === store.events.length && loaded;
  $("live").classList.toggle("hidden", !live);
}
function renderTasks(tasks) {
  const el = $("tasks");
  if (!tasks.size) {
    el.innerHTML = '<div class="text-slate-500 text-xs">No task records at this point.</div>';
    return;
  }
  const badge = {
    assigned: "bg-sky-500/15 text-sky-300 border-sky-500/40",
    in_review: "bg-amber-500/15 text-amber-300 border-amber-500/40",
    approved: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40",
    done: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40",
    unresolved: "bg-orange-500/15 text-orange-300 border-orange-500/40"
  };
  el.innerHTML = [...tasks.values()].map((t) => {
    const max = Number(t.max_rounds) || 0;
    const round = Number(t.round) || 0;
    const pips = Array.from({ length: max }, (_, i) => `<span class="inline-block h-1.5 w-5 rounded-full ${i < round ? t.status === "unresolved" ? "bg-orange-400" : "bg-sky-400" : "bg-slate-700"}"></span>`).join("");
    return `<div class="rounded-md border border-slate-800 bg-slate-950/60 px-3 py-2">
        <div class="flex items-center justify-between">
          <span class="font-semibold text-sm">${esc(t.id)}</span>
          <span class="rounded-full border px-2 py-0.5 text-[11px] ${badge[t.status] ?? "bg-slate-700/40 text-slate-300 border-slate-600"}">${esc(t.status ?? "?")}</span>
        </div>
        <div class="mt-1.5 flex items-center gap-2 text-[11px] text-slate-400">${pips}<span>round ${round}${max ? " / " + max : ""}</span></div>
      </div>`;
  }).join("");
}
function latestBoard(key) {
  for (let i = store.events.length - 1; i >= 0; i--) {
    const e = store.events[i];
    if (e.type === "board" && e.key === key && e.op === "PUT") {
      try {
        return JSON.parse(e.value);
      } catch {
        return null;
      }
    }
  }
  return null;
}
var TASK_BADGE = {
  planned: "bg-slate-700/40 text-slate-300 border-slate-600",
  assigned: "bg-sky-500/15 text-sky-300 border-sky-500/40",
  in_progress: "bg-sky-500/15 text-sky-300 border-sky-500/40",
  done: "bg-violet-500/15 text-violet-300 border-violet-500/40",
  in_review: "bg-fuchsia-500/20 text-fuchsia-200 border-fuchsia-500/60",
  changes_requested: "bg-rose-500/15 text-rose-300 border-rose-500/40",
  needs_rebase: "bg-orange-500/15 text-orange-300 border-orange-500/40",
  merged: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40",
  blocked: "bg-red-500/15 text-red-300 border-red-500/40",
  failed: "bg-red-500/15 text-red-300 border-red-500/40"
};
var TASK_LABEL = { done: "done, awaiting merge", in_review: "waiting for your review", needs_rebase: "conflict, rebasing", changes_requested: "changes requested", in_progress: "working" };
function pendingDecision(task) {
  if (task.status !== "in_review") return null;
  const dec = latestBoard("decision." + task.id);
  if (!dec || dec.round !== (Number(task.round) || 0)) return null;
  return dec;
}
function reviewCount(tasks) {
  return [...tasks.values()].filter((t) => t.status === "in_review" && !pendingDecision(t)).length;
}
function diagramsFromEvents() {
  const map = /* @__PURE__ */ new Map();
  let state = null;
  for (const ev of store.events) {
    if (ev.type !== "board" || ev.op !== "PUT") continue;
    if (ev.key.startsWith("diagram.")) {
      try {
        const rec = JSON.parse(ev.value);
        const d = map.get(rec.id) ?? { latest: rec, revs: [] };
        d.revs.push(rec);
        d.latest = rec;
        map.set(rec.id, d);
      } catch {
      }
    } else if (ev.key === "design.state") {
      try {
        state = JSON.parse(ev.value);
      } catch {
      }
    }
  }
  return { map, state };
}
var currentDiagrams = /* @__PURE__ */ new Map();
function diagramTitle(id) {
  return currentDiagrams.get(id)?.latest.title || id;
}
function withDiagramLinks(escaped) {
  return escaped.replace(/\[\[diagram:([A-Za-z0-9_-]+)\]\]/g, (_, id) => `<button data-open-diagram="${id}" class="mx-0.5 rounded-full border border-fuchsia-500/50 bg-fuchsia-500/10 px-2 py-0.5 text-[11px] text-fuchsia-200 hover:bg-fuchsia-500/20">&#128208; ${esc(diagramTitle(id))}</button>`);
}
var designPanel = new DesignPanel({
  conn: () => conn,
  onComment: (text, ref) => sendText(text, ref),
  onSave: (rec) => conn.saveDiagram(rec).catch((e) => {
    notice = "could not save the diagram: " + e.message;
    renderChat();
  }),
  onApprove: (revs) => conn.approveDesign({ revs }).catch((e) => {
    notice = "could not approve: " + e.message;
    renderChat();
  })
});
function openDiagram(id) {
  rightTab = "design";
  designPanel.select(id);
  renderChat();
}
async function drawPlanGraph(list) {
  const host = document.getElementById("planGraphHost");
  if (!host) return;
  const source = planToPlantUml(list);
  if (source === planGraphSource && planGraphSvg) {
    showSvg(host, planGraphSvg, null);
    return;
  }
  const res = await renderPlantUml(conn, source);
  if (!res.ok) {
    host.textContent = res.error.message;
    return;
  }
  planGraphSource = source;
  planGraphSvg = res.svg;
  const now = document.getElementById("planGraphHost");
  if (now) showSvg(now, res.svg, null);
}
function renderPlan(tasks) {
  const list = [...tasks.values()].sort((a, b) => String(a.id).localeCompare(String(b.id), void 0, { numeric: true }));
  const toReview = reviewCount(tasks);
  $("planCount").innerHTML = list.length ? `(${list.length})${toReview ? ` <span class="rounded-full bg-fuchsia-500 px-1.5 text-[10px] font-bold text-white">${toReview} to review</span>` : ""}` : "";
  const box = $("planBox");
  if (!list.length) {
    box.innerHTML = '<div class="p-1 text-xs text-slate-500">No plan yet. The General writes the plan here when the requirements are complete.</div>';
    return;
  }
  const info = infoMap();
  const run = latestBoard("run");
  const toggle = `<div class="mb-2 flex gap-1 text-[11px]"><button data-planmode="list" class="rounded px-2 py-1 ${planMode === "list" ? "bg-slate-700 text-white" : "text-slate-300 hover:bg-slate-800"}">List</button><button data-planmode="graph" class="rounded px-2 py-1 ${planMode === "graph" ? "bg-slate-700 text-white" : "text-slate-300 hover:bg-slate-800"}">Graph</button></div>`;
  const proj = projects.get(activeProject);
  const ownerColor = { developer: "text-sky-300", reviewer: "text-rose-300", general: "text-amber-300" };
  const runBox = run ? `<div class="mb-2 rounded-md border ${run.status === "delivered" ? "border-emerald-500/50 bg-emerald-500/10" : "border-slate-700 bg-slate-950/60"} p-2.5 text-[11px]">
        <div class="text-slate-300">Feature branch <span class="font-mono text-slate-100">${esc(run.feature)}</span> &middot; review each task: <b>${run.review ? "yes" : "no"}</b> &middot; ${esc(run.status)}</div>
        ${run.status === "delivered" ? `<div class="mt-1 text-emerald-200">Delivered into your repo. Your working tree was not touched. To merge it yourself:</div><pre class="mt-1 rounded bg-slate-950 px-2 py-1 font-mono text-slate-200">cd ${esc(proj?.repo ?? "<repo>")} &amp;&amp; git merge ${esc(run.feature)}</pre>` : ""}
      </div>` : "";
  if (planMode === "graph") {
    box.innerHTML = runBox + toggle + '<div id="planGraphHost" class="rounded-md bg-white p-2 text-xs text-slate-500">drawing\u2026</div>';
    drawPlanGraph(list);
    return;
  }
  box.innerHTML = runBox + toggle + list.map((t) => {
    const deps = Array.isArray(t.depends_on) && t.depends_on.length ? `after ${t.depends_on.map(esc).join(", ")}` : "can start right away";
    const owns = Array.isArray(t.owns) && t.owns.length ? t.owns.map((o) => `<span class="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">${esc(o)}</span>`).join(" ") : "";
    const bot = t.assignee ? info.get(t.assignee) : null;
    const assignee = t.assignee ? ` &middot; <span class="text-slate-200">${esc(t.assignee)}</span>${bot ? ` <span class="text-slate-500">(${esc(bot.model)})</span>` : ""}` : "";
    const max = Number(t.max_rounds) || 0;
    const round = Number(t.round) || 0;
    const hasReview = !!latestBoard("review." + t.id);
    const pending = pendingDecision(t);
    const stale = pending && Date.now() - pending.ts > 6e4;
    const reviewBtn = pending && !stale ? `<span class="text-[11px] text-slate-400">${pending.decision === "approved" ? "Approved: the General is merging\u2026" : "Changes requested: sent to the developer\u2026"}</span>` : t.status === "in_review" ? `<button data-review="${esc(t.id)}" class="rounded bg-fuchsia-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-fuchsia-500">${stale ? "Send decision again" : "Review"}</button>` : hasReview ? `<button data-review="${esc(t.id)}" class="rounded px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800">View diff</button>` : "";
    return `<div class="mb-2 rounded-md border ${t.status === "in_review" && !pending ? "border-fuchsia-500/60" : "border-slate-800"} bg-slate-950/60 p-2.5">
          <div class="flex items-start gap-2">
            <span class="rounded bg-slate-800 px-1.5 py-0.5 text-xs font-semibold">${esc(t.id)}</span>
            <span class="flex-1 text-sm leading-snug">${esc(t.title ?? "")}</span>
            <span class="shrink-0 rounded-full border px-2 py-0.5 text-[11px] ${TASK_BADGE[t.status] ?? TASK_BADGE.planned}">${esc(pending ? "decision sent" : TASK_LABEL[t.status] ?? t.status ?? "planned")}</span>
          </div>
          <div class="mt-1 text-[11px] text-slate-500"><span class="${ownerColor[t.owner] ?? "text-slate-300"}">${esc(t.owner ?? "?")}</span>${assignee} &middot; ${deps}${t.branch ? ` &middot; <span class="font-mono text-slate-400">${esc(t.branch)}</span>` : ""}${t.merged ? ` &middot; merged <span class="font-mono text-emerald-300">${esc(t.merged)}</span>` : ""}${round > 0 ? ` &middot; round ${round}${max ? "/" + max : ""}` : ""}</div>
          ${owns ? `<div class="mt-1.5 flex flex-wrap gap-1">${owns}</div>` : ""}
          ${reviewBtn ? `<div class="mt-2 flex justify-end">${reviewBtn}</div>` : ""}
        </div>`;
  }).join("");
}
function renderDetail() {
  const el = $("detail");
  const parts = [];
  if (selEvent) {
    parts.push(`<div class="rounded-md border border-slate-800 bg-slate-950/60 p-2">${describe(selEvent, true)}</div>`);
  }
  if (selAgent) {
    const state = stateAt(store.events, pos);
    const board = state.boards.get(selAgent);
    const meta = infoMap().get(selAgent);
    const color = agentColor(selAgent, allAgents());
    const revs = store.events.map((ev, i) => ({ ev, i })).filter((x) => x.ev.type === "board" && x.ev.key === selAgent);
    const light = !meta?.online ? "bg-slate-600" : meta.status !== "idle" ? "bg-amber-400" : "bg-emerald-400";
    const statusText = !meta ? "" : !meta.online ? "offline (its runner is not running)" : meta.status === "idle" ? "online, idle" : meta.status;
    const header = meta ? `<div class="mb-2 rounded-md border border-slate-800 bg-slate-950/60 p-2">
          <div class="flex items-center gap-2"><span class="inline-block size-2.5 rounded-full" style="background:${color}"></span><b class="text-sm">${esc(selAgent)}</b>
            <span class="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">${esc(meta.role)}</span>
            <span class="ml-auto flex items-center gap-1.5 text-[11px] text-slate-400"><i class="inline-block size-2 rounded-full ${light}"></i>${esc(statusText)}</span></div>
          <div class="mt-1 font-mono text-[11px]" style="color:${color}">${esc(meta.fullModel)}</div>
          <div class="text-[11px] text-slate-400">${esc(meta.where)}${meta.host ? " &middot; host " + esc(meta.host) : ""}</div>
        </div>` : `<div class="mb-1 font-semibold" style="color:${color}">${esc(selAgent)}</div>`;
    const recs = activity.filter((x) => x.agent === selAgent);
    const isBot = meta && selAgent !== "user";
    parts.push(`<div class="${selEvent ? "mt-2" : ""}">
      ${header}
      <details data-id="board:${esc(selAgent)}"${openState.get("board:" + selAgent) === false ? "" : " open"} class="mb-2 rounded-md border border-slate-800 bg-slate-950/60">
        <summary class="cursor-pointer px-2 py-1.5 font-medium text-slate-200">Board <span class="text-slate-500">${board ? `${board.label ?? "rev"} ${board.rev}` : "empty"}</span></summary>
        <pre class="whitespace-pre-wrap break-words px-2 pb-2 text-slate-300">${board ? esc(board.value) : "(empty at this point)"}</pre>
        ${revs.length ? `<div class="border-t border-slate-800 px-1 py-1">${revs.map(({ ev, i }) => `<button data-jump="${i}" class="block w-full truncate rounded px-1.5 py-0.5 text-left hover:bg-slate-800 ${i < pos ? "text-slate-300" : "text-slate-600"}">${fmtTime(ev.t)} &nbsp;rev ${ev.rev}&nbsp; ${esc(ev.value.replaceAll("\n", " "))}</button>`).join("")}</div>` : ""}
      </details>
      ${isBot ? `<div class="mb-1 mt-3 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Activity <span class="font-normal normal-case text-slate-500">(${recs.filter((r) => r.kind === "tool").length} tool calls)</span></div>${renderActivity(recs, openState)}` : ""}
    </div>`);
  }
  el.innerHTML = parts.join("") || '<div class="text-slate-500">Click an agent card, a marker in the timeline, or a log row.</div>';
}
function renderLog() {
  const el = $("log");
  if (logVersion !== store.version) {
    logVersion = store.version;
    el.innerHTML = store.events.map((ev, i) => {
      const c = kindColor(ev);
      const text = ev.type === "chat" ? `<span class="font-medium">&#128172; ${esc(ev.from)}</span> <span class="text-slate-400">${esc(ev.text.replaceAll("\n", " ").slice(0, 60))}</span>` : ev.type === "signal" ? `<span class="font-medium">${esc(ev.from)} &rarr; ${esc(ev.to)}</span> <span style="color:${c}">${esc(signalLabel(ev))}</span>${ev.verdict ? ` <span class="text-slate-400">${esc(ev.verdict)}</span>` : ""}${ev.dup ? ' <span class="rounded bg-amber-500/20 px-1 text-amber-300">dup</span>' : ""}` : ev.key === "run" ? `<span class="font-medium">&#9670; run</span> <span class="text-slate-400">${esc((() => {
        try {
          const r = JSON.parse(ev.value);
          return `${r.status} on ${r.feature}`;
        } catch {
          return "";
        }
      })())}</span>` : ev.key.startsWith("diagram.") ? `<span class="font-medium">&#9670; diagram</span> <span class="text-slate-400">${esc(ev.key.slice(8))} ${esc((() => {
        try {
          const r = JSON.parse(ev.value);
          return `rev ${r.rev} by ${r.by === "user" ? "you" : r.by}`;
        } catch {
          return "";
        }
      })())}</span>` : ev.key === "design.state" ? `<span class="font-medium">&#9670; design</span> <span class="text-slate-400">${ev.value.includes('"approved": true') || ev.value.includes('"approved":true') ? "approved" : "needs a look"}</span>` : ev.key.startsWith("review.") || ev.key.startsWith("feedback.") || ev.key.startsWith("decision.") ? `<span class="font-medium">&#9670; ${esc(ev.key.split(".")[0])}</span> <span class="text-slate-400">${esc(ev.key.split(".")[1])}</span>` : ev.key === "spec.state" ? `<span class="font-medium">&#9670; spec</span> <span class="text-slate-400">${ev.value.includes('"ready": true') || ev.value.includes('"ready":true') ? "marked ready" : "back to draft"}</span>` : `<span class="font-medium">&#9670; ${esc(ev.key)}</span> <span class="text-slate-500">rev ${ev.rev}</span> <span class="text-slate-400">${esc(ev.value.replaceAll("\n", " ").slice(0, 48))}</span>`;
      return `<div data-jump="${i}" data-row="${i}" class="flex cursor-pointer items-baseline gap-2 truncate rounded px-2 py-1 hover:bg-slate-800">
          <span class="text-slate-500 tabular-nums">${fmtTime(ev.t).slice(0, 8)}</span>${text}</div>`;
    }).join("");
  }
  let current = null;
  for (const row of el.children) {
    const i = Number(row.dataset.row);
    row.classList.toggle("opacity-35", i >= pos);
    row.classList.toggle("bg-slate-800", i === pos - 1);
    if (i === pos - 1) current = row;
  }
  if (current) {
    const top = current.offsetTop - el.offsetTop;
    if (top < el.scrollTop || top > el.scrollTop + el.clientHeight - 30) el.scrollTop = top - el.clientHeight / 2;
  }
}
function refresh() {
  const events = store.events;
  pos = Math.max(0, Math.min(pos, events.length));
  const agents = allAgents();
  const state = stateAt(events, pos);
  const info = infoMap();
  const cardBoards = new Map(state.boards);
  if (!cardBoards.has("general") && cardBoards.has("spec")) cardBoards.set("general", { ...cardBoards.get("spec"), label: "spec" });
  graph.update({ agents, edges: edgesOf(events), boards: cardBoards, selected: selAgent, info });
  seq.update({ events, agents, pos, info });
  renderTasks(state.tasks);
  renderPlan(stateAt(events, events.length).tasks);
  renderProjects();
  renderBranches();
  const dg = diagramsFromEvents();
  currentDiagrams = dg.map;
  for (const id of dg.map.keys()) {
    if (!seenDiagrams.has(id)) {
      seenDiagrams.add(id);
      if (loaded) {
        rightTab = "design";
        designPanel.selected = id;
      }
    }
  }
  designPanel.update(dg.map, dg.state);
  $("designCount").textContent = dg.map.size ? `(${dg.map.size})` : "";
  renderDetail();
  renderLog();
  renderChat();
  const slider = $("slider");
  slider.max = events.length;
  slider.value = pos;
  $("posLabel").textContent = `${pos} / ${events.length}`;
  $("play").textContent = playing ? "Pause" : "Play";
  updateLive();
}
function animate(ev) {
  if (!ev) return;
  const dur = Math.max(300, 900 / speed());
  if (ev.type === "signal") graph.launch(ev, dur);
  else if (ev.type === "chat") graph.flash(ev.from, kindColor(ev));
  else if (!isTaskKey(ev.key)) graph.flash(ev.key, kindColor(ev));
}
function stopPlay() {
  playing = false;
  clearTimeout(playTimer);
}
function tick() {
  if (!playing) return;
  if (pos >= store.events.length) {
    stopPlay();
    refresh();
    return;
  }
  pos++;
  const ev = store.events[pos - 1];
  refresh();
  animate(ev);
  playTimer = setTimeout(tick, (ev.type === "signal" ? 1100 : 600) / speed());
}
function startPlay() {
  if (pos >= store.events.length) pos = 0;
  playing = true;
  tick();
}
function onEvent(ev) {
  if (ev.type === "board" && ev.key === "git.graph") {
    try {
      gitGraph = ev.op === "PUT" ? JSON.parse(ev.value) : null;
    } catch {
      gitGraph = null;
    }
    renderBranches();
    return;
  }
  if (ev.type === "chat" && ev.kind === "status") {
    agentStatus.set(ev.from, ev);
    renderChat();
    return;
  }
  const idx = store.add(ev);
  if (idx < 0) return;
  if (loaded && ev.type === "chat" && ev.from !== "user" && tab !== "chat") {
    unread++;
    updateBadge();
  }
  if (!loaded) {
    pos = store.events.length;
    clearTimeout(loadTimer);
    loadTimer = setTimeout(finishLoad, 600);
    refresh();
    return;
  }
  const wasTail = pos === store.events.length - 1;
  if (wasTail && !playing) {
    pos = store.events.length;
    refresh();
    if (idx === store.events.length - 1) animate(ev);
  } else {
    if (idx < pos) pos++;
    refresh();
  }
}
function finishLoad() {
  loaded = true;
  pos = store.events.length;
  refresh();
}
async function doConnect() {
  const cfg = { url: $("url").value.trim() };
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(cfg));
  stopPlay();
  if (conn) await conn.close();
  conn = null;
  activeProject = null;
  registry.clear();
  projects.clear();
  switchWorkspace();
  try {
    conn = await connect({ ...cfg, onStatus: setStatus, onNotice: (t) => {
      notice = t;
      renderChat();
    }, onRegistry, onProject });
  } catch (e) {
    setStatus({ state: "error", error: e.message });
  }
}
function setTab(next) {
  tab = next;
  $("viewBoard").classList.toggle("hidden", tab !== "board");
  $("viewChat").classList.toggle("hidden", tab !== "chat");
  $("viewProject").classList.toggle("hidden", tab !== "project");
  $("viewBranches").classList.toggle("hidden", tab !== "branches");
  const on = "rounded-md bg-slate-700 px-3 py-1 font-medium text-white";
  const off = "rounded-md px-3 py-1 font-medium text-slate-300 hover:bg-slate-800";
  $("tabBoard").className = tab === "board" ? on : off;
  $("tabChat").className = "relative " + (tab === "chat" ? on : off);
  $("tabProject").className = tab === "project" ? on : off;
  $("tabBranches").className = tab === "branches" ? on : off;
  if (tab === "chat") {
    unread = 0;
    $("chatInput").focus();
    const log = $("chatLog");
    log.scrollTop = log.scrollHeight;
  }
  updateBadge();
  refresh();
}
function updateBadge() {
  const b = $("chatBadge");
  b.textContent = unread;
  b.classList.toggle("hidden", unread === 0);
}
function chatState() {
  const msgs = store.events.filter((e) => e.type === "chat");
  const lastUser = [...msgs].reverse().find((m) => m.from === "user" && m.kind === "message");
  const runStarted = store.events.some((e) => e.type === "board" && e.key === "run" && e.op === "PUT");
  const executes = lastUser ? msgs.filter((m) => m.kind === "execute" && m.session === lastUser.session && m.t >= lastUser.t) : [];
  const executed = executes.length > 0 && runStarted;
  const current = lastUser && !executed ? lastUser.session : null;
  const mine = msgs.filter((m) => m.from === "user" && m.kind === "message" && current && m.session === current);
  const last = msgs[msgs.length - 1];
  let spec = null;
  let specState = null;
  for (const ev of store.events) {
    if (ev.type !== "board" || ev.op !== "PUT") continue;
    if (ev.key === "spec") spec = ev;
    else if (ev.key === "spec.state") {
      try {
        specState = JSON.parse(ev.value);
      } catch {
      }
    }
  }
  const ready = !!(spec && specState && specState.ready && specState.spec_rev === spec.rev);
  return { msgs, mine, current, executes: executes.length, last, spec, ready, waiting: last && last.from !== "user" && last.kind === "question" };
}
function renderChat() {
  const { msgs, mine, last, spec, ready: specReady, waiting } = chatState();
  const info = infoMap();
  const log = $("chatLog");
  const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
  log.innerHTML = msgs.length ? msgs.map((m) => {
    if (m.kind === "decision") {
      return `<div class="self-center rounded-full border ${m.text.startsWith("Approved") ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300" : m.text.startsWith("Edited diagram") ? "border-fuchsia-500/40 bg-fuchsia-500/10 text-fuchsia-300" : "border-rose-500/40 bg-rose-500/10 text-rose-300"} px-3 py-1 text-xs">${esc(m.text)}</div>`;
    }
    if (m.kind === "execute") {
      return `<div class="self-center rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3 py-1 text-xs text-emerald-300">&#9654; ${esc(m.text)} pressed &middot; ${fmtTime(m.t).slice(0, 8)}</div>`;
    }
    const mineMsg = m.from === "user";
    const q = m.kind === "question";
    return `<div class="max-w-[78%] ${mineMsg ? "self-end" : "self-start"}">
            <div class="mb-0.5 flex items-center gap-2 text-[11px] text-slate-500 ${mineMsg ? "justify-end" : ""}">
              <span class="font-semibold" style="color:${agentColor(m.from, allAgents())}">${esc(m.from)}</span>
              ${info.get(m.from) && m.from !== "user" ? `<span class="font-mono text-slate-500">${esc(info.get(m.from).model)}</span>` : ""}
              ${q ? '<span class="rounded bg-fuchsia-500/20 px-1.5 text-fuchsia-300">question</span>' : ""}
              <span>${fmtTime(m.t).slice(0, 8)}</span>
            </div>
            ${m.ref ? `<div class="mb-1 ${mineMsg ? "text-right" : ""}"><button data-open-diagram="${esc(m.ref.diagram)}" class="rounded-full border border-fuchsia-500/50 bg-fuchsia-500/10 px-2 py-0.5 text-[11px] text-fuchsia-200 hover:bg-fuchsia-500/20">&#128208; ${esc(diagramTitle(m.ref.diagram))} &rsaquo; ${esc(m.ref.label ?? m.ref.id)} <span class="text-fuchsia-300/60">r${esc(m.ref.rev)}</span></button></div>` : ""}
            <div class="whitespace-pre-wrap break-words rounded-xl border px-3 py-2 text-sm ${mineMsg ? "border-sky-500/40 bg-sky-500/15 text-sky-50" : q ? "border-fuchsia-500/50 bg-fuchsia-500/10 text-fuchsia-50" : "border-slate-700 bg-slate-800 text-slate-100"}">${withDiagramLinks(esc(m.text))}</div>
          </div>`;
  }).join("") : '<div class="m-auto max-w-md text-center text-sm text-slate-500">Describe what you want done. The General will ask questions here and keep the requirements on the right up to date. When it looks right, press Execute.</div>';
  if (nearBottom || tab === "chat") log.scrollTop = log.scrollHeight;
  const banner = $("chatBanner");
  const toReview = reviewCount(stateAt(store.events, store.events.length).tasks);
  const text = notice || (!activeProject ? "No active project. Pick one in the Project tab." : toReview ? `${toReview} task${toReview === 1 ? " is" : "s are"} waiting for your review. Open the Plan tab.` : waiting ? "The General is waiting for your answer." : "");
  banner.textContent = text;
  banner.classList.toggle("hidden", !text);
  $("specMeta").textContent = spec ? `revision ${spec.rev} \xB7 ${fmtTime(spec.t).slice(0, 8)}` : "";
  const st = $("specState");
  st.classList.toggle("hidden", !spec);
  st.textContent = specReady ? "READY for Execute" : "DRAFT";
  st.className = "ml-auto rounded-full border px-2 py-0.5 text-[11px] " + (specReady ? "border-emerald-500/60 bg-emerald-500/15 font-semibold text-emerald-300" : "border-slate-600 text-slate-400");
  if (specReady && autoPlanRev !== spec.rev) {
    autoPlanRev = spec.rev;
    rightTab = "plan";
  }
  $("rtReq").className = "rounded-md px-3 py-1 font-medium " + (rightTab === "req" ? "bg-slate-700 text-white" : "text-slate-300 hover:bg-slate-800");
  $("rtDesign").className = "rounded-md px-3 py-1 font-medium " + (rightTab === "design" ? "bg-slate-700 text-white" : "text-slate-300 hover:bg-slate-800");
  $("designBox").classList.toggle("hidden", rightTab !== "design");
  $("designBox").classList.toggle("flex", rightTab === "design");
  $("rtPlan").className = "rounded-md px-3 py-1 font-medium " + (rightTab === "plan" ? "bg-slate-700 text-white" : "text-slate-300 hover:bg-slate-800");
  $("specBox").classList.toggle("hidden", rightTab !== "req");
  $("specMeta").classList.toggle("hidden", rightTab !== "req");
  $("planBox").classList.toggle("hidden", rightTab !== "plan");
  $("specBox").textContent = spec ? spec.value : 'Nothing yet. Once you describe the task, the General writes the agreed requirements here (board key "spec").';
  const ready = status.state === "connected" && !notice && !!activeProject;
  const working = [...agentStatus.values()].filter((s) => s.text.startsWith("working") || s.text.startsWith("retrying"));
  const stale = (s) => Date.now() - s.t > 25 * 60 * 1e3;
  const live = working.filter((s) => !stale(s));
  const bar = $("chatStatus");
  bar.classList.toggle("hidden", live.length === 0);
  bar.classList.toggle("flex", live.length > 0);
  bar.innerHTML = live.map((s) => `<span class="inline-flex gap-0.5"><i class="size-1.5 animate-pulse rounded-full bg-amber-400"></i><i class="size-1.5 animate-pulse rounded-full bg-amber-400 [animation-delay:200ms]"></i><i class="size-1.5 animate-pulse rounded-full bg-amber-400 [animation-delay:400ms]"></i></span><span><b class="text-slate-300">${esc(s.from)}</b>${info.get(s.from) ? ` <span class="font-mono text-slate-500">(${esc(info.get(s.from).model)}, ${esc(info.get(s.from).provider)})</span>` : ""} is ${esc(s.text)} since ${fmtTime(s.t).slice(0, 8)} &middot; <button data-activity="${esc(s.from)}" class="text-sky-400 underline hover:text-sky-300">view activity</button></span>`).join("");
  $("chatSend").disabled = !ready || !$("chatInput").value.trim();
  $("chatExecute").disabled = !ready || mine.length === 0;
  $("chatExecute").classList.toggle("ring-2", specReady && ready);
  $("chatExecute").classList.toggle("ring-emerald-300", specReady && ready);
  void last;
}
async function sendText(text, ref) {
  if (!text || !conn) return false;
  const cs = chatState();
  const session = cs.current ?? "req-" + (/* @__PURE__ */ new Date()).toISOString().slice(0, 19).replace(/[-:T]/g, "");
  const round = cs.mine.length + 1;
  try {
    await conn.sendMessage({ text, session, round, ref });
    return true;
  } catch (e) {
    notice = "send failed: " + e.message;
    renderChat();
    return false;
  }
}
async function sendChat() {
  const input = $("chatInput");
  const text = input.value.trim();
  if (!text || !conn) return;
  input.value = "";
  renderChat();
  if (!await sendText(text)) input.value = text;
}
function executeChat() {
  const { mine, spec, ready } = chatState();
  if (!conn || !mine.length) return;
  $("execText").textContent = spec ? `The team will start working on the General's requirements (revision ${spec.rev}).` : "The General has not written a spec yet; it will work from your messages.";
  const warn = $("execWarn");
  warn.textContent = "Note: the General has not marked the plan ready yet.";
  warn.classList.toggle("hidden", ready);
  $("execReview").checked = localStorage.getItem("agentboard.viewer.review") === "1";
  $("execModal").classList.remove("hidden");
}
async function confirmExecute() {
  const { mine, spec, current: session, executes } = chatState();
  const review = $("execReview").checked;
  localStorage.setItem("agentboard.viewer.review", review ? "1" : "0");
  $("execModal").classList.add("hidden");
  if (!conn || !mine.length) return;
  try {
    await conn.execute({ session, specRev: spec?.rev, review, round: executes });
  } catch (e) {
    notice = "execute failed: " + e.message;
    renderChat();
  }
}
var reviewing = null;
function diffFiles(diff) {
  return diff.split(/^diff --git /m).filter(Boolean).map((chunk) => {
    const lines2 = chunk.split("\n");
    const name = (lines2[0].match(/ b\/(.*)$/) ?? [])[1] ?? lines2[0];
    return { name, lines: lines2.slice(1) };
  });
}
function openReview(id) {
  const tasks = stateAt(store.events, store.events.length).tasks;
  const task = tasks.get("task." + id) ?? [...tasks.values()].find((t) => t.id === id);
  const rv = latestBoard("review." + id);
  if (!task || !rv) return;
  reviewing = { id, task };
  const meta = infoMap().get(rv.bot);
  $("revTitle").textContent = `${id} \xB7 ${task.title ?? ""}`;
  $("revMeta").textContent = `by ${rv.bot}${meta ? " (" + meta.model + ")" : ""} \xB7 branch ${rv.branch} \xB7 round ${rv.round} \xB7 ${rv.commits.length} commit${rv.commits.length === 1 ? "" : "s"} \xB7 ${fmtTime(rv.ts).slice(0, 8)}`;
  const gate = (rv.gate ?? []).map((g) => `<details class="mb-1 rounded border border-slate-800 bg-slate-950/60"><summary class="cursor-pointer px-2 py-1.5 ${g.ok ? "text-emerald-300" : "text-rose-300"}">${g.ok ? "&#10003;" : "&#10007;"} ${esc(g.step)} <span class="font-mono text-slate-500">${esc(g.cmd)}</span></summary><pre class="max-h-48 overflow-auto whitespace-pre-wrap px-2 pb-2 font-mono text-[11px] text-slate-400">${esc(g.tail)}</pre></details>`).join("");
  const commits = rv.commits.map((c) => `<div class="truncate"><span class="font-mono text-amber-300">${esc(c.sha)}</span> ${esc(c.subject)} <span class="text-slate-500">${esc(c.author)}</span></div>`).join("");
  const files = diffFiles(rv.diff).map((f) => `<details open class="mb-2 rounded border border-slate-800"><summary class="cursor-pointer bg-slate-800/60 px-2 py-1 font-mono text-slate-200">${esc(f.name)}</summary><div class="overflow-x-auto font-mono text-[11px] leading-snug">${f.lines.map((l) => `<div class="whitespace-pre px-2 ${l.startsWith("+") && !l.startsWith("+++") ? "bg-emerald-500/10 text-emerald-300" : l.startsWith("-") && !l.startsWith("---") ? "bg-rose-500/10 text-rose-300" : l.startsWith("@@") ? "text-sky-300" : "text-slate-400"}">${esc(l) || " "}</div>`).join("")}</div></details>`).join("");
  $("revBody").innerHTML = `<div class="mb-1 font-semibold text-slate-300">Build and tests</div>${gate || '<div class="mb-2 text-slate-500">No build or test commands are configured for this project.</div>'}
    <div class="mb-1 mt-3 font-semibold text-slate-300">Commits</div><div class="mb-2">${commits}</div>
    <div class="mb-1 font-semibold text-slate-300">Files changed</div><pre class="mb-2 whitespace-pre-wrap font-mono text-[11px] text-slate-400">${esc(rv.stat)}</pre>
    <div class="mb-1 font-semibold text-slate-300">Diff</div>${files}`;
  const pend = pendingDecision(task);
  const waiting = task.status === "in_review" && (!pend || Date.now() - pend.ts > 6e4);
  $("revApprove").disabled = !waiting;
  $("revChanges").disabled = !waiting;
  $("revComment").disabled = !waiting;
  $("revComment").value = "";
  $("revMsg").textContent = waiting ? "" : pend ? "Your decision was sent; the General is acting on it." : `This task is ${task.status}: nothing to decide.`;
  $("reviewModal").classList.remove("hidden");
}
async function decide(decision) {
  if (!reviewing || !conn) return;
  const comment = $("revComment").value.trim();
  if (decision === "changes_requested" && !comment) {
    $("revMsg").textContent = "Write a comment so the developer knows what to change.";
    return;
  }
  try {
    await conn.decide({ task: reviewing.id, decision, comment, round: Number(reviewing.task.round) || 0 });
    $("reviewModal").classList.add("hidden");
    reviewing = null;
  } catch (e) {
    $("revMsg").textContent = "Could not send: " + e.message;
  }
}
function renderProjects() {
  const pill = $("projectPill");
  pill.classList.toggle("hidden", !activeProject);
  pill.textContent = activeProject ? "project: " + activeProject : "";
  const list = $("projectList");
  const names = [...projects.keys()].sort();
  list.innerHTML = names.length ? names.map((name) => {
    const p = projects.get(name);
    const active = name === activeProject;
    const firstNote = (p.context ?? "").split("\n")[0].slice(0, 140);
    return `<div class="rounded-md border p-3 ${active ? "border-emerald-500/50 bg-emerald-500/5" : "border-slate-700 bg-slate-950/40"}">
            <div class="flex items-center gap-2">
              <b>${esc(name)}</b>
              ${active ? '<span class="rounded-full border border-emerald-500/50 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">ACTIVE</span>' : ""}
              <span class="ml-auto flex gap-2 text-xs">
                ${active ? "" : `<button data-proj="use" data-name="${esc(name)}" class="rounded bg-slate-700 px-2 py-1 hover:bg-slate-600">Activate</button>`}
                <button data-proj="edit" data-name="${esc(name)}" class="rounded px-2 py-1 text-slate-300 hover:bg-slate-800">Edit</button>
              </span>
            </div>
            <div class="mt-1 font-mono text-xs text-slate-400">${esc(p.repo)} <span class="text-slate-500">(${esc(p.base)})</span></div>
            ${firstNote ? `<div class="mt-1 truncate text-xs text-slate-500">${esc(firstNote)}</div>` : ""}
          </div>`;
  }).join("") : '<div class="text-sm text-slate-500">No projects yet. Add one below: the agents work on the active project.</div>';
  const busy = [...registry.values()].filter((e) => entryOnline(e) && e.status && e.status !== "idle");
  const btn = $("resetBtn");
  btn.disabled = !conn || busy.length > 0;
  btn.title = busy.length ? `${busy.map((e) => e.name).join(", ")} is working` : "";
}
function projMsg(text, bad = false) {
  const el = $("projMsg");
  el.textContent = text;
  el.className = "text-xs " + (bad ? "text-rose-300" : "text-slate-400");
}
function fillProjectForm(p) {
  editingProject = p ? p.name : null;
  $("projFormTitle").textContent = p ? `Edit ${p.name}` : "Add a project";
  $("projName").value = p?.name ?? "";
  $("projName").readOnly = !!p;
  $("projRepo").value = p?.repo ?? "";
  $("projBase").value = p?.base ?? "main";
  $("projBuild").value = p?.build_cmd ?? "";
  $("projTest").value = p?.test_cmd ?? "";
  $("projContext").value = p?.context ?? "";
  $("projCancel").classList.toggle("hidden", !p);
  projMsg("");
}
async function saveProject(e) {
  e.preventDefault();
  if (!conn) return;
  const rec = {
    name: $("projName").value.trim(),
    repo: $("projRepo").value.trim(),
    base: $("projBase").value.trim(),
    context: $("projContext").value,
    build_cmd: $("projBuild").value.trim(),
    test_cmd: $("projTest").value.trim(),
    created: projects.get($("projName").value.trim())?.created ?? Date.now()
  };
  if (!/^[A-Za-z0-9_-]+$/.test(rec.name)) return projMsg("Name: letters, digits, dash and underscore only.", true);
  projMsg("checking the repo\u2026");
  let check = null;
  try {
    check = await conn.request("ops.project.check", { repo: rec.repo, base: rec.base }, 8e3);
  } catch {
  }
  if (check && !check.ok) return projMsg(check.error, true);
  await conn.saveProject(rec);
  if (!activeProject) await activateProject(rec.name);
  const notes = check ? (check.warnings ?? []).join(" ") : "Saved, but the repo could not be verified because the General's runner did not answer.";
  fillProjectForm(null);
  projMsg(`Saved ${rec.name}. ${notes}`);
}
async function activateProject(name) {
  projMsg(`switching to ${name}\u2026`);
  try {
    const res = await conn.request("ops.project.activate", { name }, 15e3);
    projMsg(res.ok ? `Active project is now ${name}. It has its own chat, spec and plan.` : res.error, !res.ok);
  } catch {
    projMsg("The General's runner did not answer. Is it running? (It switches projects.)", true);
  }
}
async function archiveReset() {
  if (!conn) return;
  const name = activeProject ?? "project";
  if (!confirm(`Archive the current run of "${name}" and clear everything in NATS?

Chat, boards, tasks, signals and tool calls are saved first. Git branches and worktrees are not touched.`)) return;
  const msg = $("resetMsg");
  msg.className = "text-xs text-slate-400";
  msg.textContent = "archiving\u2026";
  try {
    const res = await conn.request("ops.archive_reset", { project: name }, 12e4);
    if (!res.ok) {
      msg.className = "text-xs text-rose-300";
      msg.textContent = res.error;
      return;
    }
    const total = Object.values(res.counts).reduce((a, b) => a + b, 0);
    switchWorkspace();
    msg.className = "text-xs text-emerald-300";
    msg.textContent = `Archived ${total} records to ${res.dir}. Clean slate.`;
  } catch {
    msg.className = "text-xs text-rose-300";
    msg.textContent = "The General's runner did not answer. Is it running?";
  }
}
function initControls() {
  const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}");
  $("url").value = saved.url ?? `ws://${location.hostname || "localhost"}:8081`;
  $("tabBoard").addEventListener("click", () => setTab("board"));
  $("tabProject").addEventListener("click", () => setTab("project"));
  $("tabBranches").addEventListener("click", () => setTab("branches"));
  $("rtReq").addEventListener("click", () => {
    rightTab = "req";
    renderChat();
  });
  $("rtDesign").addEventListener("click", () => {
    rightTab = "design";
    renderChat();
  });
  $("chatLog").addEventListener("click", (e) => {
    const b = e.target.closest("[data-open-diagram]");
    if (b) openDiagram(b.dataset.openDiagram);
  });
  $("planBox").addEventListener("click", (e) => {
    const b = e.target.closest("[data-planmode]");
    if (!b) return;
    planMode = b.dataset.planmode;
    refresh();
  });
  $("rtPlan").addEventListener("click", () => {
    rightTab = "plan";
    renderChat();
  });
  $("projForm").addEventListener("submit", saveProject);
  $("projCancel").addEventListener("click", () => fillProjectForm(null));
  $("resetBtn").addEventListener("click", archiveReset);
  $("projectList").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-proj]");
    if (!b) return;
    if (b.dataset.proj === "use") await activateProject(b.dataset.name);
    else fillProjectForm(projects.get(b.dataset.name));
  });
  $("chatStatus").addEventListener("click", (e) => {
    const b = e.target.closest("[data-activity]");
    if (!b) return;
    selAgent = b.dataset.activity;
    setTab("board");
  });
  $("detail").addEventListener("click", (e) => {
    const summary = e.target.closest("summary");
    const d = summary?.parentElement;
    if (d?.tagName === "DETAILS" && d.dataset.id) openState.set(d.dataset.id, !d.open);
  }, true);
  setInterval(refresh, 1e4);
  $("tabChat").addEventListener("click", () => setTab("chat"));
  $("chatForm").addEventListener("submit", (e) => {
    e.preventDefault();
    sendChat();
  });
  $("chatInput").addEventListener("input", renderChat);
  $("chatInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendChat();
    }
  });
  $("chatExecute").addEventListener("click", executeChat);
  $("execCancel").addEventListener("click", () => $("execModal").classList.add("hidden"));
  $("execGo").addEventListener("click", confirmExecute);
  $("revClose").addEventListener("click", () => $("reviewModal").classList.add("hidden"));
  $("revApprove").addEventListener("click", () => decide("approved"));
  $("revChanges").addEventListener("click", () => decide("changes_requested"));
  $("planBox").addEventListener("click", (e) => {
    const b = e.target.closest("[data-review]");
    if (b) openReview(b.dataset.review);
  });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      $("execModal").classList.add("hidden");
      $("reviewModal").classList.add("hidden");
    }
  });
  $("conn").addEventListener("submit", (e) => {
    e.preventDefault();
    doConnect();
  });
  $("play").addEventListener("click", () => {
    if (playing) {
      stopPlay();
      refresh();
    } else {
      startPlay();
    }
  });
  $("first").addEventListener("click", () => {
    stopPlay();
    pos = 0;
    refresh();
  });
  $("last").addEventListener("click", () => {
    stopPlay();
    pos = store.events.length;
    refresh();
  });
  $("prev").addEventListener("click", () => {
    stopPlay();
    pos--;
    refresh();
  });
  $("next").addEventListener("click", () => {
    stopPlay();
    if (pos < store.events.length) {
      pos++;
      refresh();
      animate(store.events[pos - 1]);
    }
  });
  $("slider").addEventListener("input", (e) => {
    stopPlay();
    pos = Number(e.target.value);
    refresh();
  });
  for (const id of ["log", "detail"]) {
    $(id).addEventListener("click", (e) => {
      const row = e.target.closest("[data-jump]");
      if (!row) return;
      stopPlay();
      const i = Number(row.dataset.jump);
      selEvent = store.events[i];
      pos = i + 1;
      refresh();
    });
  }
  window.addEventListener("keydown", (e) => {
    if (tab !== "board") return;
    if (e.target.tagName === "INPUT" && e.target.type !== "range" || e.target.tagName === "TEXTAREA") return;
    if (e.key === " ") {
      e.preventDefault();
      $("play").click();
    } else if (e.key === "ArrowRight") $("next").click();
    else if (e.key === "ArrowLeft") $("prev").click();
  });
}
initControls();
setStatus({ state: "idle" });
setTab("chat");
doConnect();
